/**
 * Database không kết nối được (sự cố hạ tầng): API trả lỗi trung thực, không báo thành công giả,
 * không lộ chuỗi kết nối / mật khẩu trong response hay log. Không dùng database thật: trỏ tới cổng đóng.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { POST: postLead } = await import('@/app/api/leads/route');
const { GET: getProducts } = await import('@/app/api/products/route');
const { POST: postSession } = await import('@/app/api/chat/sessions/route');
const { POST: postEvent } = await import('@/app/api/events/route');
const { setDbClientForTests } = await import('@/server/db/client');

const PASSWORD = 'MatKhauRatBiMat_9d1c';
const BASE = 'http://localhost:3000';

let logs: string[] = [];
beforeEach(() => {
  vi.stubEnv('APP_ENV', 'test');
  // Cổng 1 trên máy local: kết nối bị từ chối ngay (ECONNREFUSED).
  vi.stubEnv('DATABASE_URL', `postgresql://hwin_app:${PASSWORD}@127.0.0.1:1/postgres`);
  vi.stubEnv('VISITOR_TOKEN_PEPPER', 'pepper-thu-nghiem-dai-hon-32-ky-tu-0123456789');
  setDbClientForTests(undefined);
  logs = [];
  for (const m of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
      logs.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack ?? ''} ${JSON.stringify(a)}` : String(a))).join(' '));
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  setDbClientForTests(undefined);
});

const post = (path: string, body: unknown) =>
  new Request(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.9' }, body: JSON.stringify(body) });

describe('database không kết nối được', () => {
  it('POST /api/leads: không báo đã lưu; 503 (database) có requestId; không lộ mật khẩu ở response hay log; có cảnh báo vận hành', async () => {
    const res = await postLead(post('/api/leads', { fullName: 'Lê Văn C', phone: '0911222333', consent: true }), undefined);
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text).error).toMatchObject({ code: 'FEATURE_UNAVAILABLE', feature: 'database' });
    expect(logs.join('\n')).toContain('"code":"database_unavailable"');
    expect(text).not.toContain('received');
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toMatch(/postgresql:\/\/|ECONNREFUSED|stack/i);
    expect(logs.join('\n')).not.toContain(PASSWORD);
    // Log không chứa số điện thoại / tên khách.
    expect(logs.join('\n')).not.toMatch(/0911222333|Lê Văn C/);
  }, 20_000);

  it('GET /api/products, tạo phiên chat, ghi analytics: lỗi trung thực, không dữ liệu giả', async () => {
    const products = await getProducts(new Request(`${BASE}/api/products`), undefined);
    expect(products.status).toBe(503);
    expect(products.headers.get('cache-control')).toBe('private, no-store');
    const session = await postSession(post('/api/chat/sessions', {}), undefined);
    expect(session.status).toBe(503);
    expect(session.headers.get('set-cookie')).toBeNull();
    const event = await postEvent(post('/api/events', { name: 'chat_open' }), undefined);
    expect(event.status).toBe(503);
    expect(logs.join('\n')).not.toContain(PASSWORD);
  }, 20_000);
});
