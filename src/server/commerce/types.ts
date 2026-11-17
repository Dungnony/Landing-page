import type { StockStatus } from '@/lib/contracts';

export type CommerceProductRef = {
  productKey: string;
  /** Trang sản phẩm đã duyệt trên HWIN (bản ghi Product). */
  externalProductUrl: string;
  /** ID sản phẩm WooCommerce đã được nhân viên xác minh. null = chưa liên kết; adapter KHÔNG tự đoán. */
  wooCommerceProductId: number | null;
};

export type OfferData = {
  /** Mã tiền tệ do hệ thống bán hàng báo, chưa lọc. Service quyết định có hỗ trợ hay không. */
  currency: string;
  /** Chuỗi thập phân, không qua float. */
  price: string;
  regularPrice: string | null;
  onSale: boolean;
  /** in_stock chỉ khi hệ thống bán hàng xác nhận. */
  stockStatus: StockStatus;
};

/** Hệ thống bán hàng không phản hồi kịp. */
export class CommerceTimeoutError extends Error {
  constructor() {
    super('Hệ thống bán hàng không phản hồi kịp');
    this.name = 'CommerceTimeoutError';
  }
}

/** Sản phẩm hệ thống bán hàng trả về không khớp sản phẩm đã duyệt (sai ID hoặc sai trang). */
export class CommerceProductMismatchError extends Error {
  constructor(detail: string) {
    super(`Sản phẩm không khớp: ${detail}`);
    this.name = 'CommerceProductMismatchError';
  }
}

/**
 * Nguồn giá, tồn kho, ưu đãi hiện hành. CHỈ ĐỌC: không tạo đơn hàng, không sửa sản phẩm.
 * - Trả null: hệ thống bán hàng không có sản phẩm, sản phẩm không bán, hoặc chưa đặt giá.
 * - Ném lỗi: lỗi mạng, timeout, dữ liệu sai định dạng, sản phẩm không khớp. Bên gọi KHÔNG được thay bằng dữ liệu giả
 *   hay giá khảo sát.
 */
export interface CommerceAdapter {
  readonly dataSource: 'woocommerce' | 'mock';
  /** true: chỉ hỏi được khi sản phẩm đã có ID đã xác minh. */
  readonly requiresVerifiedProductId: boolean;
  getOffer(ref: CommerceProductRef): Promise<OfferData | null>;
}
