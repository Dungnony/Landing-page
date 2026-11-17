import { z } from 'zod';
import { isLocalAdminPreview } from '@/server/auth/local-preview';
import { getFeatures } from '@/server/config/features';
import { apiRoute, ok } from '@/server/http';

export const runtime = 'nodejs';

/** Cách đăng nhập trang quản trị. Không cần đăng nhập; chỉ trả chế độ, không trả cấu hình hay tên biến môi trường. */
export const GET = apiRoute(async () => {
  const mode = isLocalAdminPreview() ? 'local_preview' : getFeatures().auth.status === 'available' ? 'supabase' : 'unavailable';
  return ok(z.object({ mode: z.enum(['supabase', 'local_preview', 'unavailable']) }), { mode });
});
