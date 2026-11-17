import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import type { AdminChatUsage, AdminUnansweredItem, AdminUnansweredQuery, KnowledgeDraftContent, KnowledgeScope, UnansweredReason } from '@/lib/admin-contracts';
import { recordAudit } from '../audit';
import { authorize, type StaffContext } from '../auth/staff';
import { redactPii } from '../chat/redact';
import { getDb } from '../db/client';
import { AppError } from '../errors';
import { createKnowledgeEntry } from './knowledge';
import { iso, keysetAfter, pageOf, staffRefSelect, toStaffRef } from './shared';

/**
 * Câu hỏi chatbot chưa trả lời được và số liệu sử dụng.
 * - Câu hỏi đã được che thông tin cá nhân khi lưu (src/server/chat/redact.ts); khi đọc ra được che lại lần nữa và cắt ngắn.
 * - Không hiển thị mã phiên, token hay nội dung lượt khác của cùng khách.
 * - Tạo FAQ từ câu hỏi = tạo BẢN NHÁP do nhân viên viết, có nguồn. Không dùng câu trả lời AI, không tự duyệt / xuất bản.
 */

const NOT_ANSWERED = ['insufficient_data', 'clarify'];

/** Điều kiện cho từng nhóm lý do. Lỗi công cụ / lượt lỗi được ưu tiên trước. */
function reasonWhere(reason: UnansweredReason | undefined): Prisma.ChatTurnWhereInput {
  const kindIs = (kinds: string[]): Prisma.ChatTurnWhereInput => ({ OR: kinds.map((k) => ({ response: { path: ['kind'], equals: k } })) });
  const unansweredCompleted: Prisma.ChatTurnWhereInput = { AND: [{ status: 'COMPLETED' }, kindIs(NOT_ANSWERED)] };
  switch (reason) {
    case 'tool_error':
      return { OR: [{ status: 'FAILED' }, { AND: [unansweredCompleted, { toolErrors: { gt: 0 } }] }] };
    case 'ambiguous':
      return { AND: [{ status: 'COMPLETED' }, kindIs(['clarify']), { toolErrors: 0 }] };
    case 'missing_knowledge':
      return { AND: [{ status: 'COMPLETED' }, kindIs(['insufficient_data']), { toolErrors: 0 }] };
    default:
      return { OR: [{ status: 'FAILED' }, unansweredCompleted] };
  }
}

const reviewWhere = (review: AdminUnansweredQuery['review']): Prisma.ChatTurnWhereInput =>
  review === 'open' ? { reviewedAt: null } : review === 'dismissed' ? { reviewedAt: { not: null }, faqEntryId: null } : { faqEntryId: { not: null } };

const responseKind = (response: unknown): string | null =>
  response && typeof response === 'object' && typeof (response as { kind?: unknown }).kind === 'string' ? (response as { kind: string }).kind : null;

function classify(t: { status: string; toolErrors: number; response: unknown }): UnansweredReason {
  if (t.status === 'FAILED' || t.toolErrors > 0) return 'tool_error';
  return responseKind(t.response) === 'clarify' ? 'ambiguous' : 'missing_knowledge';
}

/** Che lại và cắt ngắn câu hỏi trước khi trả cho trang quản trị. */
export function safeQuestion(text: string | undefined): string {
  const redacted = redactPii(text ?? '').text.replace(/\s+/g, ' ').trim();
  return redacted.length > 500 ? `${redacted.slice(0, 497)}...` : redacted;
}

const turnSelect = {
  id: true,
  createdAt: true,
  status: true,
  errorCode: true,
  toolErrors: true,
  response: true,
  reviewedAt: true,
  reviewedBy: { select: staffRefSelect },
  faqEntry: { select: { entryKey: true } },
  messages: { where: { role: 'USER' as const }, select: { content: true }, take: 1 },
} as const;
type TurnRow = Prisma.ChatTurnGetPayload<{ select: typeof turnSelect }>;

const toItem = (t: TurnRow): AdminUnansweredItem => ({
  turnId: t.id,
  createdAt: t.createdAt.toISOString(),
  reason: classify(t),
  responseKind: responseKind(t.response),
  errorCode: t.errorCode,
  toolErrors: t.toolErrors,
  question: safeQuestion(t.messages[0]?.content),
  reviewStatus: t.faqEntry ? 'faq_drafted' : t.reviewedAt ? 'dismissed' : 'open',
  faqEntryKey: t.faqEntry?.entryKey ?? null,
  reviewedBy: toStaffRef(t.reviewedBy),
  reviewedAt: iso(t.reviewedAt),
});

export async function listUnanswered(staff: StaffContext, query: AdminUnansweredQuery) {
  authorize(staff, 'chat.review');
  const db = getDb();
  const after = await keysetAfter(query.cursor, (id) => db.chatTurn.findUnique({ where: { id }, select: { id: true, createdAt: true } }));
  const rows = await db.chatTurn.findMany({
    where: { AND: [reasonWhere(query.reason), reviewWhere(query.review), after ?? {}] },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    select: turnSelect,
  });
  return pageOf(rows, query.limit, toItem);
}

async function lockUnanswered(tx: Prisma.TransactionClient, turnId: string) {
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM app."ChatTurn" WHERE id = ${turnId}::uuid FOR UPDATE`;
  const turn = locked.length ? await tx.chatTurn.findFirst({ where: { AND: [{ id: turnId }, reasonWhere(undefined)] }, select: { id: true, reviewedAt: true, response: true, status: true, toolErrors: true } }) : null;
  if (!turn) throw new AppError('NOT_FOUND', 'Không tìm thấy câu hỏi chưa trả lời được.');
  if (turn.reviewedAt) throw new AppError('CONFLICT', 'Câu hỏi này đã được xử lý.');
  return turn;
}

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Tạo FAQ nháp từ câu hỏi. Câu trả lời phải do nhân viên viết; trùng nguyên văn câu trả lời của AI thì bị từ chối. */
export async function createFaqFromTurn(staff: StaffContext, turnId: string, input: { scope: KnowledgeScope; content: KnowledgeDraftContent }, now: Date = new Date()) {
  authorize(staff, 'chat.review');
  authorize(staff, 'content.write');
  const turn = await getDb().chatTurn.findUnique({ where: { id: turnId }, select: { response: true } });
  const aiAnswer = turn?.response && typeof turn.response === 'object' ? (turn.response as { answer?: unknown }).answer : null;
  if (typeof aiAnswer === 'string' && normalize(aiAnswer) === normalize(input.content.content)) {
    throw new AppError('VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', {
      details: [{ path: 'content.content', message: 'Câu trả lời FAQ phải do nhân viên viết từ nguồn, không chép câu trả lời của trợ lý AI' }],
    });
  }
  return createKnowledgeEntry(staff, { type: 'faq', scope: input.scope, policyKind: null, content: input.content }, async (tx, entry) => {
    await lockUnanswered(tx, turnId);
    await tx.chatTurn.update({ where: { id: turnId }, data: { reviewedAt: now, reviewedById: staff.staffId, faqEntryId: entry.id } });
    await recordAudit(tx, { actor: staff, action: 'chat_turn.faq_draft', entityType: 'ChatTurn', entityId: turnId, metadata: { entryKey: entry.entryKey } });
  });
}

export async function dismissTurn(staff: StaffContext, turnId: string, note: string | null, now: Date = new Date()) {
  authorize(staff, 'chat.review');
  return getDb().$transaction(async (tx) => {
    await lockUnanswered(tx, turnId);
    const updated = await tx.chatTurn.update({ where: { id: turnId }, data: { reviewedAt: now, reviewedById: staff.staffId, reviewNote: note }, select: turnSelect });
    await recordAudit(tx, { actor: staff, action: 'chat_turn.dismiss', entityType: 'ChatTurn', entityId: turnId, metadata: { hasNote: !!note } });
    return toItem(updated);
  });
}

// ---------- Số liệu sử dụng ----------

const num = (v: unknown) => (typeof v === 'bigint' ? Number(v) : typeof v === 'number' ? v : v == null ? 0 : Number(v));

/** Tổng hợp theo cửa sổ `days` ngày gần nhất. Chỉ số đếm và mã lỗi; không có nội dung hội thoại. */
export async function chatUsage(staff: StaffContext, days: number, now: Date = new Date()): Promise<AdminChatUsage> {
  authorize(staff, 'chat.usage');
  const db = getDb();
  const from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const range = { createdAt: { gte: from, lte: now } };

  const [totalsRow] = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT count(*) AS turns,
      count(*) FILTER (WHERE status = 'COMPLETED') AS completed,
      count(*) FILTER (WHERE status = 'FAILED') AS failed,
      count(*) FILTER (WHERE status IN ('PENDING', 'PROCESSING')) AS in_progress,
      coalesce(sum("inputTokens"), 0) AS input_tokens,
      coalesce(sum("outputTokens"), 0) AS output_tokens,
      coalesce(sum("modelCalls"), 0) AS model_calls,
      coalesce(sum("toolCalls"), 0) AS tool_calls,
      coalesce(sum("toolErrors"), 0) AS tool_errors,
      round(avg("latencyMs")) AS avg_latency,
      round(percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs")) AS p95_latency,
      count(DISTINCT "sessionId") AS sessions
    FROM app."ChatTurn" WHERE "createdAt" >= ${from} AND "createdAt" <= ${now}`;

  const byDay = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT to_char(date_trunc('day', "createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD') AS day,
      count(*) AS turns, count(*) FILTER (WHERE status = 'FAILED') AS failed,
      coalesce(sum("inputTokens"), 0) AS input_tokens, coalesce(sum("outputTokens"), 0) AS output_tokens
    FROM app."ChatTurn" WHERE "createdAt" >= ${from} AND "createdAt" <= ${now}
    GROUP BY 1 ORDER BY 1`;

  const byKind = await db.$queryRaw<Record<string, unknown>[]>`
    SELECT coalesce(response->>'kind', 'none') AS kind, count(*) AS count
    FROM app."ChatTurn" WHERE status = 'COMPLETED' AND "createdAt" >= ${from} AND "createdAt" <= ${now}
    GROUP BY 1 ORDER BY 2 DESC`;

  const errors = await db.chatTurn.groupBy({ by: ['errorCode'], where: { ...range, status: 'FAILED' }, _count: { _all: true } });
  const versions = await db.chatTurn.groupBy({ by: ['promptVersion', 'model'], where: range, _count: { _all: true } });
  const unanswered = await Promise.all(
    (['missing_knowledge', 'ambiguous', 'tool_error'] as const).map(async (reason) => ({ reason, count: await db.chatTurn.count({ where: { AND: [range, reasonWhere(reason)] } }) })),
  );

  const t = totalsRow ?? {};
  const avg = t.avg_latency == null ? null : num(t.avg_latency);
  const p95 = t.p95_latency == null ? null : num(t.p95_latency);
  return {
    from: from.toISOString(),
    to: now.toISOString(),
    totals: {
      turns: num(t.turns),
      completed: num(t.completed),
      failed: num(t.failed),
      inProgress: num(t.in_progress),
      inputTokens: num(t.input_tokens),
      outputTokens: num(t.output_tokens),
      modelCalls: num(t.model_calls),
      toolCalls: num(t.tool_calls),
      toolErrors: num(t.tool_errors),
      avgLatencyMs: avg,
      p95LatencyMs: p95,
      sessions: num(t.sessions),
    },
    byDay: byDay.map((d) => ({ date: String(d.day), turns: num(d.turns), failed: num(d.failed), inputTokens: num(d.input_tokens), outputTokens: num(d.output_tokens) })),
    byKind: byKind.map((k) => ({ kind: String(k.kind), count: num(k.count) })),
    // errorCode là mã chuẩn hóa do server đặt (ví dụ UPSTREAM_TIMEOUT), không chứa nội dung tin nhắn.
    errors: errors.map((e) => ({ code: e.errorCode ?? 'UNKNOWN', count: e._count._all })).sort((a, b) => b.count - a.count),
    unanswered,
    byPromptVersion: versions.map((v) => ({ promptVersion: v.promptVersion ?? 'không rõ', model: v.model ?? 'không rõ', turns: v._count._all })),
  };
}
