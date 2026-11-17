/**
 * Phiên chat (cô lập giữa các khách), lượt chống trùng, yêu cầu tư vấn, giới hạn tần suất và bộ đệm giá.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as postLead } from '@/app/api/leads/route';
import { POST as postSession } from '@/app/api/chat/sessions/route';
import { PRIVACY_POLICY_VERSION } from '@/lib/privacy';
import { createChatSession, requireChatSession } from '@/server/chat/sessions';
import { beginChatTurn, claimChatTurn, completeChatTurn, getTranscript } from '@/server/chat/turns';
import { approveProductRevision, createProductRevision, publishProductRevision } from '@/server/catalog/revisions';
import { getProductOffer } from '@/server/commerce/offers';
import { AppError } from '@/server/errors';
import { consumeUsage, USAGE_LIMITS } from '@/server/usage/limits';
import { FOOD_CONTENT, completeInput, createCategory, createProduct, createStaff, staffContext, connectTestDb } from './fixtures';
import { startTestDatabase, type TestDatabase } from './harness';

let t: TestDatabase;
beforeAll(async () => {
  t = await startTestDatabase();
}, 60_000);
afterAll(async () => t?.close());
beforeEach(async () => {
  await t.reset();
  connectTestDb(t.prisma);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const SUBJECT = 'a'.repeat(64);
const BASE = 'http://localhost:3000';

async function code(promise: Promise<unknown>): Promise<string> {
  return promise.then(
    () => 'OK',
    (e: unknown) => (e instanceof AppError ? e.code : `UNEXPECTED: ${(e as Error).message}`),
  );
}

async function publishedProduct(key = 'muoi-xuyen-tieu') {
  const food = (await t.prisma.category.findUnique({ where: { categoryKey: 'food' } })) ?? (await createCategory(t.prisma, 'food', 'FOOD'));
  await createProduct(t.prisma, food.id, key);
  const admin = staffContext(await createStaff(t.prisma, 'ADMIN'));
  const v = await createProductRevision(admin, key, FOOD_CONTENT);
  await approveProductRevision(admin, v.revisionId);
  await publishProductRevision(admin, v.revisionId);
}

describe('phiên chat: dữ liệu của phiên khác', () => {
  it('token của phiên B không mở được phiên A', async () => {
    const a = await createChatSession(SUBJECT);
    const b = await createChatSession(SUBJECT);
    expect(await code(requireChatSession(a.sessionId, a.visitorToken))).toBe('OK');
    expect(await code(requireChatSession(a.sessionId, b.visitorToken))).toBe('UNAUTHORIZED');
    expect(await code(requireChatSession(randomUUID(), a.visitorToken))).toBe('UNAUTHORIZED');
  });

  it('lịch sử chỉ chứa tin nhắn của chính phiên', async () => {
    const a = await createChatSession(SUBJECT);
    const b = await createChatSession(SUBJECT);
    const sa = await requireChatSession(a.sessionId, a.visitorToken);
    const sb = await requireChatSession(b.sessionId, b.visitorToken);
    await beginChatTurn(sa, randomUUID(), 'Câu hỏi của khách A');
    await beginChatTurn(sb, randomUUID(), 'Câu hỏi của khách B');
    expect((await getTranscript(sa)).map((m) => m.content)).toEqual(['Câu hỏi của khách A']);
    expect((await getTranscript(sb)).map((m) => m.content)).toEqual(['Câu hỏi của khách B']);
  });

  it('không xử lý được lượt của phiên khác dù biết turnId', async () => {
    const a = await createChatSession(SUBJECT);
    const b = await createChatSession(SUBJECT);
    const sa = await requireChatSession(a.sessionId, a.visitorToken);
    const sb = await requireChatSession(b.sessionId, b.visitorToken);
    const turn = await beginChatTurn(sa, randomUUID(), 'Xin chào');
    expect(await claimChatTurn(sb, turn.turnId)).toBe(false);
    expect(await code(completeChatTurn(sb, turn.turnId, completeInput('trả lời', [])))).toBe('CONFLICT');
    expect(await claimChatTurn(sa, turn.turnId)).toBe(true);
  });

  it('database chặn gắn tin nhắn vào lượt của phiên khác', async () => {
    const a = await createChatSession(SUBJECT);
    const b = await createChatSession(SUBJECT);
    const turn = await beginChatTurn(await requireChatSession(a.sessionId, a.visitorToken), randomUUID(), 'Xin chào');
    await expect(t.prisma.chatMessage.create({ data: { sessionId: b.sessionId, turnId: turn.turnId, role: 'ASSISTANT', content: 'x' } })).rejects.toThrow();
  });

  it('phiên hết hạn hoặc bị thu hồi không dùng được', async () => {
    const past = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    const expired = await createChatSession(SUBJECT, past);
    expect(await code(requireChatSession(expired.sessionId, expired.visitorToken))).toBe('UNAUTHORIZED');

    const revoked = await createChatSession(SUBJECT);
    await t.prisma.chatSession.update({ where: { id: revoked.sessionId }, data: { revokedAt: new Date() } });
    expect(await code(requireChatSession(revoked.sessionId, revoked.visitorToken))).toBe('UNAUTHORIZED');
  });

  it('database chỉ lưu giá trị băm của token', async () => {
    const s = await createChatSession(SUBJECT);
    const row = await t.prisma.chatSession.findUniqueOrThrow({ where: { id: s.sessionId } });
    expect(row.ownerTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(s.visitorToken);
  });
});

describe('lượt chat chống xử lý trùng', () => {
  it('gửi lại cùng clientMessageId không tạo lượt mới', async () => {
    const s = await createChatSession(SUBJECT);
    const owned = await requireChatSession(s.sessionId, s.visitorToken);
    const clientMessageId = randomUUID();
    const first = await beginChatTurn(owned, clientMessageId, 'Chảo dùng bếp từ được không?');
    const again = await beginChatTurn(owned, clientMessageId, 'Chảo dùng bếp từ được không?');
    expect(first.isNew).toBe(true);
    expect(again).toMatchObject({ turnId: first.turnId, status: 'PENDING', isNew: false, sameRequest: true });
    expect(await t.prisma.chatTurn.count()).toBe(1);
    expect(await t.prisma.chatMessage.count()).toBe(1);
  });

  it('hai request đồng thời cùng clientMessageId: chỉ một lượt', async () => {
    const s = await createChatSession(SUBJECT);
    const owned = await requireChatSession(s.sessionId, s.visitorToken);
    const clientMessageId = randomUUID();
    const results = await Promise.all([beginChatTurn(owned, clientMessageId, 'a'), beginChatTurn(owned, clientMessageId, 'a')]);
    expect(new Set(results.map((r) => r.turnId)).size).toBe(1);
    expect(await t.prisma.chatTurn.count()).toBe(1);
  });

  it('chỉ một tiến trình nhận xử lý được một lượt', async () => {
    const s = await createChatSession(SUBJECT);
    const owned = await requireChatSession(s.sessionId, s.visitorToken);
    const turn = await beginChatTurn(owned, randomUUID(), 'a');
    expect(await claimChatTurn(owned, turn.turnId)).toBe(true);
    expect(await claimChatTurn(owned, turn.turnId)).toBe(false);
    await completeChatTurn(owned, turn.turnId, completeInput('Có, dùng được bếp từ.', [{ kind: 'product', title: 'Chảo', url: 'https://hwingroup.com/x/' }]));
    expect(await claimChatTurn(owned, turn.turnId)).toBe(false);
  });

  it('tin nhắn được lưu sau khi che thông tin cá nhân', async () => {
    const s = await createChatSession(SUBJECT);
    const owned = await requireChatSession(s.sessionId, s.visitorToken);
    await beginChatTurn(owned, randomUUID(), 'Gọi tôi 0968 689 785 hoặc mail a.b@gmail.com, CCCD 001203004567');
    const row = await t.prisma.chatMessage.findFirstOrThrow();
    expect(row.content).toBe('Gọi tôi [số điện thoại] hoặc mail [email], CCCD [dãy số]');
    expect(row.redactions).toEqual({ email: 1, phone: 1, long_number: 1 });
  });
});

describe('yêu cầu tư vấn', () => {
  const body = { fullName: 'Nguyễn Văn A', phone: '0968 689 785', message: 'Tư vấn giúp tôi', consent: true };
  const post = (data: unknown, headers: Record<string, string> = {}) =>
    postLead(new Request(`${BASE}/api/leads`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7', ...headers }, body: JSON.stringify(data) }), undefined);

  it('lưu nội dung, liên hệ tối thiểu, thời điểm đồng ý và phiên bản chính sách', async () => {
    await publishedProduct();
    const res = await post({ ...body, productKey: 'muoi-xuyen-tieu' });
    expect(res.status).toBe(201);
    const { leadId } = await res.json();
    const lead = await t.prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead).toMatchObject({ fullName: 'Nguyễn Văn A', phone: '0968689785', message: 'Tư vấn giúp tôi', privacyVersion: PRIVACY_POLICY_VERSION, status: 'NEW', assignedToId: null });
    expect(lead.consentAt).toBeInstanceOf(Date);
  });

  it('gắn phiên chat chỉ khi gửi kèm đúng visitor token của phiên đó', async () => {
    const a = await createChatSession(SUBJECT);
    const b = await createChatSession(SUBJECT);
    expect((await post({ ...body, sessionId: a.sessionId })).status).toBe(401);
    expect((await post({ ...body, sessionId: a.sessionId }, { cookie: `hwin_chat=${b.visitorToken}` })).status).toBe(401);
    expect(await t.prisma.lead.count()).toBe(0);

    const ok = await post({ ...body, sessionId: a.sessionId, source: 'chat' }, { cookie: `hwin_chat=${a.visitorToken}` });
    expect(ok.status).toBe(201);
    expect((await t.prisma.lead.findFirstOrThrow()).chatSessionId).toBe(a.sessionId);
  });

  it('sản phẩm chưa xuất bản không nhận lead', async () => {
    const food = await createCategory(t.prisma, 'food', 'FOOD');
    await createProduct(t.prisma, food.id, 'nhap');
    expect((await post({ ...body, productKey: 'nhap' })).status).toBe(400);
  });

  it('giới hạn tần suất theo IP: vượt hạn mức trả 429 kèm Retry-After, không lưu IP gốc', async () => {
    for (let i = 0; i < USAGE_LIMITS['lead.create'].limit; i++) expect((await post(body)).status).toBe(201);
    const blocked = await post(body);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await post(body, { 'x-forwarded-for': '198.51.100.9' })).status).toBe(201); // IP khác không bị ảnh hưởng

    const buckets = await t.prisma.usageBucket.findMany();
    expect(JSON.stringify(buckets)).not.toContain('203.0.113.7');
  });
});

describe('giới hạn tần suất', () => {
  it('đếm nguyên tử dưới tải đồng thời', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => consumeUsage('chat.session.create', SUBJECT).then(Number, () => -1)));
    expect(results.sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('cửa sổ mới thì đếm lại từ đầu', async () => {
    const now = new Date('2026-11-16T10:00:00Z');
    for (let i = 0; i < 5; i++) await consumeUsage('lead.create', SUBJECT, now);
    expect(await code(consumeUsage('lead.create', SUBJECT, now))).toBe('RATE_LIMITED');
    expect(await consumeUsage('lead.create', SUBJECT, new Date('2026-11-16T10:11:00Z'))).toBe(1);
  });

  it('POST /api/chat/sessions bị giới hạn theo IP', async () => {
    const req = () => postSession(new Request(`${BASE}/api/chat/sessions`, { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.50' } }), undefined);
    for (let i = 0; i < USAGE_LIMITS['chat.session.create'].limit; i++) expect((await req()).status).toBe(201);
    expect((await req()).status).toBe(429);
  });
});

describe('bộ đệm giá (OfferCache)', () => {
  it('dùng bộ đệm khi còn hạn, gọi lại khi hết hạn; giá giữ dạng chuỗi thập phân', async () => {
    vi.stubEnv('COMMERCE_MODE', 'mock');
    vi.stubEnv('OFFER_TTL_SECONDS', '60');
    await publishedProduct();
    const now = new Date('2026-11-16T10:00:00Z');

    const first = await getProductOffer('muoi-xuyen-tieu', now);
    expect(first).toMatchObject({ status: 'available', dataSource: 'mock', price: '100000', currency: 'VND', stockStatus: 'unknown' });
    const cached = await t.prisma.offerCache.findFirstOrThrow();
    expect(cached.priceAmount?.toFixed()).toBe('100000');

    // Sửa bộ đệm để biết lần gọi sau đọc từ bộ đệm chứ không gọi adapter.
    await t.prisma.offerCache.update({ where: { productId: cached.productId }, data: { priceAmount: '123456.5' } });
    const second = await getProductOffer('muoi-xuyen-tieu', new Date(now.getTime() + 30_000));
    expect(second).toMatchObject({ status: 'available', price: '123456.5', fetchedAt: now.toISOString() });

    const third = await getProductOffer('muoi-xuyen-tieu', new Date(now.getTime() + 61_000));
    expect(third).toMatchObject({ status: 'available', price: '100000' });
  });

  it('commerce tắt hoặc mock ở production: không dùng bộ đệm cũ, trả unavailable', async () => {
    vi.stubEnv('COMMERCE_MODE', 'mock');
    await publishedProduct();
    await getProductOffer('muoi-xuyen-tieu');
    expect(await t.prisma.offerCache.count()).toBe(1);

    vi.stubEnv('COMMERCE_MODE', 'disabled');
    expect(await getProductOffer('muoi-xuyen-tieu')).toMatchObject({ status: 'unavailable', reason: 'not_configured' });

    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('COMMERCE_MODE', 'mock');
    expect(await getProductOffer('muoi-xuyen-tieu')).toMatchObject({ status: 'unavailable', reason: 'not_configured' });
  });
});

describe('role runtime giữ nguyên sau lỗi SQL', () => {
  it('kết nối mới sau lỗi vẫn chạy bằng hwin_app', async () => {
    await expect(t.prisma.$executeRawUnsafe('SELECT 1/0')).rejects.toThrow();
    const [row] = await t.prisma.$queryRaw<{ u: string }[]>`SELECT current_user AS u`;
    expect(row?.u).toBe('hwin_app');
  });
});
