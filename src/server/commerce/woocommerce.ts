import 'server-only';
import { z } from 'zod';
import { DecimalStringSchema, type StockStatus } from '@/lib/contracts';
import { CommerceProductMismatchError, CommerceTimeoutError, type CommerceAdapter, type CommerceProductRef, type OfferData } from './types';

const priceField = z.union([DecimalStringSchema, z.literal('')]);

const WooProductSchema = z.object({
  id: z.int(),
  status: z.string(),
  permalink: z.string(),
  price: priceField,
  regular_price: priceField,
  on_sale: z.boolean(),
  stock_status: z.string().nullable().optional(),
});

const WooCurrencySchema = z.object({ code: z.string().regex(/^[A-Z]{3}$/) });

/**
 * Chỉ "instock" mới là còn hàng. "onbackorder" (đặt trước, hiện không có hàng sẵn) tính là hết hàng.
 * Giá trị khác hoặc thiếu: unknown, không bao giờ đoán là còn hàng.
 */
export function mapStockStatus(value: string | null | undefined): StockStatus {
  if (value === 'instock') return 'in_stock';
  if (value === 'outofstock' || value === 'onbackorder') return 'out_of_stock';
  return 'unknown';
}

const PRODUCT_FIELDS = 'id,status,permalink,price,regular_price,on_sale,stock_status';

export type WooCommerceConfig = {
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
  timeoutMs: number;
};

/** So sánh trang sản phẩm theo host và đường dẫn (bỏ dấu "/" cuối, query, fragment). */
function samePage(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    const path = (u: URL) => decodeURIComponent(u.pathname).replace(/\/+$/, '');
    return x.hostname === y.hostname && path(x) === path(y);
  } catch {
    return false;
  }
}

/**
 * WooCommerce REST API v3, chỉ GET. Khóa API cần quyền Read; mã không gọi endpoint ghi nào.
 * Chỉ hỏi theo ID sản phẩm đã xác minh (Product.wooCommerceProductId); không tìm theo tên hay slug.
 * Thông báo lỗi không chứa khóa API hay nội dung phản hồi.
 */
export function createWooCommerceAdapter(config: WooCommerceConfig, fetchImpl: typeof fetch = fetch): CommerceAdapter {
  const authorization = `Basic ${Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64')}`;

  async function getJson(path: string, signal: AbortSignal): Promise<{ status: number; body: unknown }> {
    const url = new URL(path, config.baseUrl);
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { authorization, accept: 'application/json' },
      signal,
      cache: 'no-store',
      redirect: 'error', // không theo chuyển hướng (tránh gửi header Authorization tới host khác)
    });
    if (response.status === 404) return { status: 404, body: null };
    if (!response.ok) throw new Error(`WooCommerce trả HTTP ${response.status}`);
    return { status: response.status, body: await response.json() };
  }

  return {
    dataSource: 'woocommerce',
    requiresVerifiedProductId: true,
    async getOffer(ref: CommerceProductRef): Promise<OfferData | null> {
      if (ref.wooCommerceProductId === null) throw new Error('Thiếu WooCommerce product ID đã xác minh');
      const signal = AbortSignal.timeout(config.timeoutMs);
      try {
        const [product, currency] = await Promise.all([
          getJson(`/wp-json/wc/v3/products/${ref.wooCommerceProductId}?_fields=${PRODUCT_FIELDS}`, signal),
          getJson('/wp-json/wc/v3/data/currencies/current', signal),
        ]);
        if (product.status === 404) return null;
        const p = WooProductSchema.parse(product.body);
        if (p.id !== ref.wooCommerceProductId) throw new CommerceProductMismatchError(`ID ${p.id} khác ${ref.wooCommerceProductId}`);
        if (!samePage(p.permalink, ref.externalProductUrl)) throw new CommerceProductMismatchError('permalink khác trang sản phẩm đã duyệt');
        if (p.status !== 'publish' || p.price === '') return null;
        if (currency.status === 404) throw new Error('Không đọc được tiền tệ của cửa hàng');
        const { code } = WooCurrencySchema.parse(currency.body);

        const onSale = p.on_sale && p.regular_price !== '' && p.regular_price !== p.price;
        return {
          currency: code,
          price: p.price,
          regularPrice: onSale ? p.regular_price : null,
          onSale,
          stockStatus: mapStockStatus(p.stock_status),
        };
      } catch (error) {
        if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) throw new CommerceTimeoutError();
        throw error;
      }
    },
  };
}
