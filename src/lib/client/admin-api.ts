/**
 * Gọi API quản trị từ trình duyệt. Giao diện quản trị KHÔNG có đường dữ liệu riêng: mọi đọc / ghi đi qua /api/admin/*,
 * nơi server kiểm tra đăng nhập, vai trò và quyền ở từng request.
 * - Đăng nhập Supabase: gửi access token trong header Authorization (không tự gửi khi site khác tạo request).
 * - Mọi request ghi là JSON cùng nguồn (server từ chối form HTML hay Origin lạ).
 */

export type ApiFailure = { ok: false; status: number; code: string; message: string; details: { path: string; message: string }[] };
export type ApiResult<T> = { ok: true; data: T } | ApiFailure;

let tokenProvider: () => Promise<string | null> = async () => null;

/** Đặt nguồn access token (Supabase). Preview cục bộ dùng cookie HttpOnly nên không cần token. */
export function setAdminTokenProvider(provider: () => Promise<string | null>): void {
  tokenProvider = provider;
}

const NETWORK: ApiFailure = { ok: false, status: 0, code: 'NETWORK', message: 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.', details: [] };

export async function adminFetch<T>(path: string, init: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown } = {}): Promise<ApiResult<T>> {
  const method = init.method ?? 'GET';
  const token = await tokenProvider().catch(() => null);
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...(method !== 'GET' ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: method !== 'GET' ? JSON.stringify(init.body ?? {}) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return NETWORK;
  }
  const json: unknown = await response.json().catch(() => null);
  if (response.ok) return { ok: true, data: json as T };
  const error = (json as { error?: { code?: string; message?: string; details?: { path: string; message: string }[] } } | null)?.error;
  return {
    ok: false,
    status: response.status,
    code: error?.code ?? 'UNKNOWN',
    message: error?.message ?? `Lỗi ${response.status}.`,
    details: error?.details ?? [],
  };
}

/** Ghép query string, bỏ giá trị rỗng. */
export function withQuery(path: string, params: Record<string, string | number | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '') q.set(k, String(v));
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
