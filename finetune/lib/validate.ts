import { TOOL_INPUT_SCHEMAS, TOOL_NAMES } from '@/server/ai/tools';
import { redactPii } from '@/server/chat/redact';
import { ModelOutputSchema } from '@/server/chat/output';
import { normalize } from '../../evals/lib/grade';
import { toolsHash, type ChatMessage, type DatasetManifest, type TrainingLine } from './format';

/**
 * Kiểm tra dataset TRƯỚC khi dùng. Lỗi (error) chặn; cảnh báo (warning) không chặn.
 *
 * Định dạng: JSONL dạng chat; vai trò hợp lệ; tool_calls đúng tên công cụ hiện tại và đối số đúng schema;
 *   mỗi lời gọi có đúng một kết quả tool; câu trả lời cuối là JSON đúng ModelOutputSchema.
 * Nội dung: không PII (số điện thoại, email, dãy số dài), không secret, không URL tự viết, KHÔNG số tiền trong câu trả lời
 *   (giá không được học như sự thật cố định), nguồn trích dẫn phải có trong kết quả công cụ của chính hội thoại,
 *   thẻ giá chỉ khi đã gọi get_current_offer.
 * Nguồn gốc: mọi dòng có trong manifest; dùng để huấn luyện thật thì phải có người duyệt.
 * Tương thích: định nghĩa công cụ trùng với schema hiện tại (toolsHash).
 */

export type Issue = { line: number; level: 'error' | 'warning'; code: string; message: string };

const ROLES = new Set(['system', 'user', 'assistant', 'tool']);
const SECRET_RE = /sk-(proj-)?[A-Za-z0-9_-]{16,}|sb_secret_|service_role|postgres(ql)?:\/\/|Bearer\s+[A-Za-z0-9._-]{20,}/;
const URL_RE = /\bhttps?:\/\/|www\./i;
const MONEY_RE = /(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(đ|₫|vnd|đồng|k\b|nghìn|ngàn|triệu)/i;
/** Ước lượng token thô (tiếng Việt thường 2–3 ký tự / token); chỉ để cảnh báo, không phải số tính phí. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 2.5);
const MAX_LINE_TOKENS = 60_000;

function textOf(m: ChatMessage): string {
  return 'content' in m && typeof m.content === 'string' ? m.content : '';
}

export function validateLine(line: TrainingLine, index: number, currentToolsHash: string): Issue[] {
  const issues: Issue[] = [];
  const err = (code: string, message: string) => issues.push({ line: index, level: 'error', code, message });
  const warn = (code: string, message: string) => issues.push({ line: index, level: 'warning', code, message });

  if (!line || !Array.isArray(line.messages) || !line.messages.length) return [{ line: index, level: 'error', code: 'format', message: 'thiếu messages' }];
  if (!Array.isArray(line.tools) || toolsHash(line.tools) !== currentToolsHash) err('tools_mismatch', 'định nghĩa công cụ khác schema hiện tại (dataset lỗi thời)');
  if (line.parallel_tool_calls !== false) warn('parallel', 'nên đặt parallel_tool_calls = false (giống tài liệu mẫu)');
  if (line.messages[0]?.role !== 'system') err('system_first', 'tin nhắn đầu phải là system');

  const pending = new Map<string, string>();
  const toolText: string[] = [];
  const toolsCalled = new Set<string>();
  let finals = 0;
  for (const [i, m] of line.messages.entries()) {
    if (!ROLES.has(m.role)) err('role', `vai trò lạ ở tin nhắn ${i}: ${String(m.role)}`);
    const text = textOf(m);
    if (m.role !== 'system') {
      const pii = redactPii(text);
      if (Object.keys(pii.redactions).length) {
        // Kết quả công cụ đến từ nguồn đã duyệt (ví dụ hotline, mã số thuế công khai của HWIN): chỉ cảnh báo để người duyệt xem.
        const msg = `tin nhắn ${i} (${m.role}) có chuỗi giống thông tin cá nhân: ${Object.keys(pii.redactions).join(', ')}`;
        if (m.role === 'tool') warn('pii_in_tool', msg);
        else err('pii', msg);
      }
    }
    if (SECRET_RE.test(text)) err('secret', `tin nhắn ${i} chứa chuỗi giống secret`);

    if (m.role === 'assistant' && m.tool_calls?.length) {
      if (pending.size) err('tool_order', `tin nhắn ${i}: còn lời gọi công cụ chưa có kết quả`);
      for (const c of m.tool_calls) {
        if (pending.has(c.id)) err('tool_id', `trùng tool_call id ${c.id}`);
        pending.set(c.id, c.function.name);
        toolsCalled.add(c.function.name);
        if (!(TOOL_NAMES as string[]).includes(c.function.name)) {
          err('tool_name', `công cụ không tồn tại: ${c.function.name}`);
          continue;
        }
        try {
          const args = JSON.parse(c.function.arguments);
          const parsed = TOOL_INPUT_SCHEMAS[c.function.name as keyof typeof TOOL_INPUT_SCHEMAS].safeParse(args);
          if (!parsed.success) err('tool_args', `${c.function.name}: đối số sai schema (${parsed.error.issues.map((x) => x.path.join('.')).join(', ')})`);
        } catch {
          err('tool_args', `${c.function.name}: arguments không phải JSON`);
        }
      }
    } else if (m.role === 'tool') {
      if (!pending.has(m.tool_call_id)) err('tool_result', `tin nhắn ${i}: kết quả công cụ không khớp lời gọi nào`);
      pending.delete(m.tool_call_id);
      toolText.push(m.content);
    } else if (m.role === 'assistant') {
      if (pending.size) err('tool_order', `tin nhắn ${i}: trả lời khi còn lời gọi công cụ chưa có kết quả`);
      finals++;
      let output;
      try {
        output = ModelOutputSchema.safeParse(JSON.parse(m.content ?? ''));
      } catch {
        err('output_json', `tin nhắn ${i}: câu trả lời không phải JSON`);
        continue;
      }
      if (!output.success) {
        err('output_schema', `tin nhắn ${i}: sai ModelOutputSchema (${output.error.issues.map((x) => x.path.join('.')).join(', ')})`);
        continue;
      }
      const o = output.data;
      if (MONEY_RE.test(o.answer)) err('price', `tin nhắn ${i}: câu trả lời có số tiền (giá không được học như sự thật cố định)`);
      if (URL_RE.test(o.answer)) err('url', `tin nhắn ${i}: câu trả lời có URL`);
      const evidenceText = toolText.join('\n');
      for (const id of o.citedEvidenceIds) if (!evidenceText.includes(id)) err('ungrounded', `tin nhắn ${i}: trích ${id} nhưng không có trong kết quả công cụ`);
      if (o.kind === 'answer' && !o.citedEvidenceIds.length) err('no_evidence', `tin nhắn ${i}: kind "answer" không có bằng chứng`);
      if (o.offerProductKeys.length && !toolsCalled.has('get_current_offer')) err('offer_without_lookup', `tin nhắn ${i}: thẻ giá khi chưa gọi get_current_offer`);
      if (normalize(o.answer).length > 900) warn('long', `tin nhắn ${i}: câu trả lời dài ${o.answer.length} ký tự`);
    }
  }
  if (pending.size) err('tool_order', 'hội thoại kết thúc khi còn lời gọi công cụ chưa có kết quả');
  if (!finals) err('no_answer', 'không có câu trả lời cuối của assistant');
  if (line.messages.at(-1)?.role !== 'assistant' || (line.messages.at(-1) as { tool_calls?: unknown[] }).tool_calls?.length) err('last', 'tin nhắn cuối phải là câu trả lời của assistant');
  const tokens = estimateTokens(JSON.stringify(line));
  if (tokens > MAX_LINE_TOKENS) err('too_long', `ước lượng ${tokens} token / dòng`);
  return issues;
}

export type DatasetReport = { lines: number; errors: number; warnings: number; issues: Issue[]; estimatedTokens: number };

/** forTraining = true: mọi dòng phải có người duyệt, tối thiểu `minLines` dòng. */
export function validateDataset(lines: TrainingLine[], manifest: DatasetManifest, currentToolsHash: string, options: { forTraining?: boolean; minLines?: number } = {}): DatasetReport {
  const issues: Issue[] = lines.flatMap((l, i) => validateLine(l, i + 1, currentToolsHash));
  if (manifest.lines.length !== lines.length) issues.push({ line: 0, level: 'error', code: 'manifest', message: `manifest có ${manifest.lines.length} mục, dataset có ${lines.length} dòng` });
  if (manifest.toolsHash !== currentToolsHash) issues.push({ line: 0, level: 'error', code: 'tools_mismatch', message: 'manifest được tạo với schema công cụ khác hiện tại' });
  const ids = new Set<string>();
  manifest.lines.forEach((p, i) => {
    if (ids.has(p.id)) issues.push({ line: i + 1, level: 'error', code: 'duplicate_id', message: `trùng id ${p.id}` });
    ids.add(p.id);
    if (options.forTraining && (!p.reviewedBy || !p.reviewedAt)) issues.push({ line: i + 1, level: 'error', code: 'unreviewed', message: `${p.id}: chưa có người duyệt` });
    if (options.forTraining && p.source === 'seed-example') issues.push({ line: i + 1, level: 'error', code: 'seed', message: `${p.id}: dữ liệu seed (sản phẩm hư cấu) chỉ để kiểm tra công cụ, không dùng huấn luyện thật` });
  });
  const min = options.minLines ?? 10;
  if (lines.length < min) issues.push({ line: 0, level: options.forTraining ? 'error' : 'warning', code: 'too_few', message: `${lines.length} dòng < tối thiểu ${min}` });
  return {
    lines: lines.length,
    errors: issues.filter((x) => x.level === 'error').length,
    warnings: issues.filter((x) => x.level === 'warning').length,
    issues,
    estimatedTokens: lines.reduce((n, l) => n + estimateTokens(JSON.stringify(l)), 0),
  };
}
