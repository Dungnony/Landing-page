import { ChatSessionResponseSchema } from '@/lib/contracts';
import { chatCookieHeader } from '@/server/chat/cookie';
import { createChatSession } from '@/server/chat/sessions';
import { assertFeature } from '@/server/config/features';
import { apiRoute, ok } from '@/server/http';
import { requestSubject } from '@/server/usage/limits';

export const runtime = 'nodejs';

/** Tạo phiên chat ẩn danh. Token nhận diện nằm trong cookie HttpOnly; body chỉ có sessionId và hạn. */
export const POST = apiRoute(async (request) => {
  assertFeature('chatSessions');
  const now = new Date();
  const session = await createChatSession(requestSubject(request), now);
  const response = ok(ChatSessionResponseSchema, { sessionId: session.sessionId, expiresAt: session.expiresAt.toISOString() }, { status: 201 });
  response.headers.append('set-cookie', chatCookieHeader(request, session.visitorToken, session.expiresAt, now));
  return response;
});
