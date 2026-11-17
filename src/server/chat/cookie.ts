import 'server-only';
import { getEnv } from '../config/env';

/**
 * Cookie nhận diện phiên chat ẩn danh.
 * - HttpOnly: JavaScript trên trang không đọc được token.
 * - SameSite=Strict: trình duyệt không gửi cookie trong request khởi tạo từ site khác (chống CSRF).
 * - Secure khi chạy HTTPS (luôn bật ở staging/production).
 * - Path=/api: chỉ gửi kèm request tới API (chat và form tư vấn), không gửi khi tải trang.
 * Database chỉ lưu HMAC của token (src/server/chat/sessions.ts).
 */
export const CHAT_COOKIE_NAME = 'hwin_chat';

export function readChatToken(request: Request): string | null {
  const header = request.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === CHAT_COOKIE_NAME) {
      const value = rest.join('=');
      return /^[A-Za-z0-9_-]{32,128}$/.test(value) ? value : null;
    }
  }
  return null;
}

function isHttps(request: Request): boolean {
  const forwarded = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  return forwarded === 'https' || new URL(request.url).protocol === 'https:';
}

export function chatCookieHeader(request: Request, token: string, expiresAt: Date, now: Date = new Date()): string {
  const { appEnv } = getEnv();
  const secure = appEnv === 'production' || appEnv === 'staging' || isHttps(request);
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  return [
    `${CHAT_COOKIE_NAME}=${token}`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAge}`,
    `Expires=${expiresAt.toUTCString()}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}
