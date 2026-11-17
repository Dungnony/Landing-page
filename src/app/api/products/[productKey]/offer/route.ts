import { KeySchema, ProductOfferSchema } from '@/lib/contracts';
import { getProductOffer } from '@/server/commerce/offers';
import { apiRoute, ok, parseInput } from '@/server/http';
import { CacheTags, publicCacheControl, tagPublicResponse } from '@/server/public-cache';

export const runtime = 'nodejs';

type Context = { params: Promise<{ productKey: string }> };

export const GET = apiRoute<Context>(async (_request, { params }) => {
  const productKey = parseInput(KeySchema, (await params).productKey);
  const now = new Date();
  const offer = await getProductOffer(productKey, now);
  // CDN chỉ giữ tới khi giá hết hạn (và tối đa PUBLIC_CACHE_SECONDS). Kết quả lỗi hay chưa cấu hình (expiresAt = null): không cache.
  const secondsLeft = offer.expiresAt ? (new Date(offer.expiresAt).getTime() - now.getTime()) / 1000 : 0;
  if (secondsLeft > 0) await tagPublicResponse([CacheTags.catalog, CacheTags.product(productKey)]);
  return ok(ProductOfferSchema, offer, { headers: { 'cache-control': publicCacheControl(secondsLeft) } });
});
