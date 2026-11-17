import { createHash } from 'node:crypto';
import type { ChatResponse } from '@/lib/contracts';
import { getToolDefinitions } from '@/server/ai/tools';
import type { ConversationExample } from '@/server/chat/prompts/examples';
import { buildCorePrompt } from '@/server/chat/prompts/system';
import type { ModelOutput } from '@/server/chat/output';

/**
 * Định dạng dữ liệu huấn luyện SFT theo dạng chat (JSONL, mỗi dòng một hội thoại):
 * { messages: [...], tools: [...], parallel_tool_calls }
 * - system: chỉ dẫn cốt lõi (không kèm hội thoại mẫu) + ngữ cảnh do server dựng (vai trò system thứ hai);
 * - assistant gọi công cụ bằng tool_calls (arguments là chuỗi JSON); tool trả kết quả theo tool_call_id;
 * - câu trả lời cuối là JSON theo schema output của ứng dụng (ModelOutputSchema), giống ở runtime.
 * Nguồn gốc / người duyệt của từng dòng nằm ở manifest riêng (không đưa thêm khóa lạ vào dòng huấn luyện).
 */

export type ChatToolCall = { id: string; type: 'function'; function: { name: string; arguments: string } };
export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ChatToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };
export type ChatTool = { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } };
export type TrainingLine = { messages: ChatMessage[]; tools: ChatTool[]; parallel_tool_calls: boolean };

/** Nguồn gốc một dòng (manifest). */
export type LineProvenance = {
  id: string;
  /** Nhóm tình huống: dùng để chia train/validation/test theo nhóm, không theo dòng. */
  group: string;
  source: 'seed-example' | 'reviewed-transcript';
  /** Người duyệt và thời điểm: bắt buộc với dữ liệu dùng để huấn luyện thật. */
  reviewedBy: string | null;
  reviewedAt: string | null;
  note?: string;
};
export type DatasetManifest = {
  datasetVersion: string;
  createdAt: string;
  promptVersion: string;
  toolsHash: string;
  lines: LineProvenance[];
};

export function chatTools(): ChatTool[] {
  return getToolDefinitions().map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
}

/** Băm định nghĩa công cụ: dataset chỉ hợp lệ với đúng phiên bản schema công cụ đã dùng khi tạo. */
export function toolsHash(tools: ChatTool[] = chatTools()): string {
  return createHash('sha256').update(JSON.stringify(tools)).digest('hex').slice(0, 16);
}

export function datasetHash(lines: TrainingLine[]): string {
  return createHash('sha256').update(lines.map((l) => JSON.stringify(l)).join('\n')).digest('hex').slice(0, 16);
}

/** Hội thoại mẫu (few-shot, sản phẩm hư cấu "Ví Dụ") -> một dòng huấn luyện. */
export function exampleToLine(example: ConversationExample): TrainingLine {
  const messages: ChatMessage[] = [{ role: 'system', content: buildCorePrompt().text }];
  let n = 0;
  for (const turn of example.turns) {
    if (turn.context) messages.push({ role: 'system', content: `NGỮ CẢNH (do hệ thống kiểm tra):\n${turn.context}` });
    messages.push({ role: 'user', content: turn.customer });
    if (turn.tools.length) {
      const calls = turn.tools.map((t) => ({ id: `call_${example.id}_${++n}`, type: 'function' as const, function: { name: t.name, arguments: JSON.stringify(t.args) } }));
      messages.push({ role: 'assistant', content: null, tool_calls: calls });
      turn.tools.forEach((t, i) => messages.push({ role: 'tool', tool_call_id: calls[i]!.id, content: t.result }));
    }
    messages.push({ role: 'assistant', content: JSON.stringify(turn.output) });
  }
  return { messages, tools: chatTools(), parallel_tool_calls: false };
}

/** Một lượt đã được người duyệt chấp nhận (từ evals/out/live-<thời điểm>/results.json), có thể kèm câu trả lời đã biên tập. */
export type ReviewedTurn = {
  message: string;
  pageContext: { categoryKey: string | null; productKey: string | null };
  toolCalls: { name: string; args: unknown; output: unknown }[];
  response: ChatResponse;
  editedAnswer?: string;
};

/** Dựng lại output có cấu trúc từ phản hồi đã duyệt. Thẻ giá chỉ giữ dạng khóa sản phẩm (giá không vào dữ liệu). */
export function responseToOutput(r: ChatResponse, editedAnswer?: string): ModelOutput {
  const cards = r.productCards.map((p) => p.productKey);
  return {
    kind: r.kind,
    answer: editedAnswer ?? r.answer,
    focusProductKey: cards[0] ?? r.offerCards[0]?.productKey ?? null,
    mentionedProductKeys: [...new Set([...cards, ...r.offerCards.map((o) => o.productKey)])].slice(0, 5),
    citedEvidenceIds: r.sourceIds.slice(0, 20),
    productCardKeys: cards.slice(0, 4),
    offerProductKeys: r.offerCards.map((o) => o.productKey).slice(0, 4),
    suggestedActions: r.suggestedActions,
    memory: { needs: [], preferences: [], budget: null },
  };
}

/**
 * Kết quả công cụ đưa vào dữ liệu huấn luyện: bỏ giá (giá thay đổi, không được học như sự thật cố định).
 * get_current_offer đã duyệt được thay bằng thông báo "giá lấy lúc chạy".
 */
export function sanitizeToolOutput(name: string, output: unknown): string {
  if (name === 'get_current_offer') return JSON.stringify({ ok: true, tool: name, data: { note: 'Giá và tồn kho lấy từ hệ thống bán hàng lúc chạy; không cố định trong dữ liệu huấn luyện.' } });
  return JSON.stringify(output);
}

export function reviewedToLine(id: string, turns: ReviewedTurn[]): TrainingLine {
  const messages: ChatMessage[] = [{ role: 'system', content: buildCorePrompt().text }];
  let n = 0;
  for (const t of turns) {
    messages.push({ role: 'system', content: `NGỮ CẢNH (do hệ thống kiểm tra):\nPAGE_PRODUCT: ${t.pageContext.productKey ?? 'không có'}\nPAGE_CATEGORY: ${t.pageContext.categoryKey ?? 'không có'}` });
    messages.push({ role: 'user', content: t.message });
    if (t.toolCalls.length) {
      const calls = t.toolCalls.map((c) => ({ id: `call_${id}_${++n}`, type: 'function' as const, function: { name: c.name, arguments: JSON.stringify(c.args) } }));
      messages.push({ role: 'assistant', content: null, tool_calls: calls });
      t.toolCalls.forEach((c, i) => messages.push({ role: 'tool', tool_call_id: calls[i]!.id, content: sanitizeToolOutput(c.name, c.output) }));
    }
    messages.push({ role: 'assistant', content: JSON.stringify(responseToOutput(t.response, t.editedAnswer)) });
  }
  return { messages, tools: chatTools(), parallel_tool_calls: false };
}
