import 'server-only';
import { recordAudit } from '../audit';
import { toRevisionRow } from '../catalog/revisions';
import { validateRevisionContent } from '../catalog/attributes';
import { getDb, type Tx } from '../db/client';
import { KnowledgeContentSchema } from '../knowledge/versions';
import type { DraftBundle } from './input';
import { buildPlan, type Exclusion, type Flag, type PlannedIssue, type PlannedKnowledge, type PlannedProduct } from './plan';

/**
 * Nhập dữ liệu nháp vào database.
 *
 * Quy tắc:
 * - Mọi nội dung vào ở trạng thái DRAFT; xuất bản cần nhân viên duyệt (quy trình trong catalog/revisions, knowledge/versions).
 * - Không bao giờ sửa phiên bản đã duyệt / xuất bản / lưu trữ (database cũng chặn). Nguồn đổi -> phiên bản nháp MỚI.
 * - Bản nháp do hệ thống tạo trước đó được cập nhật tại chỗ; bản nháp do nhân viên viết thì không đụng tới.
 * - Mỗi bản ghi giữ nguồn: SourceSnapshot (url, thời điểm, hash), trích dẫn theo thuộc tính, phạm vi (sản phẩm / chính sách).
 * - Chế độ mặc định là xem trước (dry-run): tính chênh lệch, không ghi gì.
 */

export type FieldDiff = { field: string; before: string | null; after: string | null };

export type RecordAction =
  | 'created' // bản ghi mới, phiên bản 1 ở DRAFT
  | 'unchanged' // nội dung giống phiên bản mới nhất
  | 'draft_updated' // cập nhật bản nháp do hệ thống tạo
  | 'new_draft' // nguồn đổi so với phiên bản đã duyệt/xuất bản: tạo phiên bản nháp mới, bản cũ giữ nguyên
  | 'skipped_staff_draft'; // đang có bản nháp do nhân viên viết: không ghi đè, chỉ báo chênh lệch

export type ProductReport = {
  productKey: string;
  action: RecordAction;
  publishedVersion: number | null;
  diff: FieldDiff[];
  excluded: Exclusion[];
  flags: Flag[];
  /** Cờ dữ liệu: số cờ mới tạo ở lần nhập này / tổng số cờ trong kế hoạch. */
  issues: { planned: number; created: number };
  notes: string[];
};
export type KnowledgeReport = { entryKey: string; scope: string; action: RecordAction; publishedVersion: number | null; diff: FieldDiff[]; flags: Flag[]; issues: { planned: number; created: number } };

export type IngestionReport = {
  mode: 'dry-run' | 'apply';
  startedAt: string;
  sources: { sourceKey: string; status: 'new' | 'unchanged' | 'changed' }[];
  categories: { categoryKey: string; action: 'created' | 'unchanged' | 'differs'; notes: string[] }[];
  products: ProductReport[];
  knowledge: KnowledgeReport[];
  warnings: string[];
  summary: Record<string, number>;
};

/**
 * Tạo cờ dữ liệu còn thiếu theo mã. Không sửa cờ đã có (cờ đã đóng thì giữ nguyên quyết định của người duyệt).
 * Chạy cả khi nội dung không đổi: cờ mới trong báo cáo kiểm tra vẫn được ghi nhận.
 */
async function ensureIssues(tx: Tx, target: { productId: string } | { knowledgeEntryId: string }, issues: PlannedIssue[]): Promise<number> {
  if (!issues.length) return 0;
  const existing = new Set((await tx.contentIssue.findMany({ where: { ...target, code: { in: issues.map((i) => i.code) } }, select: { code: true } })).map((i) => i.code));
  const fresh = issues.filter((i) => !existing.has(i.code));
  for (const issue of fresh) {
    await tx.contentIssue.create({ data: { ...target, ...issue, blocking: issue.kind !== 'MISSING', createdById: null } });
  }
  return fresh.length;
}

// ---------- So sánh nội dung (bỏ qua id snapshot: nguồn cùng nội dung thì không coi là đổi) ----------

type Canonical = Record<string, string | null>;

function canonicalProduct(c: { name: string; brand: string | null; shortDescription: string | null; description: string | null; attributes: unknown; images: unknown }): Canonical {
  const out: Canonical = { name: c.name, brand: c.brand, shortDescription: c.shortDescription, description: c.description };
  const attrs = Array.isArray(c.attributes) ? (c.attributes as Record<string, unknown>[]) : [];
  for (const a of attrs) out[`attributes.${String(a.key)}`] = `${String(a.value)} [nguồn: ${String(a.sourceUrl)}]`;
  const images = Array.isArray(c.images) ? (c.images as Record<string, unknown>[]) : [];
  out.images = images.map((i) => String(i.url)).sort().join('\n') || null;
  return out;
}

function diffCanonical(before: Canonical | null, after: Canonical): FieldDiff[] {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after)])].sort();
  const cut = (v: string | null | undefined) => (v == null ? null : v.length > 300 ? `${v.slice(0, 299)}…` : v);
  return keys.flatMap((field) => {
    const b = before?.[field] ?? null;
    const a = after[field] ?? null;
    return b === a ? [] : [{ field, before: cut(b), after: cut(a) }];
  });
}

const canonicalKnowledge = (k: { title: string; content: string; sourceUrl: string; sourceSection: string | null }): Canonical => ({
  title: k.title,
  content: k.content,
  sourceUrl: k.sourceUrl,
  sourceSection: k.sourceSection,
});

// ---------- Áp dụng ----------

async function snapshotIdMap(tx: Tx, keys: string[]): Promise<Map<string, string>> {
  // Bản chụp mới nhất của mỗi nguồn.
  const rows = await tx.sourceSnapshot.findMany({ where: { sourceKey: { in: keys } }, orderBy: { fetchedAt: 'desc' }, select: { id: true, sourceKey: true } });
  const map = new Map<string, string>();
  for (const r of rows) if (!map.has(r.sourceKey)) map.set(r.sourceKey, r.id);
  return map;
}

async function ingestProduct(p: PlannedProduct, apply: boolean, snapshots: Map<string, string>): Promise<ProductReport> {
  const db = getDb();
  const notes: string[] = [];
  const category = await db.category.findUnique({ where: { categoryKey: p.categoryKey }, select: { id: true, productType: true } });
  const product = await db.product.findUnique({
    where: { productKey: p.productKey },
    select: {
      id: true,
      externalProductUrl: true,
      categoryId: true,
      publishedRevision: { select: { revisionNumber: true } },
      revisions: {
        orderBy: { revisionNumber: 'desc' },
        take: 1,
        select: { id: true, revisionNumber: true, status: true, createdById: true, name: true, brand: true, shortDescription: true, description: true, attributes: true, images: true },
      },
    },
  });
  const latest = product?.revisions[0] ?? null;
  const desired = canonicalProduct(p.content);
  const diff = diffCanonical(latest ? canonicalProduct(latest) : null, desired);
  const base = { productKey: p.productKey, publishedVersion: product?.publishedRevision?.revisionNumber ?? null, excluded: p.excluded, flags: p.flags, notes, issues: { planned: p.issues.length, created: 0 } };

  if (product && product.externalProductUrl !== p.externalProductUrl) {
    notes.push(`Link sản phẩm đổi: ${product.externalProductUrl} -> ${p.externalProductUrl}. Không tự cập nhật; cần nhân viên xác minh.`);
  }

  let action: RecordAction;
  if (!latest) action = 'created';
  else if (!diff.length) action = 'unchanged';
  else if (latest.status === 'DRAFT' && latest.createdById === null) action = 'draft_updated';
  else if (latest.status === 'DRAFT') action = 'skipped_staff_draft';
  else action = 'new_draft';

  if (apply && product && (action === 'unchanged' || action === 'skipped_staff_draft')) {
    base.issues.created = await db.$transaction((tx) => ensureIssues(tx, { productId: product.id }, p.issues));
  }
  if (!apply || action === 'unchanged' || action === 'skipped_staff_draft') return { ...base, action, diff };
  if (!category && !product) throw new Error(`Danh mục "${p.categoryKey}" chưa có trong database`);

  // Kiểm tra nội dung theo loại sản phẩm, cùng quy tắc với bản nháp do nhân viên tạo.
  const productType = category?.productType;
  if (!productType) throw new Error(`Không xác định được loại sản phẩm của "${p.productKey}"`);
  const content = validateRevisionContent(productType, {
    ...p.content,
    attributes: p.content.attributes.map(({ sourceKey, ...a }) => ({ ...a, ...(snapshots.get(sourceKey) ? { sourceSnapshotId: snapshots.get(sourceKey) } : {}) })),
    sourceSnapshotId: snapshots.get(p.sourceKey) ?? null,
    changeNote: `Nhập tự động từ ${p.sourceKey}`,
  });

  await db.$transaction(async (tx) => {
    let productId = product?.id;
    if (!productId) {
      productId = (
        await tx.product.create({
          data: { productKey: p.productKey, slug: p.slug, categoryId: category!.id, externalProductUrl: p.externalProductUrl },
          select: { id: true },
        })
      ).id;
    }
    let revisionId: string;
    if (action === 'draft_updated') {
      revisionId = latest!.id;
      await tx.productRevision.update({ where: { id: revisionId }, data: toRevisionRow(content) });
    } else {
      revisionId = (
        await tx.productRevision.create({
          data: { productId, revisionNumber: (latest?.revisionNumber ?? 0) + 1, createdById: null, ...toRevisionRow(content) },
          select: { id: true },
        })
      ).id;
    }
    await recordAudit(tx, {
      actor: null,
      action: `ingestion.product.${action}`,
      entityType: 'ProductRevision',
      entityId: revisionId,
      metadata: { productKey: p.productKey, changedFields: diff.map((d) => d.field), flags: p.flags.map((f) => f.field) },
    });
    base.issues.created = await ensureIssues(tx, { productId }, p.issues);
  });
  return { ...base, action, diff };
}

async function ingestKnowledge(k: PlannedKnowledge, apply: boolean, snapshots: Map<string, string>): Promise<KnowledgeReport> {
  const db = getDb();
  const entry = await db.knowledgeEntry.findUnique({
    where: { entryKey: k.entryKey },
    select: {
      id: true,
      publishedVersion: { select: { versionNumber: true } },
      versions: { orderBy: { versionNumber: 'desc' }, take: 1, select: { id: true, versionNumber: true, status: true, createdById: true, title: true, content: true, sourceUrl: true, sourceSection: true } },
    },
  });
  const latest = entry?.versions[0] ?? null;
  const desired = canonicalKnowledge(k.content);
  const diff = diffCanonical(latest ? canonicalKnowledge(latest) : null, desired);
  const scope = k.productKey ? `product:${k.productKey}` : `policy:${k.policyKind}`;
  const base = { entryKey: k.entryKey, scope, publishedVersion: entry?.publishedVersion?.versionNumber ?? null, flags: k.flags, issues: { planned: k.issues.length, created: 0 } };

  let action: RecordAction;
  if (!latest) action = 'created';
  else if (!diff.length) action = 'unchanged';
  else if (latest.status === 'DRAFT' && latest.createdById === null) action = 'draft_updated';
  else if (latest.status === 'DRAFT') action = 'skipped_staff_draft';
  else action = 'new_draft';
  if (apply && entry && (action === 'unchanged' || action === 'skipped_staff_draft')) {
    base.issues.created = await db.$transaction((tx) => ensureIssues(tx, { knowledgeEntryId: entry.id }, k.issues));
  }
  if (!apply || action === 'unchanged' || action === 'skipped_staff_draft') return { ...base, action, diff };

  const content = KnowledgeContentSchema.parse({
    title: k.content.title,
    content: k.content.content,
    sourceUrl: k.content.sourceUrl,
    sourceSection: k.content.sourceSection,
    sourceSnapshotId: snapshots.get(k.content.sourceKey) ?? null,
    changeNote: `Nhập tự động từ ${k.content.sourceKey}`,
  });
  await db.$transaction(async (tx) => {
    let entryId = entry?.id;
    if (!entryId) {
      const productId = k.productKey ? (await tx.product.findUniqueOrThrow({ where: { productKey: k.productKey }, select: { id: true } })).id : null;
      entryId = (await tx.knowledgeEntry.create({ data: { entryKey: k.entryKey, type: k.type, productId, policyKind: k.policyKind, sortOrder: k.sortOrder }, select: { id: true } })).id;
    }
    let versionId: string;
    if (action === 'draft_updated') {
      versionId = latest!.id;
      await tx.knowledgeVersion.update({ where: { id: versionId }, data: content });
    } else {
      versionId = (await tx.knowledgeVersion.create({ data: { entryId, versionNumber: (latest?.versionNumber ?? 0) + 1, createdById: null, ...content }, select: { id: true } })).id;
    }
    await recordAudit(tx, {
      actor: null,
      action: `ingestion.knowledge.${action}`,
      entityType: 'KnowledgeVersion',
      entityId: versionId,
      metadata: { entryKey: k.entryKey, changedFields: diff.map((d) => d.field) },
    });
    base.issues.created = await ensureIssues(tx, { knowledgeEntryId: entryId }, k.issues);
  });
  return { ...base, action, diff };
}

/** Chạy pipeline nhập. `apply = false`: chỉ xem trước. Mọi bước đều được chờ xong trước khi trả kết quả. */
export async function runIngestion(bundle: DraftBundle, options: { apply: boolean; now?: Date }): Promise<IngestionReport> {
  const plan = buildPlan(bundle);
  const db = getDb();
  const startedAt = (options.now ?? new Date()).toISOString();

  // 1. Snapshot nguồn: chỉ thêm (bảng chỉ-thêm). Nội dung nguồn đổi -> snapshot mới, giữ snapshot cũ.
  const sources: IngestionReport['sources'] = [];
  for (const s of plan.snapshots) {
    const existing = await db.sourceSnapshot.findFirst({ where: { sourceKey: s.sourceKey }, orderBy: { fetchedAt: 'desc' }, select: { contentSha256: true } });
    const same = await db.sourceSnapshot.findUnique({ where: { sourceKey_contentSha256: { sourceKey: s.sourceKey, contentSha256: s.contentSha256 } }, select: { id: true } });
    sources.push({ sourceKey: s.sourceKey, status: same ? 'unchanged' : existing ? 'changed' : 'new' });
    if (options.apply && !same) await db.sourceSnapshot.create({ data: s });
  }
  const snapshots = await db.$transaction((tx) => snapshotIdMap(tx, plan.snapshots.map((s) => s.sourceKey)));

  // 2. Danh mục: tạo nếu chưa có (DRAFT). Đã có thì không sửa, chỉ báo khác biệt.
  const categories: IngestionReport['categories'] = [];
  for (const c of plan.categories) {
    const existing = await db.category.findUnique({ where: { categoryKey: c.categoryKey }, select: { name: true, productType: true } });
    if (!existing) {
      if (options.apply) await db.category.create({ data: { categoryKey: c.categoryKey, slug: c.categoryKey, name: c.name, productType: c.productType, sourceUrl: c.sourceUrl } });
      categories.push({ categoryKey: c.categoryKey, action: 'created', notes: [] });
    } else {
      const notes = [
        ...(existing.name !== c.name ? [`Tên nguồn "${c.name}" khác tên hiện tại "${existing.name}"; không tự sửa.`] : []),
        ...(existing.productType !== c.productType ? [`Loại sản phẩm khác (${existing.productType} / ${c.productType}); không tự sửa.`] : []),
      ];
      categories.push({ categoryKey: c.categoryKey, action: notes.length ? 'differs' : 'unchanged', notes });
    }
  }

  // 3. Sản phẩm, rồi 4. tri thức (cần sản phẩm đã có).
  const products: ProductReport[] = [];
  for (const p of plan.products) products.push(await ingestProduct(p, options.apply, snapshots));
  const knowledge: KnowledgeReport[] = [];
  for (const k of plan.knowledge) {
    if (!options.apply && k.productKey && products.find((p) => p.productKey === k.productKey)?.action === 'created') {
      knowledge.push({ entryKey: k.entryKey, scope: `product:${k.productKey}`, action: 'created', publishedVersion: null, diff: diffCanonical(null, canonicalKnowledge(k.content)), flags: k.flags, issues: { planned: k.issues.length, created: 0 } });
      continue;
    }
    knowledge.push(await ingestKnowledge(k, options.apply, snapshots));
  }

  const count = (items: { action: string }[], prefix: string) =>
    Object.fromEntries(Object.entries(Object.groupBy(items, (i) => i.action)).map(([action, list]) => [`${prefix}.${action}`, list?.length ?? 0]));
  return {
    mode: options.apply ? 'apply' : 'dry-run',
    startedAt,
    sources,
    categories,
    products,
    knowledge,
    warnings: plan.warnings,
    summary: {
      ...count(sources.map((s) => ({ action: s.status })), 'sources'),
      ...count(products, 'products'),
      ...count(knowledge, 'knowledge'),
      flagged: [...products, ...knowledge].filter((r) => r.flags.length).length,
      issuesPlanned: [...products, ...knowledge].reduce((n, r) => n + r.issues.planned, 0),
      issuesCreated: [...products, ...knowledge].reduce((n, r) => n + r.issues.created, 0),
    },
  };
}
