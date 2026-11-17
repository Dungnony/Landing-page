import 'server-only';
import type { PageContext } from '@/lib/contracts';
import { publicProductWhere } from '../catalog/service';
import { getDb } from '../db/client';
import type { PageProduct } from './prompt';

export type ResolvedPageContext = { product: PageProduct; categoryKey: string | null; ignored: string[] };

/**
 * Kiểm tra trang khách đang xem với database. Client gửi gì cũng không được tin:
 * - productKey phải là sản phẩm đang công khai; không thì bỏ qua.
 * - categoryKey phải là danh mục đã xuất bản; mâu thuẫn với danh mục của sản phẩm thì lấy danh mục của sản phẩm.
 */
export async function resolvePageContext(context: PageContext): Promise<ResolvedPageContext> {
  const ignored: string[] = [];
  const db = getDb();
  let product: PageProduct = null;
  if (context.productKey) {
    const row = await db.product.findFirst({
      where: publicProductWhere({ productKey: context.productKey }),
      select: { productKey: true, category: { select: { categoryKey: true } }, publishedRevision: { select: { name: true } } },
    });
    if (row?.publishedRevision) product = { productKey: row.productKey, categoryKey: row.category.categoryKey, name: row.publishedRevision.name };
    else ignored.push('productKey');
  }
  let categoryKey: string | null = product?.categoryKey ?? null;
  if (context.categoryKey && !product) {
    const category = await db.category.findFirst({ where: { categoryKey: context.categoryKey, status: 'PUBLISHED' }, select: { categoryKey: true } });
    if (category) categoryKey = category.categoryKey;
    else ignored.push('categoryKey');
  } else if (context.categoryKey && product && context.categoryKey !== product.categoryKey) {
    ignored.push('categoryKey');
  }
  return { product, categoryKey, ignored };
}

/** Tên của các sản phẩm còn công khai trong danh sách (giữ thứ tự); sản phẩm đã gỡ bị bỏ. */
export async function publicProductNames(keys: string[]): Promise<{ productKey: string; name: string }[]> {
  if (!keys.length) return [];
  const rows = await getDb().product.findMany({
    where: publicProductWhere({ productKey: { in: keys } }),
    select: { productKey: true, publishedRevision: { select: { name: true } } },
  });
  const names = new Map(rows.map((r) => [r.productKey, r.publishedRevision?.name ?? r.productKey]));
  return keys.filter((k) => names.has(k)).map((k) => ({ productKey: k, name: names.get(k)! }));
}
