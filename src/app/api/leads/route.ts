import { LeadRequestSchema, LeadResponseSchema } from '@/lib/contracts';
import { readChatToken } from '@/server/chat/cookie';
import { assertFeature } from '@/server/config/features';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';
import { createLead } from '@/server/leads/service';
import { requestSubject } from '@/server/usage/limits';

export const runtime = 'nodejs';

/** Lưu yêu cầu tư vấn (có đồng ý của khách). Chatbot không gọi được endpoint này; chỉ form của khách. */
export const POST = apiRoute(async (request) => {
  assertSameOriginJson(request);
  const body = parseInput(LeadRequestSchema, await readJson(request));
  assertFeature('leads');
  const lead = await createLead(body, { subjectHash: requestSubject(request), visitorToken: readChatToken(request) });
  return ok(LeadResponseSchema, lead, { status: 201 });
});
