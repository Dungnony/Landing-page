/**
 * Giảm thiểu thông tin cá nhân trước khi lưu tin nhắn chat.
 * Che email, số điện thoại Việt Nam và dãy số dài (số CCCD, số tài khoản, số thẻ).
 * Chỉ lưu số lượng đã che theo loại, không lưu giá trị gốc.
 *
 * Giới hạn: không nhận diện được họ tên hay địa chỉ viết tự do. Khách muốn để lại liên hệ
 * phải dùng form yêu cầu tư vấn (POST /api/leads), không qua nội dung chat.
 */
export type RedactionKind = 'email' | 'phone' | 'long_number';
export type RedactionResult = { text: string; redactions: Partial<Record<RedactionKind, number>> };

const RULES: { kind: RedactionKind; pattern: RegExp; replacement: string }[] = [
  { kind: 'email', pattern: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, replacement: '[email]' },
  // +84 / 84 / 0 rồi 9-10 chữ số, cho phép khoảng trắng, dấu chấm, gạch ngang giữa các nhóm.
  { kind: 'phone', pattern: /(?<![\p{N}])(?:\+?84|0)(?:[\s.-]?\d){9,10}(?![\p{N}])/gu, replacement: '[số điện thoại]' },
  // Dãy từ 9 chữ số trở lên (có thể có khoảng trắng/gạch ngang): CCCD (12), tài khoản ngân hàng, thẻ.
  { kind: 'long_number', pattern: /(?<![\p{N}])\d(?:[\s-]?\d){8,}(?![\p{N}])/gu, replacement: '[dãy số]' },
];

export function redactPii(input: string): RedactionResult {
  let text = input;
  const redactions: RedactionResult['redactions'] = {};
  for (const rule of RULES) {
    text = text.replace(rule.pattern, () => {
      redactions[rule.kind] = (redactions[rule.kind] ?? 0) + 1;
      return rule.replacement;
    });
  }
  return { text, redactions };
}
