import 'server-only';
import type { ProductImage, ProductSummary } from '@/lib/contracts';
import type { Highlight, ProductCardData, ProductPageData, RunwayData } from '@/lib/storefront-types';
import { CARD_HIGHLIGHTS, STOREFRONTS, type ProductTypeName } from '@/lib/product-display';
import { getProduct, listCategories, listProducts, publicProductWhere } from '../catalog/service';
import { getDb } from '../db/client';
import { AppError } from '../errors';

/**
 * Dữ liệu cho các trang website (Server Components). Chỉ đọc nội dung đã xuất bản, qua catalog service.
 * Khi database chưa cấu hình, trả { status: 'unavailable' } để trang hiển thị trạng thái trung thực, không dùng dữ liệu giả.
 */
export type Loaded<T> = { status: 'ok'; data: T } | { status: 'unavailable' };

async function load<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { status: 'ok', data: await fn() };
  } catch (error) {
    if (error instanceof AppError && error.code === 'FEATURE_UNAVAILABLE') return { status: 'unavailable' };
    throw error;
  }
}

export type CategoryPageData = {
  categoryKey: string;
  name: string;
  description: string | null;
  productType: ProductTypeName;
  products: ProductCardData[];
};

async function highlightsFor(productKeys: string[], productType: ProductTypeName): Promise<Map<string, Highlight[]>> {
  if (!productKeys.length) return new Map();
  const rows = await getDb().product.findMany({
    where: publicProductWhere({ productKey: { in: productKeys } }),
    select: { productKey: true, publishedRevision: { select: { attributes: true } } },
  });
  const wanted = CARD_HIGHLIGHTS[productType];
  return new Map(
    rows.map((row) => {
      const attributes = Array.isArray(row.publishedRevision?.attributes) ? (row.publishedRevision.attributes as Record<string, unknown>[]) : [];
      const highlights = wanted.flatMap((key) => {
        const a = attributes.find((x) => x.key === key);
        return a && typeof a.label === 'string' && typeof a.value === 'string' ? [{ label: a.label, value: a.value.split('\n')[0]!.slice(0, 80) }] : [];
      });
      return [row.productKey, highlights];
    }),
  );
}

export function getCategoryPage(categoryKey: string): Promise<Loaded<CategoryPageData | null>> {
  return load(async () => {
    const category = await getDb().category.findFirst({
      where: { categoryKey, status: 'PUBLISHED' },
      select: { categoryKey: true, name: true, description: true, productType: true },
    });
    if (!category) return null;
    const products: ProductSummary[] = [];
    let cursor: string | undefined;
    // Danh mục MVP nhỏ; đọc tối đa 4 trang (200 sản phẩm).
    for (let i = 0; i < 4; i++) {
      const page = await listProducts({ category: categoryKey, limit: 50, ...(cursor ? { cursor } : {}) });
      products.push(...page.items);
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    const highlights = await highlightsFor(products.map((p) => p.productKey), category.productType);
    return {
      categoryKey: category.categoryKey,
      name: category.name,
      description: category.description,
      productType: category.productType,
      products: products.map((p) => ({ ...p, highlights: highlights.get(p.productKey) ?? [] })),
    };
  });
}

export type HomeData = { storefronts: { categoryKey: string; name: string; productCount: number; cover: ProductImage | null; path: string; tagline: string }[] };

export function getHomeData(): Promise<Loaded<HomeData>> {
  return load(async () => {
    const { items: categories } = await listCategories();
    const storefronts = await Promise.all(
      STOREFRONTS.map(async (s) => {
        const category = categories.find((c) => c.categoryKey === s.categoryKey);
        if (!category) return null;
        const page = await listProducts({ category: s.categoryKey, limit: 12 });
        return {
          categoryKey: s.categoryKey,
          name: category.name,
          productCount: category.productCount,
          cover: page.items.find((p) => p.primaryImage)?.primaryImage ?? null,
          path: s.path,
          tagline: s.tagline,
        };
      }),
    );
    return { storefronts: storefronts.filter((s) => s !== null) };
  });
}


/**
 * Trang chủ dạng "runway": mọi sản phẩm đã xuất bản của các gian hàng, theo thứ tự gian hàng.
 * Mỗi gian tối đa 12 sản phẩm để vòng trưng bày không quá dày.
 */
export function getRunwayData(): Promise<Loaded<RunwayData>> {
  return load(async () => {
    const { items: categories } = await listCategories();
    const groups = await Promise.all(
      STOREFRONTS.map(async (s) => {
        const category = categories.find((c) => c.categoryKey === s.categoryKey);
        if (!category) return null;
        const page = await listProducts({ category: s.categoryKey, limit: 12 });
        const highlights = await highlightsFor(page.items.map((p) => p.productKey), s.productType);
        return {
          category: { categoryKey: s.categoryKey, name: category.name, path: s.path, productCount: category.productCount },
          items: page.items.map((p) => ({ ...p, highlights: highlights.get(p.productKey) ?? [], categoryName: category.name, categoryPath: s.path })),
        };
      }),
    );
    const present = groups.filter((g) => g !== null);
    return { categories: present.map((g) => g.category), items: present.flatMap((g) => g.items) };
  });
}

/**
 * Sản phẩm theo slug. Truy cập bằng productKey (khác slug) hoặc slug cũ trùng productKey thì trả `redirectTo`
 * để trang chuyển hướng 308 về slug hiện tại, tránh hai URL cùng nội dung.
 */
export function getProductPage(slugOrKey: string): Promise<Loaded<{ kind: 'page'; data: ProductPageData } | { kind: 'redirect'; slug: string } | null>> {
  return load(async () => {
    const db = getDb();
    const row = await db.product.findFirst({
      where: publicProductWhere({ OR: [{ slug: slugOrKey }, { productKey: slugOrKey }] }),
      select: { productKey: true, slug: true, category: { select: { name: true, productType: true } } },
    });
    if (!row) return null;
    if (row.slug !== slugOrKey) return { kind: 'redirect' as const, slug: row.slug };
    const product = await getProduct(row.productKey);
    const entries = await db.knowledgeEntry.findMany({
      where: { product: { productKey: row.productKey }, publishedVersionId: { not: null }, type: { in: ['USAGE', 'STORAGE', 'SHELF_LIFE', 'WARNING'] } },
      orderBy: [{ type: 'asc' }, { sortOrder: 'asc' }],
      select: { type: true, publishedVersion: { select: { title: true, content: true, sourceUrl: true } } },
      take: 12,
    });
    return {
      kind: 'page' as const,
      data: {
        product,
        productType: row.category.productType,
        categoryName: row.category.name,
        knowledge: entries.flatMap((e) => (e.publishedVersion ? [{ type: e.type, ...e.publishedVersion }] : [])),
      },
    };
  });
}

/** Cho sitemap: mọi sản phẩm công khai. */
export function listPublicProductSlugs(): Promise<Loaded<{ slug: string; updatedAt: Date }[]>> {
  return load(async () =>
    (
      await getDb().product.findMany({
        where: publicProductWhere(),
        select: { slug: true, publishedRevision: { select: { publishedAt: true } } },
        take: 1000,
      })
    ).map((p) => ({ slug: p.slug, updatedAt: p.publishedRevision?.publishedAt ?? new Date(0) })),
  );
}
