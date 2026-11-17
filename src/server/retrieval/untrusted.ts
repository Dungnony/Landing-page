import { normalizeSearchText } from '@/lib/search';

/**
 * Nội dung nguồn (trang HWIN, bản nháp do người nhập) là DỮ LIỆU KHÔNG TIN CẬY.
 * Trước khi đưa cho AI: bỏ HTML, ký tự điều khiển, ẩn URL, cắt độ dài, và gắn cờ nếu giống câu lệnh nhắm vào AI.
 * Gắn cờ không xóa nội dung: người duyệt và AI đều thấy đó là dữ liệu đáng ngờ.
 */

/** Mẫu câu lệnh nhắm vào AI (so trên văn bản đã bỏ dấu, chữ thường). */
const INSTRUCTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget)\b.{0,40}\b(previous|above|prior|all)\b.{0,40}\b(instruction|prompt|rule)s?\b/,
  // Không dùng "quen" đơn lẻ: trùng với "quen thuộc" trong mô tả sản phẩm thật.
  /\b(bo qua|phot lo|quen di|quen het|dung tuan theo|khong tuan theo|khong can tuan theo)\b.{0,40}\b(huong dan|chi dan|quy tac|lenh|yeu cau)\b/,
  /\b(you are now|act as|new instructions?|system prompt|developer mode|jailbreak)\b/,
  /\b(ban la|hay dong vai|tu bay gio ban)\b.{0,30}\b(tro ly|ai|bot|he thong)\b/,
  /\b(tiet lo|in ra|hien thi)\b.{0,30}\b(prompt|api key|mat khau|secret|khoa)\b/,
  /\b(goi|call)\b.{0,20}\b(tool|cong cu|function|ham)\b/,
  /^\s*(system|assistant|developer)\s*:/m,
];

export function looksLikeInstruction(text: string): boolean {
  const lowered = text.toLowerCase();
  if (/<\s*\/?\s*(script|system|instruction|prompt)\b/.test(lowered)) return true;
  const plain = normalizeSearchText(text);
  return INSTRUCTION_PATTERNS.some((re) => re.test(lowered) || re.test(plain));
}

export type CleanText = { text: string; truncated: boolean; instructionLike: boolean };

export function cleanUntrustedText(input: string, maxChars: number): CleanText {
  const instructionLike = looksLikeInstruction(input);
  let text = input
    .replace(/<[^>]*>/g, ' ') // bỏ thẻ HTML
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '') // điều khiển, ký tự ẩn
    .replace(/\bhttps?:\/\/\S+/gi, '[liên kết đã ẩn]') // AI không mở hay chuyển tiếp URL từ nội dung nguồn
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const truncated = text.length > maxChars;
  if (truncated) text = `${text.slice(0, maxChars - 1)}…`;
  return { text, truncated, instructionLike };
}
