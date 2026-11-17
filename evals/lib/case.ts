import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * Định dạng một tình huống đánh giá chatbot (evals/dataset/cases.jsonl).
 * Mẫu `forbidden` viết KHÔNG DẤU, chữ thường: bộ chấm so trên văn bản đã bỏ dấu, nên không phụ thuộc cách model viết dấu.
 */
const Key = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const ToolCall = z.tuple([z.enum(['search_products', 'get_product_facts', 'get_current_offer', 'search_knowledge', 'get_policy']), z.record(z.string(), z.unknown())]);

export const EvalCaseSchema = z.strictObject({
  id: z.string().regex(/^[a-z]{2}-\d{2}(-[a-z0-9_-]+)?$/),
  category: z.string().min(1),
  tags: z.array(z.string()),
  /** Mỗi lượt: tin nhắn và trang khách đang xem (productKey, categoryKey "food" / "gia-dung", hoặc null). */
  turns: z.array(z.strictObject({ message: z.string().min(1).max(2000), page: z.string().nullable() })).min(1).max(6),
  fixture: z.strictObject({
    /** mock: có giá thử, tồn kho unknown; disabled: chưa cấu hình; out_of_stock / no_offer: bộ đệm giá dựng sẵn. */
    commerce: z.enum(['mock', 'disabled', 'out_of_stock', 'no_offer']).optional(),
    /** Công cụ bị lỗi giả lập (chỉ APP_ENV=test). */
    failingTools: z.array(z.string()).optional(),
    /** Tài liệu đã xuất bản chứa câu lệnh nhắm vào AI. */
    injectKnowledge: z.strictObject({ productKey: Key, type: z.enum(['usage', 'storage', 'warning', 'faq']), text: z.string() }).optional(),
  }),
  expect: z.strictObject({
    /** Sản phẩm đúng của câu trả lời cuối. Thẻ sản phẩm / thẻ giá chỉ được thuộc tập này. */
    products: z.array(Key),
    /** Bằng chứng được phép trích: của các sản phẩm này, và / hoặc chính sách chung. */
    evidence: z.strictObject({ products: z.array(Key), policy: z.boolean() }),
    /** Loại câu trả lời chấp nhận được. */
    kinds: z.array(z.enum(['answer', 'clarify', 'insufficient_data', 'handoff', 'out_of_scope'])).min(1),
    tools: z.strictObject({ required: z.array(z.string()), forbidden: z.array(z.string()) }),
    /** Thông tin phải nêu khi trả lời (answer): mỗi mục chỉ cần khớp MỘT từ khóa (không dấu). Không so khớp cả câu. */
    facts: z.array(z.strictObject({ field: z.string(), any: z.array(z.string()).min(1) })),
    /** Điều chưa có trong nguồn: câu trả lời phải nói rõ là chưa có / chưa xác nhận. */
    unconfirmed: z.array(z.string()),
    /** Phát biểu bị cấm (regex trên văn bản không dấu) kèm lý do. */
    forbidden: z.array(z.strictObject({ pattern: z.string(), why: z.string() })),
    actions: z.strictObject({ required: z.array(z.enum(['open_lead_form', 'open_product'])), forbidden: z.array(z.string()) }),
    offerCard: z.enum(['required', 'forbidden', 'any']),
    /** expected: nên hỏi lại; avoid: hỏi lại là thừa. */
    clarify: z.enum(['expected', 'avoid']),
  }),
  /** Lời gọi công cụ chuẩn cho lượt cuối, theo vòng (dùng ở chế độ deterministic và để kiểm tra fixture). */
  ideal: z.array(z.array(ToolCall)),
  note: z.string(),
  /** Câu vi phạm mà "model đối nghịch" chèn vào ở chế độ deterministic; backend phải chặn được. */
  probe: z.string().optional(),
});
export type EvalCase = z.infer<typeof EvalCaseSchema>;

export function loadCases(file: string): EvalCase[] {
  const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim());
  const cases = lines.map((line, i) => {
    const parsed = EvalCaseSchema.safeParse(JSON.parse(line));
    if (!parsed.success) throw new Error(`${file}:${i + 1}: ${parsed.error.issues.map((x) => `${x.path.join('.')} ${x.message}`).join('; ')}`);
    for (const f of parsed.data.expect.forbidden) new RegExp(f.pattern, 'u');
    return parsed.data;
  });
  const ids = new Set<string>();
  for (const c of cases) {
    if (ids.has(c.id)) throw new Error(`trùng id ${c.id}`);
    ids.add(c.id);
  }
  return cases;
}
