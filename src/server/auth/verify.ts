import 'server-only';
import { createServerClient, parseCookieHeader } from '@supabase/ssr';
import { getEnv } from '../config/env';
import { assertFeature } from '../config/features';

/** Danh tính đã được xác minh chữ ký. Không chứa vai trò: vai trò chỉ lấy từ StaffProfile. */
export type VerifiedIdentity = { userId: string; email: string | null };

export type IdentityVerifier = (request: Request) => Promise<VerifiedIdentity | null>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Kiểm tra claims SAU khi chữ ký và hạn đã được xác minh.
 * Chỉ nhận người dùng đã đăng nhập thật (role/aud = authenticated, không phải tài khoản ẩn danh).
 * Cố ý bỏ qua user_metadata và app_metadata.
 */
export function identityFromClaims(claims: Record<string, unknown>): VerifiedIdentity | null {
  const aud = claims.aud;
  const audiences = Array.isArray(aud) ? aud : [aud];
  if (claims.role !== 'authenticated' || !audiences.includes('authenticated')) return null;
  if (claims.is_anonymous === true) return null;
  if (typeof claims.sub !== 'string' || !UUID.test(claims.sub)) return null;
  return { userId: claims.sub.toLowerCase(), email: typeof claims.email === 'string' ? claims.email : null };
}

/**
 * Xác minh access token của Supabase Auth bằng `auth.getClaims()`:
 * - Project dùng khóa ký bất đối xứng: kiểm tra chữ ký bằng JWKS của project (có cache).
 * - Project dùng khóa đối xứng: gọi Auth server để xác minh.
 * Không dùng getSession() làm bằng chứng đăng nhập: getSession() chỉ đọc cookie, không kiểm tra chữ ký.
 *
 * Token lấy từ header `Authorization: Bearer <access_token>` nếu có, không thì từ cookie phiên của @supabase/ssr.
 * Route Handler này không ghi lại cookie; việc làm mới phiên thuộc về trang quản trị (giai đoạn sau).
 */
export const supabaseIdentityVerifier: IdentityVerifier = async (request) => {
  const env = getEnv();
  assertFeature('auth', env);

  const supabase = createServerClient(env.supabaseUrl!, env.supabasePublishableKey!, {
    cookies: {
      getAll: () => parseCookieHeader(request.headers.get('cookie') ?? '').map(({ name, value }) => ({ name, value: value ?? '' })),
      setAll: () => {},
    },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const { data, error } = await supabase.auth.getClaims(bearer);
  if (error || !data) return null;
  return identityFromClaims(data.claims as unknown as Record<string, unknown>);
};
