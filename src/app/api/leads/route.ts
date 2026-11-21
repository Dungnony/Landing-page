import { after } from 'next/server';
import { LeadRequestSchema, LeadResponseSchema } from '@/lib/contracts';
import { readChatToken } from '@/server/chat/cookie';
import { assertFeature } from '@/server/config/features';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';
import { notifyNewLead, type LeadNotice } from '@/server/leads/notify';
import { createLead } from '@/server/leads/service';
import { requestSubject } from '@/server/usage/limits';

export const runtime = 'nodejs';

/** Báo nhân viên sau khi đã trả response cho khách; ngoài phạm vi request (test) thì chạy nền. */
function scheduleNotify(notice: LeadNotice) {
  const task = () => notifyNewLead(notice).then(() => undefined);
  try {
    after(task);
  } catch {
    void task();
  }
}

/** Lưu yêu cầu tư vấn (có đồng ý của khách). Chatbot không gọi được endpoint này; chỉ form của khách. */
export const POST = apiRoute(async (request) => {
  assertSameOriginJson(request);
  const body = parseInput(LeadRequestSchema, await readJson(request));
  assertFeature('leads');
  const lead = await createLead(body, {
    subjectHash: requestSubject(request),
    visitorToken: readChatToken(request),
    onCreated: (created) =>
      scheduleNotify({ leadId: created.leadId, source: body.source, productKey: body.productKey ?? null, fullName: body.fullName, phone: body.phone }),
  });
  return ok(LeadResponseSchema, lead, { status: 201 });
});
