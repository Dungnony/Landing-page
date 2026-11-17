import { z } from 'zod';
import { previewCookie } from '@/server/auth/local-preview';
import { apiRoute, assertSameOriginJson, ok } from '@/server/http';

export const runtime = 'nodejs';

export const POST = apiRoute(async (request) => {
  assertSameOriginJson(request);
  const response = ok(z.object({ ok: z.literal(true) }), { ok: true });
  response.headers.append('set-cookie', previewCookie(null));
  return response;
});
