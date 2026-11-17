'use client';

import type { PageContext } from '@/lib/contracts';

/**
 * Trang khách đang xem, để gửi kèm mỗi tin nhắn chat. Kho nhỏ ngoài React:
 * trang đặt giá trị khi hiển thị và xóa khi rời đi; khung chat chỉ đọc lúc gửi.
 * Server vẫn kiểm tra lại giá trị này với database.
 */
const EMPTY: PageContext = { categoryKey: null, productKey: null };
let current: PageContext = EMPTY;

export const pageContextStore = {
  get: (): PageContext => current,
  set(next: PageContext) {
    current = { categoryKey: next.categoryKey, productKey: next.productKey };
  },
  /** Chỉ xóa nếu giá trị hiện tại vẫn là của trang đang rời đi (tránh xóa nhầm khi trang mới đã đặt). */
  clear(previous: PageContext) {
    if (current.categoryKey === previous.categoryKey && current.productKey === previous.productKey) current = EMPTY;
  },
};
