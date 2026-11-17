import { CategoryListResponseSchema } from '@/lib/contracts';
import { listCategories } from '@/server/catalog/service';
import { apiRoute, ok } from '@/server/http';
import { CacheTags, publicCacheControl, tagPublicResponse } from '@/server/public-cache';

export const runtime = 'nodejs';

// Dữ liệu công khai, không đọc cookie hay phiên: được cache ở CDN và xóa theo tag khi nội dung thay đổi.
export const GET = apiRoute(async () => {
  const body = await listCategories();
  await tagPublicResponse([CacheTags.catalog]);
  return ok(CategoryListResponseSchema, body, { headers: { 'cache-control': publicCacheControl() } });
});
