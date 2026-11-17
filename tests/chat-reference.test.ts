/**
 * "Món này" trên trang chi tiết: server giải nghĩa thành PAGE_PRODUCT (lỗi thật khi thử live 2026-11-17:
 * hỏi muối xuyên tiêu rồi sang trang Bò xuyên tiêu hỏi "món này giá bao nhiêu?" -> model trả thẻ giá của muối).
 */
import { describe, expect, it } from 'vitest';
import { EMPTY_MEMORY } from '@/server/chat/memory';
import { buildContextNote, refersToThisProduct } from '@/server/chat/prompt';

const page = { productKey: 'bo-xuyen-tieu', categoryKey: 'food', name: 'Bò Xuyên Tiêu' };
const memory = { ...EMPTY_MEMORY, currentProductKey: 'muoi-xuyen-tieu' };

describe('giải nghĩa "món này"', () => {
  it.each(['món này giá bao nhiêu?', 'Cái này còn hàng ko', 'sp này dùng sao', 'MÓN NÀY ăn kèm gì', 'nó bảo quản thế nào', 'chảo này dùng bếp từ được không'])('nhận ra: %s', (m) => {
    expect(refersToThisProduct(m)).toBe(true);
  });

  it.each(['muối xuyên tiêu giá bao nhiêu', 'nồi luộc gà có mấy lít', 'xin chào', 'nói rõ hơn được không', 'nội ơi là gì'])('không nhận nhầm: %s', (m) => {
    expect(refersToThisProduct(m)).toBe(false);
  });

  it('có trang chi tiết + "món này": ghi REFERENCE = PAGE_PRODUCT dù CURRENT_PRODUCT là sản phẩm khác', () => {
    const note = buildContextNote({ pageProduct: page, pageCategoryKey: 'food', memory, recentProducts: [], message: 'món này giá bao nhiêu?' });
    expect(note).toContain('CURRENT_PRODUCT: muoi-xuyen-tieu');
    expect(note).toContain('REFERENCE: "món này / cái này" trong tin nhắn hiện tại = PAGE_PRODUCT bo-xuyen-tieu');
  });

  it('không có trang chi tiết, hoặc khách nêu tên sản phẩm: không thêm REFERENCE', () => {
    expect(buildContextNote({ pageProduct: null, pageCategoryKey: null, memory, recentProducts: [], message: 'món này giá bao nhiêu?' })).not.toContain('REFERENCE:');
    expect(buildContextNote({ pageProduct: page, pageCategoryKey: 'food', memory, recentProducts: [], message: 'muối xuyên tiêu giá bao nhiêu' })).not.toContain('REFERENCE:');
  });
});
