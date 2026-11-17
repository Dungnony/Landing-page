import { ChatRequestSchema, ChatResponseSchema } from '@/lib/contracts';
import { readChatToken } from '@/server/chat/cookie';
import { sendChatMessage } from '@/server/chat/service';
import { assertFeature } from '@/server/config/features';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';
import { currentRequestId } from '@/server/request-context';
import { requestSubject } from '@/server/usage/limits';

export const runtime = 'nodejs';
/** Tổng thời gian một lượt bị giới hạn bởi CHAT_TIMEOUT_MS (mặc định 25 giây); đây là giới hạn cứng của nền tảng. */
export const maxDuration = 60;

/**
 * Gửi một tin nhắn. Quyền sở hữu phiên lấy từ cookie HttpOnly; biết sessionId thôi không đủ.
 * Body chỉ gồm sessionId, clientMessageId, message, pageContext (strict): không nhận system prompt, kết quả công cụ hay lịch sử.
 * Response không bao giờ được cache (mặc định private, no-store).
 */
export const POST = apiRoute(async (request) => {
  assertSameOriginJson(request);
  const body = parseInput(ChatRequestSchema, await readJson(request));
  assertFeature('chat');
  const response = await sendChatMessage(body, {
    visitorToken: readChatToken(request),
    subjectHash: requestSubject(request),
    requestId: currentRequestId() ?? crypto.randomUUID(),
  });
  return ok(ChatResponseSchema, response);
});
