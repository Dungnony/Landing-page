import { ProductListQuerySchema, ProductListResponseSchema } from '@/lib/contracts';
import { listProducts } from '@/server/catalog/service';
import { apiRoute, ok, parseInput, queryObject } from '@/server/http';
import { CacheTags, publicCacheControl, tagPublicResponse } from '@/server/public-cache';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const query = parseInput(ProductListQuerySchema, queryObject(request));
  const body = await listProducts(query);
  await tagPublicResponse([CacheTags.catalog]);
  return ok(ProductListResponseSchema, body, { headers: { 'cache-control': publicCacheControl() } });
});
