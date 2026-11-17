import { AnalyticsEventSchema } from '@/lib/contracts';
import { recordEvent } from '@/server/analytics/service';
import { apiRoute, assertSameOriginJson, parseInput, readJson } from '@/server/http';
import { requestSubject } from '@/server/usage/limits';

export const runtime = 'nodejs';

/** Ghi một sự kiện analytics. Trường lạ (nội dung chat, số điện thoại, email...) bị từ chối 400. Thành công: 204. */
export const POST = apiRoute(async (request) => {
  assertSameOriginJson(request);
  const event = parseInput(AnalyticsEventSchema, await readJson(request));
  await recordEvent(event, requestSubject(request));
  return new Response(null, { status: 204 });
});
