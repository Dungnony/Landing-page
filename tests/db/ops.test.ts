/**
 * Vận hành (giai đoạn 11): health check, chặn cấu hình triển khai nguy hiểm, tác vụ định kỳ có xác thực,
 * retention (xóa / ẩn danh hóa), ngân sách AI toàn hệ thống, cache của response có Set-Cookie.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerifiedIdentity } from '@/server/auth/verify';

vi.mock('@/server/auth/verify', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/server/auth/verify')>();
  return {
    ...original,
    supabaseIdentityVerifier: async (request: Request): Promise<VerifiedIdentity | null> => {
      const raw = request.headers.get('x-test-user');
      return raw ? (JSON.parse(raw) as VerifiedIdentity) : null;
    },
  };
});

const { GET: health } = await import('@/app/api/health/route');
const { GET: cron } = await import('@/app/api/cron/cleanup/route');
const { POST: anonymizeRoute } = await import('@/app/api/admin/leads/[leadId]/anonymize/route');
const { GET: getProducts } = await import('@/app/api/products/route');
const { POST: postSession } = await import('@/app/api/chat/sessions/route');
const { addUsage } = await import('@/server/usage/limits');
const { chat, newSession, useProvider, final } = await import('./chat-helpers');
const { createStaff, connectTestDb } = await import('./fixtures');
const { startTestDatabase } = await import('./harness');

type TestDatabase = Awaited<ReturnType<typeof startTestDatabase>>;
let t: TestDatabase;
beforeAll(async () => {
  t = await startTestDatabase();
}, 60_000);
afterAll(async () => t?.close());
beforeEach(async () => {
  await t.reset();
  connectTestDb(t.prisma);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

const BASE = 'http://localhost:3000';
const SECRET = 'cron-secret-thu-nghiem-dai-hon-32-ky-tu-0123';
const DAY = 86_400_000;
const get = (path: string, headers: Record<string, string> = {}) => new Request(`${BASE}${path}`, { headers });
const SENSITIVE = /DATABASE_URL|NEXT_PUBLIC|PEPPER|OPENAI|WOOCOMMERCE|postgres(ql)?:\/\/|sb_publishable|sk-test/;

describe('health check', () => {
  it('trả trạng thái ngắn, không lộ tên biến hay cấu hình; ping database thật', async () => {
    const res = await health(get('/api/health'), undefined);
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(text)).toMatchObject({ appEnv: 'test', checks: { database: 'ok', databaseConnection: 'ok', leads: 'ok', commerce: 'disabled' } });
    expect(text).not.toMatch(SENSITIVE);
  });

  it('production thiếu tính năng bắt buộc (đăng nhập): 503 "down", vẫn không lộ tên biến', async () => {
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const res = await health(get('/api/health'), undefined);
    const text = await res.text();
    expect(res.status).toBe(503);
    expect(JSON.parse(text)).toMatchObject({ status: 'down', checks: { auth: 'unconfigured' } });
    expect(text).not.toMatch(SENSITIVE);
  });
});

describe('chặn cấu hình triển khai nguy hiểm', () => {
  it('deployment preview của Vercel với APP_ENV=production: mọi tính năng cần database bị tắt (không nối DB production)', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('APP_ENV', 'production');
    const res = await getProducts(get('/api/products'), undefined);
    expect(res.status).toBe(503);
    expect((await res.json()).error.feature).toBe('database');
    const h = await (await health(get('/api/health'), undefined)).json();
    expect(h).toMatchObject({ status: 'down', checks: { database: 'misconfigured', auth: 'misconfigured', leads: 'misconfigured' } });
  });

  it('preview với APP_ENV=staging vẫn chạy (dùng database staging)', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('APP_ENV', 'staging');
    expect((await getProducts(get('/api/products'), undefined)).status).toBe(200);
  });
});

describe('response có Set-Cookie không bao giờ cache công khai', () => {
  it('tạo phiên chat: private, no-store', async () => {
    const res = await postSession(new Request(`${BASE}/api/chat/sessions`, { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.50' } }), undefined);
    expect(res.headers.get('set-cookie')).toMatch(/hwin_chat=/);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('tác vụ định kỳ: xác thực', () => {
  it('thiếu CRON_SECRET: 503, không chạy; sai: 401; đúng: 200', async () => {
    expect((await cron(get('/api/cron/cleanup'), undefined)).status).toBe(503);
    vi.stubEnv('CRON_SECRET', SECRET);
    expect((await cron(get('/api/cron/cleanup'), undefined)).status).toBe(401);
    expect((await cron(get('/api/cron/cleanup', { authorization: `Bearer ${SECRET}x` }), undefined)).status).toBe(401);
    expect((await cron(get('/api/cron/cleanup', { authorization: SECRET }), undefined)).status).toBe(401);
    const ok = await cron(get('/api/cron/cleanup', { authorization: `Bearer ${SECRET}` }), undefined);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('retention', () => {
  async function chatSession(lastActiveAt: Date) {
    const s = await t.prisma.chatSession.create({ data: { ownerTokenHash: randomUUID().replace(/-/g, '').padEnd(64, '0'), expiresAt: new Date(lastActiveAt.getTime() + DAY), lastActiveAt, createdAt: lastActiveAt } });
    const turn = await t.prisma.chatTurn.create({ data: { sessionId: s.id, clientMessageId: randomUUID(), status: 'COMPLETED', response: { kind: 'answer' }, completedAt: lastActiveAt } });
    await t.prisma.chatMessage.create({ data: { sessionId: s.id, turnId: turn.id, role: 'USER', content: 'Câu hỏi cũ' } });
    return s;
  }
  const lead = (extra: Record<string, unknown> = {}) =>
    t.prisma.lead.create({ data: { fullName: 'Phạm Thị D', phone: '0977000111', email: 'd@example.com', message: 'Nội dung riêng', consentAt: new Date(), privacyVersion: '2026-11-16', ...extra } });

  it('xóa phiên chat quá hạn (cả lượt và tin nhắn), giữ phiên mới; lead giữ lại nhưng bỏ liên kết phiên', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    const old = await chatSession(new Date(Date.now() - 40 * DAY));
    const fresh = await chatSession(new Date());
    const linked = await lead({ chatSessionId: old.id, source: 'CHAT' });
    await t.prisma.usageBucket.create({ data: { scope: 'x', subjectHash: 'a'.repeat(64), windowStart: new Date(Date.now() - 2 * DAY), count: 1, expiresAt: new Date(Date.now() - DAY) } });
    const res = await (await cron(get('/api/cron/cleanup', { authorization: `Bearer ${SECRET}` }), undefined)).json();
    expect(res.retention.counts).toMatchObject({ chatSessions: 1, usageBuckets: 1, leadsAnonymized: 0 });
    expect(await t.prisma.chatSession.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await t.prisma.chatMessage.count({ where: { sessionId: old.id } })).toBe(0);
    expect(await t.prisma.chatSession.findUnique({ where: { id: fresh.id } })).not.toBeNull();
    expect((await t.prisma.lead.findUniqueOrThrow({ where: { id: linked.id } })).chatSessionId).toBeNull();
  });

  it('LEAD_RETENTION_DAYS: ẩn danh hóa yêu cầu ĐÃ ĐÓNG quá hạn (cả ghi chú); yêu cầu đang mở giữ nguyên; không khôi phục được', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.stubEnv('LEAD_RETENTION_DAYS', '30');
    const staff = await createStaff(t.prisma, 'SUPPORT');
    const closed = await lead({ status: 'CLOSED', closeReason: 'RESOLVED', closedAt: new Date(Date.now() - 40 * DAY), createdAt: new Date(Date.now() - 50 * DAY) });
    await t.prisma.leadNote.create({ data: { leadId: closed.id, authorId: staff.id, body: 'Khách ở 12 Lê Lợi' } });
    const open = await lead({ createdAt: new Date(Date.now() - 50 * DAY) });
    const res = await (await cron(get('/api/cron/cleanup', { authorization: `Bearer ${SECRET}` }), undefined)).json();
    expect(res.retention.counts.leadsAnonymized).toBe(1);
    expect(await t.prisma.lead.findUniqueOrThrow({ where: { id: closed.id } })).toMatchObject({ fullName: '[đã ẩn danh]', phone: '0000000000', email: null, message: null, status: 'CLOSED' });
    expect((await t.prisma.leadNote.findFirstOrThrow({ where: { leadId: closed.id } })).body).toBe('[đã ẩn danh]');
    expect((await t.prisma.lead.findUniqueOrThrow({ where: { id: open.id } })).fullName).toBe('Phạm Thị D');
    const restore = await t.as('hwin_app', (db) => db.query(`UPDATE app."Lead" SET "fullName" = 'Phạm Thị D' WHERE id = $1`, [closed.id])).then(() => null, (e: Error) => e.message);
    expect(restore).toBeTruthy();
    const noteEdit = await t.as('hwin_app', (db) => db.query(`UPDATE app."LeadNote" SET body = 'sửa' WHERE "leadId" = $1`, [closed.id])).then(() => null, (e: Error) => e.message);
    expect(noteEdit).toBeTruthy();
    const log = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'lead.anonymize' } });
    expect(JSON.stringify(log)).not.toMatch(/Phạm Thị D|0977000111|Lê Lợi/);
  });

  it('ANALYTICS_RETENTION_DAYS: xóa sự kiện quá hạn; database không cho xóa sự kiện mới hơn 30 ngày', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.stubEnv('ANALYTICS_RETENTION_DAYS', '90');
    await t.prisma.analyticsEvent.create({ data: { name: 'PRODUCT_VIEW', createdAt: new Date(Date.now() - 100 * DAY) } });
    const recent = await t.prisma.analyticsEvent.create({ data: { name: 'PRODUCT_VIEW' } });
    const res = await (await cron(get('/api/cron/cleanup', { authorization: `Bearer ${SECRET}` }), undefined)).json();
    expect(res.retention.counts.analyticsEvents).toBe(1);
    expect(await t.prisma.analyticsEvent.count()).toBe(1);
    const err = await t.as('hwin_app', (db) => db.query(`DELETE FROM app."AnalyticsEvent" WHERE id = $1`, [recent.id])).then(() => null, (e: Error) => e.message);
    expect(err).toContain('30');
  });

  it('Admin ẩn danh hóa theo yêu cầu của khách; Support / Editor không được', async () => {
    const admin = await createStaff(t.prisma, 'ADMIN');
    const support = await createStaff(t.prisma, 'SUPPORT');
    const editor = await createStaff(t.prisma, 'EDITOR');
    const l = await lead({ assignedToId: support.id, status: 'ASSIGNED' });
    const call = (u: { id: string }) =>
      anonymizeRoute(new Request(`${BASE}/x`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': JSON.stringify({ userId: u.id, email: null }) }, body: '{}' }), {
        params: Promise.resolve({ leadId: l.id }),
      });
    expect((await call(support)).status).toBe(403);
    expect((await call(editor)).status).toBe(403);
    expect(await (await call(admin)).json()).toEqual({ anonymized: true });
    expect(await (await call(admin)).json()).toEqual({ anonymized: false });
    expect((await t.prisma.lead.findUniqueOrThrow({ where: { id: l.id } })).anonymizedAt).not.toBeNull();
  });
});

describe('ngân sách AI toàn hệ thống', () => {
  it('vượt CHAT_GLOBAL_DAILY_TOKENS: 503 chat tạm ngưng, KHÔNG gọi model, có cảnh báo vận hành', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    vi.stubEnv('OPENAI_CHAT_MODEL', 'test-model');
    vi.stubEnv('CHAT_GLOBAL_DAILY_TOKENS', '10000');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const calls = useProvider([() => final({ kind: 'out_of_scope', answer: 'x' })]);
    await addUsage('chat.tokens.global', 'global'.padEnd(64, '0'), 10_000, 86_400);
    const session = await newSession({ 'x-forwarded-for': '203.0.113.77' });
    const res = await chat(session, { message: 'Muối có cay không?' }, { 'x-forwarded-for': '203.0.113.77' });
    expect(res.status).toBe(503);
    expect(res.body.error.feature).toBe('chat');
    expect(calls).toHaveLength(0);
    expect(warn.mock.calls.flat().join(' ')).toContain('chat_global_budget_exceeded');
  });

  it('dưới ngân sách: lượt chat cộng token vào bộ đếm toàn hệ thống', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    vi.stubEnv('OPENAI_CHAT_MODEL', 'test-model');
    useProvider([() => final({ kind: 'out_of_scope', answer: 'Mình chỉ hỗ trợ sản phẩm HWIN.' })]);
    const session = await newSession({ 'x-forwarded-for': '203.0.113.78' });
    expect((await chat(session, { message: 'Thời tiết?' }, { 'x-forwarded-for': '203.0.113.78' })).status).toBe(200);
    const bucket = await t.prisma.usageBucket.findFirstOrThrow({ where: { scope: 'chat.tokens.global' } });
    expect(bucket.count).toBeGreaterThan(0);
  });
});
