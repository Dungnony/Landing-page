import type { ProductOffer } from '../contracts';
import { formatDateTime, formatMoney } from '../format';

/**
 * Chuyển ProductOffer (từ API, do commerce adapter dựng) thành nội dung hiển thị.
 * Không tự suy ra giá hay tồn kho: unknown hiển thị là "chưa xác nhận", unavailable không có giá.
 */
export const BUY_CTA_LABEL = 'Xem giá và mua tại HWIN';

export type OfferView = {
  state: 'available' | 'unavailable';
  priceText: string | null;
  regularPriceText: string | null;
  stockText: string;
  note: string;
  isTestData: boolean;
  updatedText: string | null;
  ctaHref: string;
};

const STOCK_TEXT = {
  in_stock: 'Còn hàng (theo HWIN)',
  out_of_stock: 'Tạm hết hàng',
  unknown: 'Chưa xác nhận tồn kho',
} as const;

const UNAVAILABLE_NOTE: Record<string, string> = {
  not_configured: 'Chưa có giá hiện hành trên trang này.',
  not_linked: 'Chưa có giá hiện hành trên trang này.',
  no_current_data: 'HWIN chưa có giá hiện hành cho sản phẩm này.',
  currency_unsupported: 'Chưa hiển thị được giá trên trang này.',
  product_mismatch: 'Chưa hiển thị được giá trên trang này.',
  timeout: 'Tạm thời chưa lấy được giá.',
  upstream_error: 'Tạm thời chưa lấy được giá.',
};

export function offerView(offer: ProductOffer | null, fallbackUrl: string, now: Date = new Date()): OfferView {
  if (!offer || offer.status === 'unavailable' || new Date(offer.expiresAt) <= now) {
    const reason = offer?.status === 'unavailable' ? offer.reason : null;
    return {
      state: 'unavailable',
      priceText: null,
      regularPriceText: null,
      stockText: STOCK_TEXT.unknown,
      note: `${(reason && UNAVAILABLE_NOTE[reason]) ?? 'Chưa có giá hiện hành trên trang này.'} Xem giá và tình trạng mới nhất tại HWIN.`,
      isTestData: false,
      updatedText: null,
      ctaHref: offer?.externalProductUrl ?? fallbackUrl,
    };
  }
  return {
    state: 'available',
    priceText: formatMoney({ amount: offer.price, currency: offer.currency }),
    regularPriceText: offer.regularPrice ? formatMoney({ amount: offer.regularPrice, currency: offer.currency }) : null,
    stockText: STOCK_TEXT[offer.stockStatus],
    note: 'Giá có thể thay đổi; giá cuối cùng theo trang HWIN khi đặt hàng.',
    isTestData: offer.dataSource === 'mock',
    updatedText: `Cập nhật lúc ${formatDateTime(offer.fetchedAt)}`,
    ctaHref: offer.externalProductUrl,
  };
}
