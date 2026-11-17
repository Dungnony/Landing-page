import 'server-only';
import { z } from 'zod';
import { CHAT_RESPONSE_KINDS } from '@/lib/contracts';
import { forModel } from '../ai/tools';

/**
 * Output có cấu trúc mà model phải trả (Structured Outputs, strict).
 * Model KHÔNG trả URL, giá, tồn kho hay thẻ sản phẩm: nó chỉ nêu productKey và evidenceId;
 * server tự dựng thẻ, nguồn và link, rồi đối chiếu phần văn bản (src/server/chat/grounding.ts).
 * Mọi trường bắt buộc; trường tùy chọn là nullable (yêu cầu của strict mode).
 */
const Key = z.string().max(120);
const Quoted = z.strictObject({
  value: z.string().max(120).describe('Điều khách nói, tóm gọn.'),
  quote: z.string().max(200).describe('Trích NGUYÊN VĂN câu khách vừa viết chứa điều đó.'),
});

export const ModelOutputSchema = z.strictObject({
  kind: z.enum(CHAT_RESPONSE_KINDS),
  answer: z.string().max(2000).describe('Câu trả lời tiếng Việt cho khách. Không chứa URL. Chỉ nêu giá/tồn kho đúng như kết quả get_current_offer.'),
  focusProductKey: Key.nullable().describe('Sản phẩm đang được nói đến trong lượt này, hoặc null.'),
  mentionedProductKeys: z.array(Key).max(5),
  citedEvidenceIds: z.array(z.string().max(200)).max(20).describe('evidenceId của mọi bằng chứng dùng trong câu trả lời.'),
  productCardKeys: z.array(Key).max(4).describe('Sản phẩm nên hiện thẻ.'),
  offerProductKeys: z.array(Key).max(4).describe('Sản phẩm nên hiện thẻ giá (chỉ khi đã gọi get_current_offer).'),
  suggestedActions: z
    .array(z.strictObject({ type: z.enum(['open_lead_form', 'open_product']), productKey: Key.nullable() }))
    .max(3),
  memory: z.strictObject({
    needs: z.array(Quoted).max(3).describe('Nhu cầu khách NÓI RÕ trong tin nhắn này.'),
    preferences: z.array(Quoted).max(3).describe('Sở thích khách NÓI RÕ trong tin nhắn này.'),
    budget: z
      .strictObject({ maxAmountVnd: z.string().max(15).describe('Số tiền VND, chỉ chữ số.'), quote: z.string().max(200) })
      .nullable()
      .describe('Ngân sách khách NÓI RÕ trong tin nhắn này, hoặc null.'),
  }),
});
export type ModelOutput = z.infer<typeof ModelOutputSchema>;

export const MODEL_OUTPUT_FORMAT = {
  name: 'chat_answer',
  schema: forModel(z.toJSONSchema(ModelOutputSchema, { io: 'input' })) as Record<string, unknown>,
};

export type ParsedOutput = { ok: true; output: ModelOutput } | { ok: false; problems: string };

export function parseModelOutput(text: string | null): ParsedOutput {
  if (!text) return { ok: false, problems: 'Không có nội dung.' };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problems: 'Không phải JSON hợp lệ.' };
  }
  const result = ModelOutputSchema.safeParse(json);
  if (result.success) return { ok: true, output: result.data };
  return { ok: false, problems: result.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || '(gốc)'}: ${i.message}`).join('; ') };
}
