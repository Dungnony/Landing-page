/**
 * Kiểm thử QA bổ sung (giai đoạn 10): các ca bắt buộc trước khi phát hành mà bộ test trước chưa phủ.
 * Route thật + service thật + PostgreSQL thật (PGlite, role hwin_app). Model AI là provider giả có kịch bản;
 * xác minh chữ ký token Supabase được thay bằng verifier giả (header x-test-user).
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

const { POST: postLead } = await import('@/app/api/leads/route');
const { POST: postEvent } = await import('@/app/api/events/route');
const { GET: getAnalytics } = await import('@/app/api/admin/analytics/route');
const { GET: getProduct } = await import('@/app/api/products/[productKey]/route');
const { GET: getOffer } = await import('@/app/api/products/[productKey]/offer/route');
const { GET: listAdminLeads } = await import('@/app/api/admin/leads/route');
const { GET: getAdminLead, PATCH: patchAdminLead } = await import('@/app/api/admin/leads/[leadId]/route');
const { consumeUsage } = await import('@/server/usage/limits');
const { setDbClientForTests } = await import('@/server/db/client');
const { chat, evidenceIdOf, final, newSession, toolCalls, useProvider } = await import('./chat-helpers');
const { createStaff, connectTestDb } = await import('./fixtures');
const { seedPublishedCatalog } = await import('./real-data');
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
});

const BASE = 'http://localhost:3000';
const json = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.7', ...headers }, body: JSON.stringify(body) });
const LEAD = { fullName: 'Trần Thị Bình', phone: '0987654321', email: 'binh@example.com', message: 'Tư vấn giúp mình', consent: true };

/** Ghi lại mọi dòng log trong khi chạy fn. */
async function captureLogs(fn: () => Promise<void>): Promise<string> {
  const lines: string[] = [];
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    }),
  );
  try {
    await fn();
  } finally {
    spies.forEach((s) => s.mockRestore());
  }
  return lines.join('\n');
}

// ============================================================================

describe('idempotency yêu cầu tư vấn', () => {
  it('gửi lại cùng clientRequestId (sau lỗi mạng): trả lại đúng yêu cầu đã lưu, không tạo bản ghi mới, không tốn hạn mức', async () => {
    const clientRequestId = randomUUID();
    const first = await postLead(json('/api/leads', { ...LEAD, clientRequestId }), undefined);
    expect(first.status).toBe(201);
    const a = await first.json();
    for (let i = 0; i < 6; i++) {
      const again = await postLead(json('/api/leads', { ...LEAD, clientRequestId }), undefined);
      expect(again.status).toBe(201);
      expect((await again.json()).leadId).toBe(a.leadId);
    }
    expect(await t.prisma.lead.count()).toBe(1);
    // Hạn mức 5 lead / 10 phút: 6 lần gửi lại không bị tính, nên lead mới vẫn được nhận.
    expect((await postLead(json('/api/leads', { ...LEAD, clientRequestId: randomUUID() }), undefined)).status).toBe(201);
  });

  it('cùng clientRequestId nhưng nội dung khác: 409, không ghi đè', async () => {
    const clientRequestId = randomUUID();
    await postLead(json('/api/leads', { ...LEAD, clientRequestId }), undefined);
    const other = await postLead(json('/api/leads', { ...LEAD, phone: '0911111111', clientRequestId }), undefined);
    expect(other.status).toBe(409);
    expect((await t.prisma.lead.findFirstOrThrow()).phone).toBe('0987654321');
  });

  it('5 request đồng thời cùng clientRequestId: đúng 1 bản ghi, mọi request nhận cùng leadId', async () => {
    const clientRequestId = randomUUID();
    const responses = await Promise.all(Array.from({ length: 5 }, () => postLead(json('/api/leads', { ...LEAD, clientRequestId }), undefined)));
    const bodies = await Promise.all(responses.map((r) => r.json()));
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(bodies.map((b: { leadId: string }) => b.leadId)).size).toBe(1);
    expect(await t.prisma.lead.count()).toBe(1);
  });
});

describe('giới hạn tần suất qua nhiều instance', () => {
  it('bộ đếm nằm trong database: hai instance (hai pool kết nối riêng) cùng chia một hạn mức', async () => {
    const other = await t.newClient();
    try {
      const subject = 'a'.repeat(64);
      const now = new Date('2026-11-18T03:00:00Z');
      // Instance A: 3 lần, instance B: 2 lần -> chạm hạn mức 5; lần thứ 6 ở bất kỳ instance nào đều bị chặn.
      for (let i = 0; i < 3; i++) await consumeUsage('lead.create', subject, now);
      setDbClientForTests(other.prisma);
      for (let i = 0; i < 2; i++) await consumeUsage('lead.create', subject, now);
      await expect(consumeUsage('lead.create', subject, now)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
      setDbClientForTests(t.prisma);
      await expect(consumeUsage('lead.create', subject, now)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
      // Đồng thời trên cả hai instance: tổng số lần được chấp nhận không vượt hạn mức.
      const fresh = 'b'.repeat(64);
      const results = await Promise.allSettled(
        Array.from({ length: 12 }, (_, i) => {
          setDbClientForTests(i % 2 ? other.prisma : t.prisma);
          return consumeUsage('lead.create', fresh, now);
        }),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
    } finally {
      setDbClientForTests(t.prisma);
      await other.close();
    }
  });
});

// ============================================================================

describe('analytics', () => {
  it('ghi 4 loại sự kiện; chỉ lưu tên, khóa sản phẩm / danh mục, đường dẫn', async () => {
    for (const name of ['product_view', 'chat_open', 'purchase_click', 'lead_submit_success']) {
      const res = await postEvent(json('/api/events', { name, productKey: 'muoi-xuyen-tieu', categoryKey: 'food', path: '/san-pham/muoi-xuyen-tieu' }), undefined);
      expect(res.status).toBe(204);
    }
    const columns = await t.as('owner', async (db) =>
      (await db.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'app' AND table_name = 'AnalyticsEvent' ORDER BY 1`)).rows.map((r) => r.column_name),
    );
    // Không có cột định danh người dùng, IP, phiên, nội dung hay giá trị tiền.
    expect(columns).toEqual(['categoryKey', 'createdAt', 'id', 'name', 'pagePath', 'productKey']);
    expect(await t.prisma.analyticsEvent.count()).toBe(4);
  });

  it.each([
    ['nội dung chat', { message: 'Muối có cay không?' }],
    ['số điện thoại', { phone: '0987654321' }],
    ['email', { email: 'a@b.vn' }],
    ['phiên chat', { sessionId: randomUUID() }],
    ['giá trị doanh thu', { value: 100000, currency: 'VND' }],
  ])('từ chối trường lạ (%s): 400, không lưu gì', async (_label, extra) => {
    const res = await postEvent(json('/api/events', { name: 'purchase_click', productKey: 'muoi-xuyen-tieu', ...extra }), undefined);
    expect(res.status).toBe(400);
    expect(await t.prisma.analyticsEvent.count()).toBe(0);
  });

  it('đường dẫn có query string (có thể chứa thông tin cá nhân) bị từ chối; tên sự kiện lạ bị từ chối', async () => {
    expect((await postEvent(json('/api/events', { name: 'product_view', path: '/san-pham/x?phone=0987654321' }), undefined)).status).toBe(400);
    expect((await postEvent(json('/api/events', { name: 'purchase' }), undefined)).status).toBe(400);
    expect((await postEvent(json('/api/events', { name: 'chat_open' }, { origin: 'https://evil.example' }), undefined)).status).toBe(403);
  });

  it('báo cáo chỉ cho Admin; purchase_click được ghi là lượt bấm, không phải doanh thu', async () => {
    const admin = await createStaff(t.prisma, 'ADMIN');
    const editor = await createStaff(t.prisma, 'EDITOR');
    await postEvent(json('/api/events', { name: 'purchase_click', productKey: 'muoi-xuyen-tieu' }), undefined);
    await postEvent(json('/api/events', { name: 'product_view', productKey: 'muoi-xuyen-tieu' }), undefined);
    const as = (u: { id: string }) => new Request(`${BASE}/api/admin/analytics?days=7`, { headers: { 'x-test-user': JSON.stringify({ userId: u.id, email: null }) } });
    expect((await getAnalytics(as(editor), undefined)).status).toBe(403);
    const body = await (await getAnalytics(as(admin), undefined)).json();
    expect(body.totals).toEqual({ product_view: 1, chat_open: 0, purchase_click: 1, lead_submit_success: 0 });
    expect(body.byProduct).toEqual([{ productKey: 'muoi-xuyen-tieu', productViews: 1, purchaseClicks: 1, leads: 0 }]);
    expect(JSON.stringify(body)).not.toMatch(/revenue|doanhThu|"value"/);
    expect(body.note).toMatch(/không phải đơn hàng hay doanh thu/);
  });

  it('bảng sự kiện chỉ thêm', async () => {
    await postEvent(json('/api/events', { name: 'chat_open' }), undefined);
    const err = await t.as('hwin_app', (db) => db.query(`DELETE FROM app."AnalyticsEvent"`)).then(() => null, (e: Error) => e.message);
    expect(err).toBeTruthy();
  });
});

// ============================================================================

describe('end-to-end: trang sản phẩm -> chat -> nguồn -> form -> lưu yêu cầu -> quản trị xem và cập nhật', () => {
  it('toàn luồng trên API thật, không lộ PII trong log', async () => {
    await seedPublishedCatalog(t);
    // Sau seed (seed đặt lại môi trường test). Khóa giả: provider giả thay cho OpenAI, không gọi mạng.
    vi.stubEnv('COMMERCE_MODE', 'mock');
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    vi.stubEnv('OPENAI_CHAT_MODEL', 'test-model');
    const support = await createStaff(t.prisma, 'SUPPORT');
    const admin = await createStaff(t.prisma, 'ADMIN');
    const as = (u: { id: string }, init: RequestInit = {}, path = '/x') =>
      new Request(`${BASE}${path}`, { ...init, headers: { 'content-type': 'application/json', 'x-test-user': JSON.stringify({ userId: u.id, email: null }) } });
    const KEY = 'muoi-xuyen-tieu';

    const logs = await captureLogs(async () => {
      // 1. Trang sản phẩm: chi tiết + giá (mock, có nhãn).
      const product = await (await getProduct(new Request(`${BASE}/api/products/${KEY}`), { params: Promise.resolve({ productKey: KEY }) })).json();
      expect(product.productKey).toBe(KEY);
      const offer = await (await getOffer(new Request(`${BASE}/api/products/${KEY}/offer`), { params: Promise.resolve({ productKey: KEY }) })).json();
      expect(offer).toMatchObject({ status: 'available', dataSource: 'mock', stockStatus: 'unknown' });

      // 2. Chat với ngữ cảnh trang; model (giả) tra thành phần và giá, rồi gợi ý mở form.
      useProvider([
        () => toolCalls(['get_product_facts', { productKey: KEY, fields: ['ingredients'] }], ['get_current_offer', { productKey: KEY }]),
        (req) =>
          final({
            kind: 'answer',
            answer: 'Muối Xuyên Tiêu gồm muối hạt, bột ngọt, đường, mắc khén, xuyên tiêu xanh và ớt bột. Giá hiện tại xem ở thẻ giá bên dưới.',
            focusProductKey: KEY,
            mentionedProductKeys: [KEY],
            citedEvidenceIds: [evidenceIdOf(req, 'ingredients')],
            productCardKeys: [KEY],
            offerProductKeys: [KEY],
            suggestedActions: [{ type: 'open_lead_form', productKey: KEY }],
          }),
      ]);
      const session = await newSession();
      const reply = await chat(session, { message: 'Muối này thành phần gì, giá bao nhiêu?', pageContext: { categoryKey: 'food', productKey: KEY } });
      expect(reply.status).toBe(200);
      // 3. Nguồn: dựng từ bản ghi đã xuất bản, trỏ về trang HWIN.
      expect(reply.body.sources.length).toBeGreaterThan(0);
      expect(reply.body.sources[0].url).toBe('https://hwingroup.com/san-pham/muoi-xuyen-tieu/');
      expect(reply.body.offerCards).toMatchObject([{ productKey: KEY, status: 'available', price: '100000' }]);
      expect(reply.body.suggestedActions).toEqual([{ type: 'open_lead_form', productKey: KEY }]);

      // 4. Mở form từ chat, gửi yêu cầu kèm phiên chat (chứng minh sở hữu bằng cookie).
      const leadRes = await postLead(
        json('/api/leads', { ...LEAD, productKey: KEY, sessionId: session.body.sessionId, source: 'chat', clientRequestId: randomUUID() }, { cookie: session.cookie }),
        undefined,
      );
      expect(leadRes.status).toBe(201);
      const { leadId } = await leadRes.json();

      // 5. Quản trị: Admin thấy yêu cầu (nguồn chat, đúng sản phẩm), phân công; Support xác nhận đã liên hệ.
      const list = await (await listAdminLeads(as(admin, {}, '/api/admin/leads?source=chat'), undefined)).json();
      expect(list.items).toMatchObject([{ leadId, source: 'chat', productKey: KEY, status: 'new' }]);
      const assigned = await patchAdminLead(as(admin, { method: 'PATCH', body: JSON.stringify({ action: 'assign', assignedToId: support.id }) }), { params: Promise.resolve({ leadId }) });
      expect((await assigned.json()).status).toBe('assigned');
      const contacted = await patchAdminLead(as(support, { method: 'PATCH', body: JSON.stringify({ action: 'mark_contacted' }) }), { params: Promise.resolve({ leadId }) });
      expect((await contacted.json()).status).toBe('contacted');
      const detail = await (await getAdminLead(as(support), { params: Promise.resolve({ leadId }) })).json();
      expect(detail).toMatchObject({ phone: '0987654321', contactedBy: { staffId: support.id } });
      const row = await t.prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
      expect(row.chatSessionId).toBe(session.body.sessionId);
    });

    // Log của cả luồng: không có số điện thoại, email, tên khách, nội dung câu hỏi hay token phiên.
    for (const secret of ['0987654321', 'binh@example.com', 'Trần Thị Bình', 'thành phần gì', 'Tư vấn giúp mình']) expect(logs).not.toContain(secret);
    expect(logs).not.toMatch(/hwin_chat=|pepper-thu-nghiem/);
  }, 60_000);
});
