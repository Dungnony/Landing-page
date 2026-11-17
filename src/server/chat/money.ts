/**
 * Tìm số tiền trong văn bản tiếng Việt: "639.000đ", "639,000 VND", "48k", "1,5 triệu", "giá 48000".
 * Dùng để đối chiếu giá model viết với giá từ commerce adapter, và kiểm tra ngân sách khách nói.
 */
export type MoneyMention = { raw: string; amount: number; index: number };

const UNIT = String.raw`(triệu|trieu|tr|nghìn|nghin|ngàn|ngan|k|đồng|dong|đ|₫|vnđ|vnd)`;
const NUMBER = String.raw`(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)`;
const WITH_UNIT = new RegExp(`${NUMBER}\\s*${UNIT}(?![\\p{L}\\p{N}])`, 'giu');
/** Số không có đơn vị nhưng đứng sau chữ "giá" / "tầm" / "dưới" / "khoảng". */
const AFTER_PRICE_WORD = new RegExp(`(?:giá|gia|tầm|tam|dưới|duoi|khoảng|khoang|trên|tren)[^\\d\\n]{0,12}${NUMBER}(?![\\d.,]*\\s*(?:cm|mm|g|gr|kg|ml|l|%|lít))`, 'giu');

const MULTIPLIER: Record<string, number> = {
  triệu: 1_000_000, trieu: 1_000_000, tr: 1_000_000,
  nghìn: 1000, nghin: 1000, ngàn: 1000, ngan: 1000, k: 1000,
};

function toNumber(text: string): number {
  // "639.000" / "639,000": nhóm hàng nghìn. "1,5" / "1.5": phần thập phân.
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(text)) return Number(text.replace(/[.,]/g, ''));
  return Number(text.replace(',', '.'));
}

export function findMoney(text: string): MoneyMention[] {
  const found = new Map<number, MoneyMention>();
  for (const m of text.matchAll(WITH_UNIT)) {
    const unit = m[2]!.toLowerCase();
    const amount = Math.round(toNumber(m[1]!) * (MULTIPLIER[unit] ?? 1));
    found.set(m.index, { raw: m[0], amount, index: m.index });
  }
  for (const m of text.matchAll(AFTER_PRICE_WORD)) {
    const numberIndex = m.index + m[0].lastIndexOf(m[1]!);
    if ([...found.keys()].some((i) => Math.abs(i - numberIndex) < 2)) continue;
    const amount = toNumber(m[1]!);
    // Số nhỏ không có đơn vị sau "giá" (ví dụ "giá 2 loại") không phải tiền.
    if (amount >= 1000) found.set(numberIndex, { raw: m[1]!, amount, index: numberIndex });
  }
  return [...found.values()].sort((a, b) => a.index - b.index);
}
