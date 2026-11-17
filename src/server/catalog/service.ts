import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import {
  ProductAttributeSchema,
  ProductImageSchema,
  type CategoryListResponse,
  type ProductAttribute,
  type ProductImage,
  type ProductListQuery,
  type ProductListResponse,
  type ProductPublic,
  type ProductSummary,
} from '@/lib/contracts';
import { normalizeSearchText } from '@/lib/search';
import { getDb } from '../db/client';
import { AppError } from '../errors';
import { decodeCursor, encodeCursor } from './cursor';

/**
 * ĐIỀU KIỆN CÔNG KHAI DUY NHẤT cho sản phẩm: có phiên bản đang xuất bản và danh mục PUBLISHED.
 * Mọi truy vấn công khai đi qua publicProductWhere(), điều kiện này được ghép bằng AND
 * nên không bị điều kiện lọc khác (category, query, cursor) ghi đè do vô tình.
 */
const PUBLIC_PRODUCT = {
  publishedRevisionId: { not: null },
  publishedRevision: { is: { status: 'PUBLISHED' } },
  category: { is: { status: 'PUBLISHED' } },
} as const satisfies Prisma.ProductWhereInput;

export function publicProductWhere(...filters: Prisma.ProductWhereInput[]): Prisma.ProductWhereInput {
  return { AND: [PUBLIC_PRODUCT, ...filters] };
}

/** Các trường công khai được chọn tường minh; không đọc nguyên bản ghi. */
const summarySelect = {
  productKey: true,
  slug: true,
  externalProductUrl: true,
  category: { select: { categoryKey: true } },
  publishedRevision: { select: { name: true, brand: true, shortDescription: true, images: true } },
} as const satisfies Prisma.ProductSelect;

/** Đọc mảng JSON đã lưu; bỏ phần tử sai dạng hoặc ngoài allowlist thay vì làm hỏng cả trang. */
function parseList<T>(value: unknown, parse: (item: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.map(parse).filter((x): x is T => x !== null) : [];
}

const toImage = (item: unknown): ProductImage | null => {
  if (typeof item !== 'object' || item === null) return null;
  const { url, alt = null, width = null, height = null } = item as Record<string, unknown>;
  const parsed = ProductImageSchema.safeParse({ url, alt, width, height });
  return parsed.success ? parsed.data : null;
};

const toAttribute = (item: unknown): ProductAttribute | null => {
  if (typeof item !== 'object' || item === null) return null;
  const { key, label, value, sourceUrl } = item as Record<string, unknown>;
  const parsed = ProductAttributeSchema.safeParse({ key, label, value, sourceUrl });
  return parsed.success ? parsed.data : null;
};

export async function listCategories(): Promise<CategoryListResponse> {
  const rows = await getDb().category.findMany({
    where: { status: 'PUBLISHED' },
    orderBy: [{ sortOrder: 'asc' }, { categoryKey: 'asc' }],
    select: {
      categoryKey: true,
      name: true,
      description: true,
      _count: { select: { products: { where: publicProductWhere() } } },
    },
  });
  return {
    items: rows.map((row) => ({
      categoryKey: row.categoryKey,
      name: row.name,
      description: row.description,
      productCount: row._count.products,
    })),
  };
}

/** Danh sách có giới hạn, phân trang cursor, tìm kiếm có/không dấu theo tên và thương hiệu. */
export async function listProducts(query: ProductListQuery): Promise<ProductListResponse> {
  const afterKey = query.cursor ? decodeCursor(query.cursor) : undefined;
  const search = query.query ? normalizeSearchText(query.query) : '';
  // Từ khóa chỉ toàn ký tự đặc biệt thì không có gì để tìm.
  if (query.query && !search) return { items: [], nextCursor: null };

  const rows = await getDb().product.findMany({
    where: publicProductWhere(
      query.category ? { category: { is: { categoryKey: query.category } } } : {},
      // Mọi từ phải xuất hiện (không phân biệt thứ tự): "tieu xuyen" vẫn tìm thấy "Muối Xuyên Tiêu".
      ...search.split(' ').map((word) => ({ publishedRevision: { is: { searchText: { contains: word } } } })),
      afterKey ? { productKey: { gt: afterKey } } : {},
    ),
    orderBy: { productKey: 'asc' },
    take: query.limit + 1, // lấy dư 1 dòng để biết còn trang kế hay không
    select: summarySelect,
  });

  const page = rows.slice(0, query.limit);
  const items: ProductSummary[] = page.flatMap((row) => {
    const revision = row.publishedRevision;
    if (!revision) return [];
    return [
      {
        productKey: row.productKey,
        slug: row.slug,
        categoryKey: row.category.categoryKey,
        name: revision.name,
        brand: revision.brand,
        shortDescription: revision.shortDescription,
        primaryImage: parseList(revision.images, toImage)[0] ?? null,
        externalProductUrl: row.externalProductUrl,
      },
    ];
  });
  const last = page.at(-1);
  return { items, nextCursor: rows.length > query.limit && last ? encodeCursor(last.productKey) : null };
}

/** Sản phẩm công khai. Chưa xuất bản, đã lưu trữ hoặc danh mục chưa công khai: 404. */
export async function getProduct(productKey: string): Promise<ProductPublic> {
  const row = await getDb().product.findFirst({
    where: publicProductWhere({ productKey }),
    select: {
      productKey: true,
      slug: true,
      externalProductUrl: true,
      category: { select: { categoryKey: true } },
      publishedRevision: {
        select: { name: true, brand: true, shortDescription: true, description: true, attributes: true, images: true, publishedAt: true },
      },
    },
  });
  const revision = row?.publishedRevision;
  if (!row || !revision?.publishedAt) throw new AppError('NOT_FOUND', 'Không tìm thấy sản phẩm.');

  const images = parseList(revision.images, toImage);
  const publishedAt = revision.publishedAt.toISOString();
  return {
    productKey: row.productKey,
    slug: row.slug,
    categoryKey: row.category.categoryKey,
    name: revision.name,
    brand: revision.brand,
    shortDescription: revision.shortDescription,
    primaryImage: images[0] ?? null,
    externalProductUrl: row.externalProductUrl,
    description: revision.description,
    attributes: parseList(revision.attributes, toAttribute),
    images,
    publishedAt,
    // Nội dung công khai chỉ đổi khi xuất bản phiên bản mới.
    updatedAt: publishedAt,
  };
}

export type ProductCommerceRef = {
  productId: string;
  productKey: string;
  externalProductUrl: string;
  /** ID WooCommerce đã được nhân viên xác minh và gán; null = chưa liên kết. */
  wooCommerceProductId: number | null;
};

/** Thông tin tối thiểu để hỏi hệ thống bán hàng, chỉ cho sản phẩm công khai. Không trả ra API. */
export async function getProductCommerceRef(productKey: string): Promise<ProductCommerceRef> {
  const row = await getDb().product.findFirst({
    where: publicProductWhere({ productKey }),
    select: { id: true, productKey: true, externalProductUrl: true, wooCommerceProductId: true },
  });
  if (!row) throw new AppError('NOT_FOUND', 'Không tìm thấy sản phẩm.');
  return { productId: row.id, productKey: row.productKey, externalProductUrl: row.externalProductUrl, wooCommerceProductId: row.wooCommerceProductId };
}

/** Thẻ sản phẩm (dạng tóm tắt) cho sản phẩm công khai; null nếu không công khai. */
export async function getProductSummary(productKey: string): Promise<ProductSummary | null> {
  try {
    const p = await getProduct(productKey);
    return {
      productKey: p.productKey,
      slug: p.slug,
      categoryKey: p.categoryKey,
      name: p.name,
      brand: p.brand,
      shortDescription: p.shortDescription,
      primaryImage: p.primaryImage,
      externalProductUrl: p.externalProductUrl,
    };
  } catch (error) {
    if (error instanceof AppError && error.code === 'NOT_FOUND') return null;
    throw error;
  }
}
