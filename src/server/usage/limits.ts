import 'server-only';
import { createHmac } from 'node:crypto';
import { getEnv } from '../config/env';
import { getDb } from '../db/client';
import { AppError } from '../errors';

/** Hạn mức theo thao tác. Đếm theo cửa sổ cố định trong bảng UsageBucket (dùng chung giữa các instance serverless). */
export const USAGE_LIMITS = {
  'lead.create': { limit: 5, windowSeconds: 10 * 60 },
  'chat.session.create': { limit: 20, windowSeconds: 60 * 60 },
  /** Số tin nhắn mỗi phiên chat mỗi giờ. */
  'chat.message.session': { limit: 30, windowSeconds: 60 * 60 },
  /** Số tin nhắn mỗi IP mỗi giờ (chặn tạo nhiều phiên để vượt hạn mức). */
  'chat.message.ip': { limit: 60, windowSeconds: 60 * 60 },
  /** Sự kiện analytics mỗi IP mỗi giờ (chặn spam làm sai số liệu). */
  'analytics.event': { limit: 300, windowSeconds: 60 * 60 },
} as const;
export type UsageScope = keyof typeof USAGE_LIMITS;

/**
 * Định danh người gửi để đếm hạn mức: HMAC(pepper, IP). Không lưu IP gốc.
 * Trên Vercel, x-forwarded-for do nền tảng ghi đè nên giá trị đầu tiên là IP thật của khách.
 */
export function requestSubject(request: Request): string {
  const pepper = getEnv().visitorTokenPepper;
  if (!pepper) throw new AppError('FEATURE_UNAVAILABLE', 'Tính năng hiện chưa sẵn sàng.', { logDetail: 'thiếu VISITOR_TOKEN_PEPPER' });
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip')?.trim() || 'unknown';
  return createHmac('sha256', pepper).update(`ip:${ip}`).digest('hex');
}

/**
 * Tăng bộ đếm một cách nguyên tử (INSERT ... ON CONFLICT DO UPDATE) và ném RATE_LIMITED khi vượt hạn mức.
 * Gọi TRƯỚC khi thực hiện thao tác tốn tài nguyên.
 */
export async function consumeUsage(scope: UsageScope, subjectHash: string, now: Date = new Date()): Promise<number> {
  const { limit, windowSeconds } = USAGE_LIMITS[scope];
  const { count, expiresAt } = await addUsage(scope, subjectHash, 1, windowSeconds, now);
  if (count > limit) {
    throw new AppError('RATE_LIMITED', 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.', {
      retryAfterSeconds: Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000)),
    });
  }
  return count;
}

function windowOf(windowSeconds: number, now: Date) {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  return { windowStart, expiresAt: new Date(windowStart.getTime() + windowMs) };
}

/** Cộng `amount` vào bộ đếm (nguyên tử) và trả giá trị mới. Dùng cho đếm token. */
export async function addUsage(scope: string, subjectHash: string, amount: number, windowSeconds: number, now: Date = new Date()) {
  const { windowStart, expiresAt } = windowOf(windowSeconds, now);

  const rows = await getDb().$queryRaw<{ count: number }[]>`
    INSERT INTO app."UsageBucket" ("scope", "subjectHash", "windowStart", "count", "expiresAt")
    VALUES (${scope}, ${subjectHash}, ${windowStart}, ${amount}, ${expiresAt})
    ON CONFLICT ("scope", "subjectHash", "windowStart")
    DO UPDATE SET "count" = app."UsageBucket"."count" + ${amount}
    RETURNING "count"`;
  return { count: Number(rows[0]?.count ?? 0), expiresAt };
}

/** Giá trị hiện tại của bộ đếm trong cửa sổ đang chạy (0 nếu chưa có). */
export async function getUsage(scope: string, subjectHash: string, windowSeconds: number, now: Date = new Date()) {
  const { windowStart, expiresAt } = windowOf(windowSeconds, now);
  const row = await getDb().usageBucket.findUnique({
    where: { scope_subjectHash_windowStart: { scope, subjectHash, windowStart } },
    select: { count: true },
  });
  return { count: row?.count ?? 0, expiresAt };
}
