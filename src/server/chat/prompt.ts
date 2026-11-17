import type { SessionMemory } from './memory';

// System prompt có phiên bản nằm ở ./prompts/system.ts.

export type PageProduct = { productKey: string; categoryKey: string; name: string } | null;

/** Ngữ cảnh do server dựng (đã kiểm tra), gửi cho model dưới vai trò developer. */
export function buildContextNote(input: { pageProduct: PageProduct; pageCategoryKey: string | null; memory: SessionMemory; recentProducts: { productKey: string; name: string }[] }): string {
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
  return lines.join('\n');
}
