import { KeySchema, ProductPublicSchema } from '@/lib/contracts';
import { getProduct } from '@/server/catalog/service';
import { apiRoute, ok, parseInput } from '@/server/http';
import { CacheTags, publicCacheControl, tagPublicResponse } from '@/server/public-cache';

export const runtime = 'nodejs';

type Context = { params: Promise<{ productKey: string }> };

export const GET = apiRoute<Context>(async (_request, { params }) => {
  const productKey = parseInput(KeySchema, (await params).productKey);
  const body = await getProduct(productKey); // chưa xuất bản: ném 404, response lỗi không được cache
  await tagPublicResponse([CacheTags.catalog, CacheTags.product(productKey)]);
  return ok(ProductPublicSchema, body, { headers: { 'cache-control': publicCacheControl() } });
});
