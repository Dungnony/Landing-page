import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getEnv } from '../config/env';
import { assertFeature } from '../config/features';
import { getDb } from '../db/client';
import { AppError } from '../errors';
import { consumeUsage } from '../usage/limits';

export const CHAT_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/** HMAC-SHA256(pepper, token). Database chỉ lưu giá trị băm, không lưu token gốc. */
export function hashVisitorToken(token: string, pepper: string): string {
  return createHmac('sha256', pepper).update(`visitor:${token}`).digest('hex');
}

/** 256 bit ngẫu nhiên, base64url (43 ký tự). */
export function generateVisitorToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Phiên chat đã được xác thực quyền sở hữu. Chỉ tạo được qua requireChatSession(). */
export type OwnedChatSession = { readonly id: string; readonly expiresAt: Date };

/** Kết quả tạo phiên. `visitorToken` chỉ dùng để đặt cookie HttpOnly, không trả trong body. */
export type CreatedChatSession = { sessionId: string; visitorToken: string; expiresAt: Date };

/** Tạo phiên chat ẩn danh mới (không cần đăng nhập). */
export async function createChatSession(subjectHash: string, now: Date = new Date()): Promise<CreatedChatSession> {
  const env = getEnv();
  assertFeature('chatSessions', env);
  await consumeUsage('chat.session.create', subjectHash, now);

  const visitorToken = generateVisitorToken();
  const expiresAt = new Date(now.getTime() + CHAT_SESSION_TTL_MS);
  const session = await getDb().chatSession.create({
    data: { ownerTokenHash: hashVisitorToken(visitorToken, env.visitorTokenPepper!), createdAt: now, lastActiveAt: now, expiresAt },
    select: { id: true },
  });
  return { sessionId: session.id, visitorToken, expiresAt };
}

/**
 * Xác thực quyền sở hữu phiên: token (từ cookie) phải khớp ĐÚNG phiên đó, phiên chưa hết hạn và chưa bị thu hồi.
 * Biết sessionId mà không có token thì không qua được. Mọi trường hợp sai trả cùng một lỗi.
 * Mọi truy vấn dữ liệu chat sau bước này phải lọc theo session.id trả về.
 */
export async function requireChatSession(sessionId: string, visitorToken: string | null, now: Date = new Date()): Promise<OwnedChatSession> {
  const env = getEnv();
  assertFeature('chatSessions', env);
  if (!visitorToken) throw new AppError('UNAUTHORIZED', 'Phiên chat không hợp lệ hoặc đã hết hạn.');

  const session = await getDb().chatSession.findUnique({
    where: { id: sessionId },
    select: { id: true, ownerTokenHash: true, expiresAt: true, revokedAt: true },
  });
  const expected = Buffer.from(hashVisitorToken(visitorToken, env.visitorTokenPepper!), 'hex');
  const actual = session ? Buffer.from(session.ownerTokenHash, 'hex') : Buffer.alloc(expected.length);
  const matches = actual.length === expected.length && timingSafeEqual(actual, expected);

  if (!session || !matches || session.revokedAt || session.expiresAt <= now) {
    throw new AppError('UNAUTHORIZED', 'Phiên chat không hợp lệ hoặc đã hết hạn.');
  }
  return { id: session.id, expiresAt: session.expiresAt };
}
