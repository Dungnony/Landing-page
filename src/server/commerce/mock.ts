import 'server-only';
import type { CommerceAdapter } from './types';

/**
 * Dữ liệu GIẢ cho local/test. Không phản ánh giá thật của HWIN.
 * Kết quả luôn mang dataSource = "mock" để giao diện gắn nhãn.
 * Tồn kho là unknown: có giá không có nghĩa là còn hàng.
 * Việc chặn mock ngoài local/test nằm ở getFeatures() (src/server/config/features.ts).
 */
export const mockCommerceAdapter: CommerceAdapter = {
  dataSource: 'mock',
  requiresVerifiedProductId: false,
  async getOffer() {
    return { currency: 'VND', price: '100000', regularPrice: null, onSale: false, stockStatus: 'unknown' };
  },
};
