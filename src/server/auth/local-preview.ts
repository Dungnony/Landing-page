import 'server-only';
import { getEnv, type Env } from '../config/env';
import type { IdentityVerifier } from './verify';

/**
 * Đăng nhập PREVIEW CỤC BỘ cho trang quản trị, để xem giao diện khi chưa có Supabase Auth.
 *
 * Chỉ bật khi ĐỒNG THỜI:
 * - `next dev` (NODE_ENV=development; bản build production thay biến này bằng "production" lúc build nên không thể bật),
 * - APP_ENV=local,
 * - ADMIN_LOCAL_PREVIEW=1,
 * - chưa cấu hình Supabase Auth (có Supabase thì luôn dùng Supabase).
 *
 * Người dùng chọn một StaffProfile có sẵn theo email; vai trò và quyền vẫn lấy từ StaffProfile và kiểm tra như thật.
 * Giao diện luôn hiện nhãn "Preview cục bộ". Không dùng ở staging/production.
 */
export const ADMIN_PREVIEW_COOKIE = 'hwin_admin_preview';

export function isLocalAdminPreview(env: Env = getEnv()): boolean {
  return (
    process.env.NODE_ENV === 'development' &&
    env.appEnv === 'local' &&
    process.env.ADMIN_LOCAL_PREVIEW === '1' &&
    !(env.supabaseUrl && env.supabasePublishableKey)
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const localPreviewVerifier: IdentityVerifier = async (request) => {
  if (!isLocalAdminPreview()) return null;
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === ADMIN_PREVIEW_COOKIE && value && UUID.test(value)) return { userId: value.toLowerCase(), email: null };
  }
  return null;
};

export function previewCookie(staffId: string | null): string {
  return [
    `${ADMIN_PREVIEW_COOKIE}=${staffId ?? ''}`,
    'Path=/api/admin',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${staffId ? 8 * 60 * 60 : 0}`,
  ].join('; ');
}
