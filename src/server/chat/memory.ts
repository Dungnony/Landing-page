import { z } from 'zod';
import { DecimalStringSchema, KeySchema } from '@/lib/contracts';
import { normalizeSearchText } from '@/lib/search';
import { findMoney } from './money';
import type { ModelOutput } from './output';

/**
 * Ngữ cảnh của phiên chat (cột ChatSession.memory).
 * - Chỉ lưu điều khách NÓI RÕ: mỗi mục phải kèm trích dẫn có trong chính tin nhắn của khách.
 * - Không lưu dữ liệu nhạy cảm (sức khỏe, tôn giáo, chính trị...) và thông tin liên hệ.
 * - KHÔNG phải bằng chứng: giá và tồn kho luôn lấy lại từ commerce adapter.
 */
export const MAX_RECENT_PRODUCTS = 5;
const MAX_ITEMS = 5;

export const SessionMemorySchema = z.object({
  currentProductKey: KeySchema.nullable().default(null),
  recentProductKeys: z.array(KeySchema).max(MAX_RECENT_PRODUCTS).default([]),
  needs: z.array(z.string().max(120)).max(MAX_ITEMS).default([]),
  preferences: z.array(z.string().max(120)).max(MAX_ITEMS).default([]),
  budgetMaxVnd: DecimalStringSchema.nullable().default(null),
});
export type SessionMemory = z.infer<typeof SessionMemorySchema>;

export const EMPTY_MEMORY: SessionMemory = { currentProductKey: null, recentProductKeys: [], needs: [], preferences: [], budgetMaxVnd: null };

/** Đọc memory đã lưu; dữ liệu hỏng thì bắt đầu lại từ rỗng. */
export function parseMemory(value: unknown): SessionMemory {
  const parsed = SessionMemorySchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : { ...EMPTY_MEMORY };
}

/** Chủ đề nhạy cảm (đã bỏ dấu): không ghi nhớ, kể cả khi khách nói rõ. Khách vẫn được trả lời trong lượt đó. */
// Chỉ cụm rõ nghĩa, so khớp nguyên từ: tránh trùng từ thường như "khối lượng", "con dao", "quả bầu".
const SENSITIVE = [
  'benh', 'di ung', 'mang thai', 'co thai', 'tieu duong', 'huyet ap', 'ung thu', 'tim mach', 'gout', 'uong thuoc',
  'ton giao', 'chinh tri', 'dan toc', 'gioi tinh', 'so dien thoai', 'dia chi', 'cccd', 'tai khoan', 'thu nhap', 'luong thang',
];

function isSensitive(text: string): boolean {
  const n = ` ${normalizeSearchText(text)} `;
  return /\[(email|số điện thoại|dãy số)\]/.test(text) || SENSITIVE.some((w) => n.includes(` ${w} `));
}

/** Trích dẫn phải nằm trong tin nhắn của khách (so trên văn bản đã bỏ dấu). */
function quotedFrom(quote: string, userMessage: string): boolean {
  const q = normalizeSearchText(quote);
  return q.length >= 2 && normalizeSearchText(userMessage).includes(q);
}

export type MemoryUpdateInput = {
  memory: SessionMemory;
  modelMemory: ModelOutput['memory'];
  /** Tin nhắn của khách trong lượt này (đã che PII). */
  userMessage: string;
  /** Sản phẩm đã được kiểm tra (công khai, có trong ngữ cảnh lượt này). */
  focusProductKey: string | null;
  mentionedProductKeys: string[];
};

export function updateMemory(input: MemoryUpdateInput): { memory: SessionMemory; rejected: number } {
  let rejected = 0;
  const accept = (items: { value: string; quote: string }[]) =>
    items.flatMap((item) => {
      if (!quotedFrom(item.quote, input.userMessage) || isSensitive(item.value) || isSensitive(item.quote)) {
        rejected++;
        return [];
      }
      return [item.value.trim().slice(0, 120)];
    });
  const merge = (current: string[], added: string[]) => [...new Set([...added, ...current])].slice(0, MAX_ITEMS);

  let budgetMaxVnd = input.memory.budgetMaxVnd;
  const budget = input.modelMemory.budget;
  if (budget) {
    // Số tiền phải đọc được từ chính câu khách nói, không suy đoán.
    const fromQuote = quotedFrom(budget.quote, input.userMessage) ? findMoney(budget.quote).map((m) => String(m.amount)) : [];
    if (/^\d{1,15}$/.test(budget.maxAmountVnd) && fromQuote.includes(budget.maxAmountVnd)) budgetMaxVnd = budget.maxAmountVnd;
    else rejected++;
  }

  const recent = [...new Set([...(input.focusProductKey ? [input.focusProductKey] : []), ...input.mentionedProductKeys, ...input.memory.recentProductKeys])].slice(
    0,
    MAX_RECENT_PRODUCTS,
  );
  return {
    memory: {
      currentProductKey: input.focusProductKey ?? input.memory.currentProductKey,
      recentProductKeys: recent,
      needs: merge(input.memory.needs, accept(input.modelMemory.needs)),
      preferences: merge(input.memory.preferences, accept(input.modelMemory.preferences)),
      budgetMaxVnd,
    },
    rejected,
  };
}
