import { PolicyListResponseSchema } from '@/lib/contracts';
import { apiRoute, ok } from '@/server/http';
import { listPolicies } from '@/server/knowledge/policies';
import { CacheTags, publicCacheControl, tagPublicResponse } from '@/server/public-cache';

export const runtime = 'nodejs';

export const GET = apiRoute(async () => {
  const body = await listPolicies();
  await tagPublicResponse([CacheTags.policies]);
  return ok(PolicyListResponseSchema, body, { headers: { 'cache-control': publicCacheControl() } });
});
