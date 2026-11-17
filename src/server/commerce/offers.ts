import 'server-only';
import { SUPPORTED_CURRENCIES, type OfferUnavailableReason, type ProductOffer, type StockStatus } from '@/lib/contracts';
import type { OfferStockStatus } from '@/generated/prisma/enums';
import { getProductCommerceRef } from '../catalog/service';
import { getEnv, type Env } from '../config/env';
import { getFeatures } from '../config/features';
import { getDb } from '../db/client';
import { mockCommerceAdapter } from './mock';
import { CommerceProductMismatchError, CommerceTimeoutError, type CommerceAdapter, type CommerceProductRef, type OfferData } from './types';
import { createWooCommerceAdapter } from './woocommerce';

/**
 * Chọn adapter theo cấu hình. Trả null khi commerce tắt, thiếu credentials hoặc cấu hình sai
 * (ví dụ COMMERCE_MODE=mock ở staging/production). Không có đường lui sang mock.
 */
export function resolveCommerceAdapter(env: Env = getEnv()): CommerceAdapter | null {
  const status = getFeatures(env).commerce;
  if (status.status !== 'available') {
    if (status.status === 'misconfigured') console.warn(`[commerce] cấu hình sai: ${status.reason}`);
    return null;
  }
  if (env.commerceMode === 'mock') return mockCommerceAdapter;
  return createWooCommerceAdapter({
    baseUrl: env.woocommerceUrl!,
    consumerKey: env.woocommerceConsumerKey!,
    consumerSecret: env.woocommerceConsumerSecret!,
    timeoutMs: env.commerceTimeoutMs,
  });
}

const isSupportedCurrency = (code: string): code is (typeof SUPPORTED_CURRENCIES)[number] =>
  (SUPPORTED_CURRENCIES as readonly string[]).includes(code);

function unavailable(ref: CommerceProductRef, reason: OfferUnavailableReason, fetchedAt: Date, expiresAt: Date | null = null): ProductOffer {
  return {
    status: 'unavailable',
    productKey: ref.productKey,
    externalProductUrl: ref.externalProductUrl,
    currency: null,
    price: null,
    stockStatus: 'unknown',
    reason,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: expiresAt?.toISOString() ?? null,
  };
}

/** Kết quả hỏi hệ thống bán hàng, trước khi lưu đệm. */
type Lookup =
  | { kind: 'offer'; data: OfferData & { currency: 'VND' } }
  /** Trạng thái ổn định, được lưu đệm. */
  | { kind: 'none'; reason: 'no_current_data' | 'currency_unsupported' }
  /** Lỗi hoặc cấu hình, KHÔNG lưu đệm. */
  | { kind: 'error'; reason: 'not_linked' | 'product_mismatch' | 'timeout' | 'upstream_error' };

async function lookup(ref: CommerceProductRef, adapter: CommerceAdapter): Promise<Lookup> {
  // Không đoán sản phẩm: chưa có ID đã xác minh thì không hỏi WooCommerce.
  if (adapter.requiresVerifiedProductId && ref.wooCommerceProductId === null) return { kind: 'error', reason: 'not_linked' };
  let data: OfferData | null;
  try {
    data = await adapter.getOffer(ref);
  } catch (error) {
    const reason = error instanceof CommerceTimeoutError ? 'timeout' : error instanceof CommerceProductMismatchError ? 'product_mismatch' : 'upstream_error';
    // Chỉ ghi loại lỗi và thông báo đã được adapter làm sạch; không ghi khóa API hay nội dung phản hồi.
    console.warn(`[commerce] ${adapter.dataSource} ${reason} cho ${ref.productKey}: ${error instanceof Error ? error.message : 'unknown'}`);
    return { kind: 'error', reason };
  }
  if (!data) return { kind: 'none', reason: 'no_current_data' };
  // Không gắn nhãn VND lên số tiền của tiền tệ khác.
  if (!isSupportedCurrency(data.currency)) {
    console.warn(`[commerce] ${ref.productKey}: tiền tệ ${data.currency} chưa được hỗ trợ`);
    return { kind: 'none', reason: 'currency_unsupported' };
  }
  return { kind: 'offer', data: { ...data, currency: data.currency } };
}

function available(ref: CommerceProductRef, data: OfferData & { currency: 'VND' }, dataSource: CommerceAdapter['dataSource'], fetchedAt: Date, expiresAt: Date): ProductOffer {
  return {
    status: 'available',
    productKey: ref.productKey,
    externalProductUrl: ref.externalProductUrl,
    currency: data.currency,
    price: data.price,
    regularPrice: data.regularPrice,
    onSale: data.onSale,
    stockStatus: data.stockStatus,
    dataSource,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
}

const STOCK_TO_DB: Record<StockStatus, OfferStockStatus> = { in_stock: 'IN_STOCK', out_of_stock: 'OUT_OF_STOCK', unknown: 'UNKNOWN' };
const STOCK_FROM_DB: Record<OfferStockStatus, StockStatus> = { IN_STOCK: 'in_stock', OUT_OF_STOCK: 'out_of_stock', UNKNOWN: 'unknown' };
const SOURCE_TO_DB = { woocommerce: 'WOOCOMMERCE', mock: 'MOCK' } as const;

/**
 * Giá hiện hành của một sản phẩm công khai (chưa xuất bản: 404).
 *
 * Bộ đệm OfferCache:
 * - Chỉ dùng khi CHƯA hết hạn và cùng nguồn dữ liệu với cấu hình hiện tại. Bộ đệm hết hạn không bao giờ được trả
 *   như giá hiện hành, kể cả khi lần lấy lại bị lỗi.
 * - Chỉ lưu kết quả ổn định (có giá, không có giá, tiền tệ không hỗ trợ). Lỗi, timeout, chưa liên kết thì không lưu.
 * - Không bao giờ dùng giá khảo sát (data/*.draft.json) khi hệ thống bán hàng lỗi.
 */
export async function getProductOffer(productKey: string, now: Date = new Date()): Promise<ProductOffer> {
  const env = getEnv();
  const { productId, ...ref } = await getProductCommerceRef(productKey);
  const adapter = resolveCommerceAdapter(env);
  if (!adapter) return unavailable(ref, 'not_configured', now);

  const db = getDb();
  const dataSource = SOURCE_TO_DB[adapter.dataSource];
  const cached = await db.offerCache.findUnique({ where: { productId } });
  if (cached && cached.dataSource === dataSource && cached.expiresAt > now) {
    if (cached.hasOffer && cached.priceAmount && cached.currency && isSupportedCurrency(cached.currency)) {
      return available(
        ref,
        {
          currency: cached.currency,
          price: cached.priceAmount.toFixed(),
          regularPrice: cached.regularPriceAmount?.toFixed() ?? null,
          onSale: cached.onSale,
          stockStatus: STOCK_FROM_DB[cached.stockStatus],
        },
        adapter.dataSource,
        cached.fetchedAt,
        cached.expiresAt,
      );
    }
    const reason = cached.unavailableReason === 'currency_unsupported' ? 'currency_unsupported' : 'no_current_data';
    return unavailable(ref, reason, cached.fetchedAt, cached.expiresAt);
  }

  const result = await lookup(ref, adapter);
  if (result.kind === 'error') {
    // Bộ đệm cũ (nếu có) đã hết hạn hoặc khác nguồn: bỏ đi để không ai đọc nhầm.
    if (cached) await db.offerCache.deleteMany({ where: { productId, expiresAt: { lte: now } } });
    return unavailable(ref, result.reason, now);
  }

  const expiresAt = new Date(now.getTime() + env.offerTtlSeconds * 1000);
  const row =
    result.kind === 'offer'
      ? {
          dataSource,
          hasOffer: true,
          unavailableReason: null,
          priceAmount: result.data.price,
          regularPriceAmount: result.data.regularPrice,
          currency: result.data.currency,
          onSale: result.data.onSale,
          stockStatus: STOCK_TO_DB[result.data.stockStatus],
          fetchedAt: now,
          expiresAt,
        }
      : {
          dataSource,
          hasOffer: false,
          unavailableReason: result.reason,
          priceAmount: null,
          regularPriceAmount: null,
          currency: null,
          onSale: false,
          stockStatus: 'UNKNOWN' as const,
          fetchedAt: now,
          expiresAt,
        };
  await db.offerCache.upsert({ where: { productId }, create: { productId, ...row }, update: row });

  return result.kind === 'offer' ? available(ref, result.data, adapter.dataSource, now, expiresAt) : unavailable(ref, result.reason, now, expiresAt);
}
