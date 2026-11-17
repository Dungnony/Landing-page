import 'server-only';
import { createHash } from 'node:crypto';
import type { Prisma } from '@/generated/prisma/client';
import type { ChatTurnStatus } from '@/generated/prisma/enums';
import { getDb } from '../db/client';
import { AppError, isUniqueViolation } from '../errors';
import type { SessionMemory } from './memory';
import { redactPii } from './redact';
import type { OwnedChatSession } from './sessions';

/**
 * Lượt hỏi đáp chống xử lý trùng. Ràng buộc unique (sessionId, clientMessageId) trong database bảo đảm
 * hai request đồng thời với cùng clientMessageId chỉ tạo một lượt; chỉ một tiến trình "nhận" được lượt đó.
 * Mọi hàm nhận OwnedChatSession (đã xác thực token) và lọc theo session.id: không đọc được dữ liệu phiên khác.
 * Không có transaction nào giữ mở trong lúc gọi AI: mỗi bước là một thao tác ngắn.
 */

export type TurnState = {
  turnId: string;
  status: ChatTurnStatus;
  isNew: boolean;
  /** false: cùng clientMessageId nhưng nội dung tin nhắn khác lần trước. */
  sameRequest: boolean;
  /** Response đã lưu, khi lượt đã hoàn thành. */
  response: unknown;
  /** Tin nhắn đã che PII (nội dung được lưu và đưa cho model). */
  redactedMessage: string;
};

export type TurnUsage = {
  model: string | null;
  /** Phiên bản system prompt đã dùng (src/server/chat/prompts/system.ts). */
  promptVersion?: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
  modelCalls: number;
  toolCalls: number;
  /** Số lần công cụ trả lỗi (kể cả hết lượt gọi). Dùng cho trang quản trị, không lưu nội dung lỗi. */
  toolErrors?: number;
};

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

export async function beginChatTurn(session: OwnedChatSession, clientMessageId: string, message: string, now: Date = new Date()): Promise<TurnState> {
  const db = getDb();
  const { text, redactions } = redactPii(message);
  const requestHash = sha256(text);
  try {
    return await db.$transaction(async (tx) => {
      const turn = await tx.chatTurn.create({
        data: { sessionId: session.id, clientMessageId, status: 'PENDING', requestHash, createdAt: now },
        select: { id: true, status: true },
      });
      await tx.chatMessage.create({
        data: { sessionId: session.id, turnId: turn.id, role: 'USER', content: text, redactions, createdAt: now },
      });
      await tx.chatSession.update({ where: { id: session.id }, data: { lastActiveAt: now } });
      return { turnId: turn.id, status: turn.status, isNew: true, sameRequest: true, response: null, redactedMessage: text };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Gửi lại cùng lượt: trả lượt đã có, không tạo thêm.
    const existing = await db.chatTurn.findUnique({
      where: { sessionId_clientMessageId: { sessionId: session.id, clientMessageId } },
      select: { id: true, status: true, requestHash: true, response: true },
    });
    if (!existing) throw error;
    return {
      turnId: existing.id,
      status: existing.status,
      isNew: false,
      sameRequest: existing.requestHash === null || existing.requestHash === requestHash,
      response: existing.response,
      redactedMessage: text,
    };
  }
}

/**
 * Nhận xử lý một lượt: PENDING / FAILED (thử lại) / PROCESSING đã treo quá `staleBefore` -> PROCESSING.
 * Trả false nếu lượt đang được tiến trình khác xử lý hoặc đã xong.
 */
export async function claimChatTurn(session: OwnedChatSession, turnId: string, now: Date = new Date(), staleBefore?: Date): Promise<boolean> {
  const result = await getDb().chatTurn.updateMany({
    where: {
      id: turnId,
      sessionId: session.id,
      OR: [{ status: { in: ['PENDING', 'FAILED'] } }, ...(staleBefore ? [{ status: 'PROCESSING' as const, startedAt: { lt: staleBefore } }] : [])],
    },
    data: { status: 'PROCESSING', startedAt: now, completedAt: null, errorCode: null },
  });
  return result.count === 1;
}

export type CompleteTurnInput = {
  /** id của tin nhắn trả lời (đã nằm trong response). */
  messageId: string;
  answer: string;
  citations: unknown[];
  response: Prisma.InputJsonValue;
  usage: TurnUsage;
  memory?: SessionMemory;
};

/** Lưu kết quả: lượt COMPLETED kèm response, tin nhắn trả lời (đã che PII), memory phiên. Một transaction ngắn. */
export async function completeChatTurn(session: OwnedChatSession, turnId: string, input: CompleteTurnInput, now: Date = new Date()): Promise<string> {
  const { text, redactions } = redactPii(input.answer);
  return getDb().$transaction(async (tx) => {
    const updated = await tx.chatTurn.updateMany({
      where: { id: turnId, sessionId: session.id, status: 'PROCESSING' },
      data: { status: 'COMPLETED', completedAt: now, response: input.response, ...input.usage },
    });
    if (updated.count !== 1) throw new AppError('CONFLICT', 'Lượt chat không ở trạng thái đang xử lý.');
    const message = await tx.chatMessage.create({
      data: { id: input.messageId, sessionId: session.id, turnId, role: 'ASSISTANT', content: text, redactions, citations: input.citations as Prisma.InputJsonValue[], createdAt: now },
      select: { id: true },
    });
    if (input.memory) await tx.chatSession.update({ where: { id: session.id }, data: { memory: input.memory, lastActiveAt: now } });
    return message.id;
  });
}

export async function failChatTurn(session: OwnedChatSession, turnId: string, errorCode: string, usage?: TurnUsage, now: Date = new Date()): Promise<void> {
  await getDb().chatTurn.updateMany({
    where: { id: turnId, sessionId: session.id, status: 'PROCESSING' },
    data: { status: 'FAILED', errorCode, completedAt: now, ...(usage ?? {}) },
  });
}

/** Lịch sử của CHÍNH phiên này (đã che PII), cũ đến mới. */
export async function getTranscript(session: OwnedChatSession, limit = 50) {
  const rows = await getDb().chatMessage.findMany({
    where: { sessionId: session.id },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: { id: true, turnId: true, role: true, content: true, citations: true, createdAt: true },
  });
  return rows.reverse();
}
