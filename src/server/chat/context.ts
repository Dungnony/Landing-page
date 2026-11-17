import 'server-only';
import { findRevokedEvidence } from '../retrieval/service';
import type { OwnedChatSession } from './sessions';
import { getTranscript } from './turns';

export const REVOKED_ANSWER_PLACEHOLDER =
  '[Câu trả lời trước đã bị gỡ vì thông tin nguồn đã thay đổi hoặc bị thu hồi. Không dùng lại nội dung đó; hãy tra cứu lại bằng công cụ.]';

export type HistoryMessage = { role: 'user' | 'assistant'; content: string };

function evidenceIdsOf(citations: unknown): string[] {
  if (!Array.isArray(citations)) return [];
  return citations.flatMap((c) =>
    typeof c === 'object' && c !== null && typeof (c as { evidenceId?: unknown }).evidenceId === 'string' ? [(c as { evidenceId: string }).evidenceId] : [],
  );
}

export type HistoryOptions = {
  /** Số ký tự tối đa; bỏ tin cũ nhất trước. */
  maxChars?: number;
  /** Bỏ các tin của lượt này (tin khách vừa gửi được đưa riêng). */
  excludeTurnId?: string;
  now?: Date;
};

/**
 * Lịch sử chat của CHÍNH phiên này để đưa vào ngữ cảnh model. Lịch sử chính thức do server nạp từ database;
 * client không gửi được lịch sử hay vai trò system/developer.
 * Câu trả lời cũ dựa trên bằng chứng nay đã bị thay, thu hồi hoặc hết hạn (giá) được thay bằng ghi chú,
 * để phiên chat không tiếp tục dùng nội dung đã thu hồi. Câu trả lời không trích dẫn bằng chứng nào (ví dụ lời chào)
 * được giữ nguyên.
 */
export async function buildModelHistory(session: OwnedChatSession, limitOrOptions: number | HistoryOptions = 20, nowArg?: Date): Promise<HistoryMessage[]> {
  const options: HistoryOptions = typeof limitOrOptions === 'number' ? { now: nowArg } : limitOrOptions;
  const limit = typeof limitOrOptions === 'number' ? limitOrOptions : 40;
  const transcript = (await getTranscript(session, limit)).filter((m) => m.turnId !== options.excludeTurnId);
  const withIds = transcript.map((m) => ({ ...m, evidenceIds: m.role === 'ASSISTANT' ? evidenceIdsOf(m.citations) : [] }));
  const revoked = await findRevokedEvidence(
    withIds.flatMap((m) => m.evidenceIds),
    options.now ?? nowArg ?? new Date(),
  );
  const messages: HistoryMessage[] = withIds.map((m) => {
    if (m.role === 'USER') return { role: 'user', content: m.content };
    const stale = m.evidenceIds.some((id) => revoked.has(id));
    return { role: 'assistant', content: stale ? REVOKED_ANSWER_PLACEHOLDER : m.content };
  });
  if (!options.maxChars) return messages;
  // Giữ các tin gần nhất trong ngân sách ký tự.
  const kept: HistoryMessage[] = [];
  let used = 0;
  for (const m of [...messages].reverse()) {
    used += m.content.length;
    if (used > options.maxChars) break;
    kept.unshift(m);
  }
  return kept;
}
