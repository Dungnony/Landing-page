import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import type { ProductType } from '@/generated/prisma/enums';
import type {
  AdminCategory,
  AdminCategoryUpdate,
  AdminCompareResponse,
  AdminProductDetail,
  AdminProductListItem,
  AdminRevisionDetail,
  FieldChange,
  RevisionContentView,
  RevisionSummary,
  SourceSnapshotInfo,
} from '@/lib/admin-contracts';
import { recordAudit } from '../audit';
import { can } from '../auth/permissions';
import { authorize, type StaffContext } from '../auth/staff';
import { ATTRIBUTE_KEYS } from '../catalog/attributes';
import { createProductRevision } from '../catalog/revisions';
import { getDb } from '../db/client';
import { AppError } from '../errors';
import { CacheTags, purgePublicCache } from '../public-cache';
import { issueSelect, toAdminIssue } from './issues';
import { iso, lower, staffRefSelect, toStaffRef } from './shared';

/**
 * Đọc dữ liệu sản phẩm / danh mục cho trang quản trị. Chỉ đọc qua Prisma với cùng database;
 * mọi thao tác ghi nội dung đi qua service chung (src/server/catalog/revisions.ts).
 */

/** Nhãn tiếng Việt của khóa thuộc tính (dùng cho form và so sánh). */
export const ATTRIBUTE_LABELS: Record<string, string> = {
  brand_country: 'Quốc gia thương hiệu',
  origin: 'Xuất xứ',
  manufacturing_place: 'Nơi sản xuất',
  manufacturer: 'Nhà sản xuất',
  distributor: 'Nhà phân phối',
  product_line: 'Dòng sản phẩm',
  product_form: 'Dạng sản phẩm',
  warning: 'Cảnh báo',
  material: 'Chất liệu',
  size: 'Kích thước',
  stove_types: 'Loại bếp',
  base_construction: 'Cấu tạo đáy',
  color: 'Màu sắc',
  handle: 'Tay cầm',
  capacity: 'Dung tích',
  usage: 'Cách dùng',
  care: 'Vệ sinh, bảo quản',
  warranty: 'Bảo hành',
  ingredients: 'Thành phần',
  ingredient_ratio: 'Tỷ lệ thành phần',
  allergens: 'Chất gây dị ứng',
  net_weight: 'Khối lượng tịnh',
  packaging: 'Quy cách đóng gói',
  flavor: 'Hương vị',
  storage: 'Bảo quản',
  shelf_life: 'Hạn sử dụng',
  preservative_claim: 'Chất bảo quản',
};

/** Thuộc tính khách thường cần; thiếu thì hiện trong danh sách "còn thiếu" (không chặn xuất bản). */
const EXPECTED_ATTRIBUTES: Record<ProductType, string[]> = {
  HOUSEWARE: ['material', 'size', 'stove_types', 'brand_country', 'origin', 'care', 'warranty'],
  FOOD: ['net_weight', 'ingredients', 'allergens', 'storage', 'shelf_life', 'origin'],
};

const revisionSummarySelect = {
  id: true,
  revisionNumber: true,
  status: true,
  name: true,
  changeNote: true,
  createdAt: true,
  approvedAt: true,
  publishedAt: true,
  archivedAt: true,
  createdBy: { select: staffRefSelect },
  approvedBy: { select: staffRefSelect },
  publishedBy: { select: staffRefSelect },
} as const;
type RevisionSummaryRow = Prisma.ProductRevisionGetPayload<{ select: typeof revisionSummarySelect }>;

const toRevisionSummary = (r: RevisionSummaryRow): RevisionSummary => ({
  revisionId: r.id,
  revisionNumber: r.revisionNumber,
  status: lower(r.status),
  name: r.name,
  changeNote: r.changeNote,
  createdBy: toStaffRef(r.createdBy),
  createdAt: r.createdAt.toISOString(),
  approvedBy: toStaffRef(r.approvedBy),
  approvedAt: iso(r.approvedAt),
  publishedBy: toStaffRef(r.publishedBy),
  publishedAt: iso(r.publishedAt),
  archivedAt: iso(r.archivedAt),
});

const asArray = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[]) : []);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown) => (typeof v === 'string' ? v : null);
const intOrNull = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);

function contentView(r: { name: string; brand: string | null; shortDescription: string | null; description: string | null; attributes: unknown; images: unknown; sourceSnapshotId: string | null; changeNote: string | null }): RevisionContentView {
  return {
    name: r.name,
    brand: r.brand,
    shortDescription: r.shortDescription,
    description: r.description,
    attributes: asArray(r.attributes).map((a) => ({
      key: str(a.key),
      label: str(a.label),
      value: str(a.value),
      sourceUrl: str(a.sourceUrl),
      ...(typeof a.sourceSnapshotId === 'string' ? { sourceSnapshotId: a.sourceSnapshotId } : {}),
      ...(typeof a.quote === 'string' ? { quote: a.quote } : {}),
    })),
    images: asArray(r.images).map((i) => ({ url: str(i.url), alt: strOrNull(i.alt), width: intOrNull(i.width), height: intOrNull(i.height), sourceUrl: str(i.sourceUrl) })),
    sourceSnapshotId: r.sourceSnapshotId,
    changeNote: r.changeNote,
  };
}

const snapshotInfo = (s: { id: string; sourceKey: string; url: string; httpStatus: number | null; fetchedAt: Date; contentSha256: string }): SourceSnapshotInfo => ({
  snapshotId: s.id,
  sourceKey: s.sourceKey,
  url: s.url,
  httpStatus: s.httpStatus,
  fetchedAt: s.fetchedAt.toISOString(),
  contentSha256: s.contentSha256,
});

// ---------- Danh mục ----------

const categorySelect = {
  categoryKey: true,
  name: true,
  description: true,
  productType: true,
  status: true,
  sortOrder: true,
  sourceUrl: true,
  publishedAt: true,
  _count: { select: { products: true } },
} as const;

const toAdminCategory = (c: Prisma.CategoryGetPayload<{ select: typeof categorySelect }>): AdminCategory => ({
  categoryKey: c.categoryKey,
  name: c.name,
  description: c.description,
  productType: lower(c.productType),
  status: lower(c.status),
  sortOrder: c.sortOrder,
  sourceUrl: c.sourceUrl,
  publishedAt: iso(c.publishedAt),
  productCount: c._count.products,
});

export async function listCategoriesAdmin(staff: StaffContext): Promise<{ items: AdminCategory[] }> {
  authorize(staff, 'content.read');
  const rows = await getDb().category.findMany({ orderBy: [{ sortOrder: 'asc' }, { categoryKey: 'asc' }], select: categorySelect });
  return { items: rows.map(toAdminCategory) };
}

async function lockCategory(tx: Prisma.TransactionClient, categoryKey: string) {
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM app."Category" WHERE "categoryKey" = ${categoryKey} FOR UPDATE`;
  if (!locked.length) throw new AppError('NOT_FOUND', 'Không tìm thấy danh mục.');
  return tx.category.findUniqueOrThrow({ where: { categoryKey }, select: { id: true, status: true, products: { select: { productKey: true } } } });
}

const categoryTags = (productKeys: string[]) => [CacheTags.catalog, ...productKeys.map(CacheTags.product)];

/**
 * Sửa tên / mô tả / thứ tự danh mục. Danh mục không có phiên bản, nên sửa danh mục ĐANG HIỂN THỊ = đổi nội dung công khai ngay:
 * chỉ người có quyền xuất bản (Admin) được làm. Editor chỉ sửa danh mục chưa xuất bản.
 */
export async function updateCategory(staff: StaffContext, categoryKey: string, input: AdminCategoryUpdate): Promise<AdminCategory> {
  authorize(staff, 'content.write');
  const result = await getDb().$transaction(async (tx) => {
    const current = await lockCategory(tx, categoryKey);
    if (current.status === 'PUBLISHED' && !can(staff.role, 'content.publish')) {
      throw new AppError('FORBIDDEN', 'Danh mục đang hiển thị trên website; chỉ Admin được sửa.');
    }
    const updated = await tx.category.update({ where: { categoryKey }, data: input, select: categorySelect });
    await recordAudit(tx, { actor: staff, action: 'category.update', entityType: 'Category', entityId: current.id, metadata: { categoryKey, fields: Object.keys(input) } });
    return { category: toAdminCategory(updated), live: current.status === 'PUBLISHED', productKeys: current.products.map((p) => p.productKey) };
  });
  if (result.live) await purgePublicCache(categoryTags(result.productKeys));
  return result.category;
}

export async function publishCategory(staff: StaffContext, categoryKey: string, now: Date = new Date()): Promise<AdminCategory> {
  authorize(staff, 'content.publish');
  const result = await getDb().$transaction(async (tx) => {
    const current = await lockCategory(tx, categoryKey);
    if (current.status === 'PUBLISHED') throw new AppError('CONFLICT', 'Danh mục đã xuất bản.');
    const updated = await tx.category.update({ where: { categoryKey }, data: { status: 'PUBLISHED', publishedAt: now }, select: categorySelect });
    await recordAudit(tx, { actor: staff, action: 'category.publish', entityType: 'Category', entityId: current.id, metadata: { categoryKey } });
    return { category: toAdminCategory(updated), productKeys: current.products.map((p) => p.productKey) };
  });
  await purgePublicCache(categoryTags(result.productKeys));
  return result.category;
}

/** Thu hồi danh mục: mọi sản phẩm trong danh mục biến khỏi website và chatbot (publicProductWhere yêu cầu danh mục PUBLISHED). */
export async function archiveCategory(staff: StaffContext, categoryKey: string): Promise<AdminCategory> {
  authorize(staff, 'content.archive');
  const result = await getDb().$transaction(async (tx) => {
    const current = await lockCategory(tx, categoryKey);
    if (current.status === 'ARCHIVED') throw new AppError('CONFLICT', 'Danh mục đã được lưu trữ.');
    const updated = await tx.category.update({ where: { categoryKey }, data: { status: 'ARCHIVED' }, select: categorySelect });
    await recordAudit(tx, { actor: staff, action: 'category.archive', entityType: 'Category', entityId: current.id, metadata: { categoryKey, products: current.products.length } });
    return { category: toAdminCategory(updated), productKeys: current.products.map((p) => p.productKey) };
  });
  await purgePublicCache(categoryTags(result.productKeys));
  return result.category;
}

// ---------- Sản phẩm ----------

export async function listProductsAdmin(staff: StaffContext, query: { category?: string; view?: 'published' | 'unpublished' | 'pending' | 'issues' }): Promise<{ items: AdminProductListItem[] }> {
  authorize(staff, 'content.read');
  const where: Prisma.ProductWhereInput = {
    ...(query.category ? { category: { categoryKey: query.category } } : {}),
    ...(query.view === 'published' ? { publishedRevisionId: { not: null } } : {}),
    ...(query.view === 'unpublished' ? { publishedRevisionId: null } : {}),
    ...(query.view === 'pending' ? { revisions: { some: { status: { in: ['DRAFT', 'APPROVED'] } } } } : {}),
    ...(query.view === 'issues' ? { issues: { some: { status: 'OPEN', blocking: true } } } : {}),
  };
  const rows = await getDb().product.findMany({
    where,
    orderBy: { productKey: 'asc' },
    take: 500,
    select: {
      productKey: true,
      slug: true,
      externalProductUrl: true,
      category: { select: { categoryKey: true, name: true, productType: true } },
      publishedRevision: { select: { revisionNumber: true } },
      revisions: { orderBy: { revisionNumber: 'desc' }, take: 1, select: { id: true, revisionNumber: true, status: true, name: true } },
      issues: { where: { status: 'OPEN' }, select: { blocking: true } },
    },
  });
  return {
    items: rows.map((p) => {
      const latest = p.revisions[0];
      return {
        productKey: p.productKey,
        slug: p.slug,
        categoryKey: p.category.categoryKey,
        categoryName: p.category.name,
        productType: lower(p.category.productType),
        name: latest?.name ?? p.productKey,
        externalProductUrl: p.externalProductUrl,
        publishedRevisionNumber: p.publishedRevision?.revisionNumber ?? null,
        latestRevision: latest ? { revisionId: latest.id, revisionNumber: latest.revisionNumber, status: lower(latest.status) } : null,
        issues: { open: p.issues.length, blocking: p.issues.filter((i) => i.blocking).length },
      };
    }),
  };
}

export async function getProductAdmin(staff: StaffContext, productKey: string): Promise<AdminProductDetail> {
  authorize(staff, 'content.read');
  const p = await getDb().product.findUnique({
    where: { productKey },
    select: {
      productKey: true,
      slug: true,
      externalProductUrl: true,
      publishedRevisionId: true,
      category: { select: { categoryKey: true, name: true, productType: true } },
      revisions: { orderBy: { revisionNumber: 'desc' }, select: revisionSummarySelect },
      issues: { orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], select: issueSelect },
      knowledgeEntries: {
        orderBy: [{ type: 'asc' }, { sortOrder: 'asc' }],
        select: { entryKey: true, type: true, publishedVersionId: true, versions: { orderBy: { versionNumber: 'desc' }, take: 1, select: { title: true } } },
      },
    },
  });
  if (!p) throw new AppError('NOT_FOUND', 'Không tìm thấy sản phẩm.');
  return {
    productKey: p.productKey,
    slug: p.slug,
    categoryKey: p.category.categoryKey,
    categoryName: p.category.name,
    productType: lower(p.category.productType),
    externalProductUrl: p.externalProductUrl,
    publishedRevisionId: p.publishedRevisionId,
    revisions: p.revisions.map(toRevisionSummary),
    issues: p.issues.map(toAdminIssue),
    knowledge: p.knowledgeEntries.map((k) => ({ entryKey: k.entryKey, type: k.type.toLowerCase(), title: k.versions[0]?.title ?? k.entryKey, published: !!k.publishedVersionId })),
  };
}

const revisionDetailSelect = {
  ...revisionSummarySelect,
  brand: true,
  shortDescription: true,
  description: true,
  attributes: true,
  images: true,
  sourceSnapshotId: true,
  product: { select: { id: true, productKey: true, category: { select: { productType: true } } } },
} as const;

export async function getRevisionAdmin(staff: StaffContext, revisionId: string): Promise<AdminRevisionDetail> {
  authorize(staff, 'content.read');
  const db = getDb();
  const r = await db.productRevision.findUnique({ where: { id: revisionId }, select: revisionDetailSelect });
  if (!r) throw new AppError('NOT_FOUND', 'Không tìm thấy phiên bản.');
  const content = contentView(r);
  const snapshotIds = [...new Set([r.sourceSnapshotId, ...content.attributes.map((a) => a.sourceSnapshotId)].filter((x): x is string => !!x && /^[0-9a-f-]{36}$/i.test(x)))];
  const snapshots = snapshotIds.length
    ? await db.sourceSnapshot.findMany({ where: { id: { in: snapshotIds } }, select: { id: true, sourceKey: true, url: true, httpStatus: true, fetchedAt: true, contentSha256: true } })
    : [];
  const type = r.product.category.productType;
  const present = new Set(content.attributes.map((a) => a.key));
  return {
    ...toRevisionSummary(r),
    productKey: r.product.productKey,
    productType: lower(type),
    content,
    sources: snapshots.map(snapshotInfo),
    missingFields: EXPECTED_ATTRIBUTES[type].filter((k) => !present.has(k)).map((key) => ({ key, label: ATTRIBUTE_LABELS[key] ?? key })),
    allowedAttributeKeys: [...ATTRIBUTE_KEYS[type]],
  };
}

/** Tạo bản nháp mới. Mỗi sản phẩm tối đa một bản nháp đang mở, để hai người không soạn chồng nhau. */
export async function createDraftRevision(staff: StaffContext, productKey: string, body: { fromRevisionId: string } | { content: Record<string, unknown> }) {
  authorize(staff, 'content.write');
  const db = getDb();
  const product = await db.product.findUnique({ where: { productKey }, select: { id: true, revisions: { where: { status: 'DRAFT' }, select: { revisionNumber: true } } } });
  if (!product) throw new AppError('NOT_FOUND', 'Không tìm thấy sản phẩm.');
  if (product.revisions.length) throw new AppError('CONFLICT', `Sản phẩm đã có bản nháp #${product.revisions[0]!.revisionNumber}; hãy sửa bản đó.`);
  let input: unknown;
  if ('fromRevisionId' in body) {
    const from = await db.productRevision.findFirst({ where: { id: body.fromRevisionId, productId: product.id }, select: revisionDetailSelect });
    if (!from) throw new AppError('NOT_FOUND', 'Không tìm thấy phiên bản nguồn của sản phẩm này.');
    const c = contentView(from);
    input = { ...c, changeNote: `Sao chép từ phiên bản #${from.revisionNumber}` };
  } else {
    input = body.content;
  }
  return createProductRevision(staff, productKey, input);
}

// ---------- So sánh phiên bản ----------

const textOf = (v: string | null | undefined) => (v && v.trim() ? v : null);

export function diffContent(a: RevisionContentView, b: RevisionContentView): FieldChange[] {
  const changes: FieldChange[] = [];
  const push = (field: string, label: string, before: string | null, after: string | null) => {
    if (before === after) return;
    changes.push({ field, label, change: before === null ? 'added' : after === null ? 'removed' : 'changed', before, after });
  };
  push('name', 'Tên', textOf(a.name), textOf(b.name));
  push('brand', 'Thương hiệu', textOf(a.brand), textOf(b.brand));
  push('shortDescription', 'Mô tả ngắn', textOf(a.shortDescription), textOf(b.shortDescription));
  push('description', 'Mô tả', textOf(a.description), textOf(b.description));
  const attrA = new Map(a.attributes.map((x) => [x.key, x]));
  const attrB = new Map(b.attributes.map((x) => [x.key, x]));
  for (const key of new Set([...attrA.keys(), ...attrB.keys()])) {
    const x = attrA.get(key);
    const y = attrB.get(key);
    push(`attributes.${key}`, y?.label || x?.label || ATTRIBUTE_LABELS[key] || key, x ? `${x.value}\n(nguồn: ${x.sourceUrl})` : null, y ? `${y.value}\n(nguồn: ${y.sourceUrl})` : null);
  }
  const imgA = a.images.map((i) => i.url).join('\n') || null;
  const imgB = b.images.map((i) => i.url).join('\n') || null;
  push('images', 'Ảnh', imgA, imgB);
  return changes;
}

export async function compareRevisions(staff: StaffContext, fromId: string, toId: string): Promise<AdminCompareResponse> {
  authorize(staff, 'content.read');
  const rows = await getDb().productRevision.findMany({ where: { id: { in: [fromId, toId] } }, select: revisionDetailSelect });
  const from = rows.find((r) => r.id === fromId);
  const to = rows.find((r) => r.id === toId);
  if (!from || !to) throw new AppError('NOT_FOUND', 'Không tìm thấy phiên bản.');
  if (from.product.id !== to.product.id) throw new AppError('VALIDATION_ERROR', 'Hai phiên bản phải thuộc cùng một sản phẩm.');
  return {
    from: { id: from.id, number: from.revisionNumber, status: lower(from.status) },
    to: { id: to.id, number: to.revisionNumber, status: lower(to.status) },
    changes: diffContent(contentView(from), contentView(to)),
  };
}
