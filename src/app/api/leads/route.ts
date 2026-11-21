import { LeadRequestSchema, LeadResponseSchema } from '@/lib/contracts';
import { readChatToken } from '@/server/chat/cookie';
import { assertFeature } from '@/server/config/features';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';
import { notifyNewLead, type LeadNotice } from '@/server/leads/notify';
import { createLead } from '@/server/leads/service';
import { requestSubject } from '@/server/usage/limits';

export const runtime = 'nodejs';

/** Lưu yêu cầu tư vấn (có đồng ý của khách). Chatbot không gọi được endpoint này; chỉ form của khách. */
export const POST = apiRoute(async (request) => {
  assertSameOriginJson(request);
  const body = parseInput(LeadRequestSchema, await readJson(request));
  assertFeature('leads');
  let pendingNotice: LeadNotice | null = null;
  const lead = await createLead(body, {
    subjectHash: requestSubject(request),
    visitorToken: readChatToken(request),
    onCreated: (created) => {
      pendingNotice = { leadId: created.leadId, source: body.source, productKey: body.productKey ?? null, fullName: body.fullName, phone: body.phone };
    },
  });
  if (pendingNotice) {
    await notifyNewLead(pendingNotice);
  }
  return ok(LeadResponseSchema, lead, { status: 201 });
});
