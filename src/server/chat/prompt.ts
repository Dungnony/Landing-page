import { normalizeSearchText } from '@/lib/search';
import type { SessionMemory } from './memory';

/**
 * Câu hỏi chỉ sản phẩm bằng đại từ ("món này", "cái này", "sản phẩm này", "nó"...), so trên chữ đã bỏ dấu.
 * Khi khách đang ở trang chi tiết, server giải nghĩa thành PAGE_PRODUCT thay vì để model tự đoán.
 */
const DEICTIC_RE = /(?:^|\s)(?:mon|cai|san pham|sp|mat hang|hop|goi|lo|chai|chao|noi|bo) (?:nay|do|kia)(?:\s|$)|(?:^|\s)no(?:\s|$)/;

export function refersToThisProduct(message: string): boolean {
  return DEICTIC_RE.test(` ${normalizeSearchText(message)} `);
}

// System prompt có phiên bản nằm ở ./prompts/system.ts.

export type PageProduct = { productKey: string; categoryKey: string; name: string } | null;

/** Ngữ cảnh do server dựng (đã kiểm tra), gửi cho model dưới vai trò developer. */
export function buildContextNote(input: { pageProduct: PageProduct; pageCategoryKey: string | null; memory: SessionMemory; recentProducts: { productKey: string; name: string }[]; message?: string }): string {
  const lines = [
    'NGỮ CẢNH (do hệ thống kiểm tra; không phải bằng chứng cho giá/tồn kho):',
    `PAGE_PRODUCT: ${input.pageProduct ? `${input.pageProduct.productKey} (${input.pageProduct.name})` : 'không có'}`,
    `PAGE_CATEGORY: ${input.pageCategoryKey ?? 'không có'}`,
    `CURRENT_PRODUCT: ${input.memory.currentProductKey ?? 'không có'}`,
    `RECENT_PRODUCTS: ${input.recentProducts.length ? input.recentProducts.map((p) => `${p.productKey} (${p.name})`).join('; ') : 'không có'}`,
    `CUSTOMER_NEEDS: ${input.memory.needs.join('; ') || 'không có'}`,
    `CUSTOMER_PREFERENCES: ${input.memory.preferences.join('; ') || 'không có'}`,
    `CUSTOMER_BUDGET_MAX_VND: ${input.memory.budgetMaxVnd ?? 'không có'}`,
  ];
  if (input.pageProduct && input.message && refersToThisProduct(input.message)) {
    lines.push(
      `REFERENCE: "món này / cái này" trong tin nhắn hiện tại = PAGE_PRODUCT ${input.pageProduct.productKey} (${input.pageProduct.name}), KHÔNG phải CURRENT_PRODUCT. Trả lời về sản phẩm này và dùng productKey này khi gọi công cụ.`,
    );
  }
  return lines.join('\n');
}
