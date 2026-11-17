import { describe, expect, it, vi } from 'vitest';
import type { ChatResponse, ProductOffer } from '@/lib/contracts';
import { BUY_CTA_LABEL, offerView } from '@/lib/client/offer-view';
import { createChatApi, sendMessage, type SessionStore } from '@/lib/client/chat-client';
import { submitLead, validateLead, type LeadSubmitInput } from '@/lib/client/lead-client';

const URL_HWIN = 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/';
const SESSION = '3f2b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1b';
const MSG = '7a1b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1c';
const NOW = new Date('2026-11-17T03:00:00Z');

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const apiError = (status: number, code: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  json(status, { error: { code, message: 'x', requestId: 'r', ...extra } }, headers);

describe('offerView: giá chỉ từ ProductOffer', () => {
  const available: ProductOffer = {
    status: 'available',
    productKey: 'muoi-xuyen-tieu',
    externalProductUrl: URL_HWIN,
    fetchedAt: '2026-11-17T02:58:00Z',
    currency: 'VND',
    price: '45000',
    regularPrice: '50000',
    onSale: true,
    stockStatus: 'unknown',
    dataSource: 'woocommerce',
    expiresAt: '2026-11-17T03:03:00Z',
  };

  it('có giá: hiển thị giá, giá gốc, tồn kho chưa xác nhận, link HWIN', () => {
    const v = offerView(available, 'https://hwingroup.com/san-pham/khac/', NOW);
    expect(v.state).toBe('available');
    expect(v.priceText).toMatch(/45\.000/);
    expect(v.regularPriceText).toMatch(/50\.000/);
    expect(v.stockText).toBe('Chưa xác nhận tồn kho');
    expect(v.ctaHref).toBe(URL_HWIN);
    expect(v.isTestData).toBe(false);
  });

  it('giá hết hạn không được hiển thị như giá hiện hành', () => {
    const v = offerView(available, URL_HWIN, new Date('2026-11-17T03:04:00Z'));
    expect(v.state).toBe('unavailable');
    expect(v.priceText).toBeNull();
    expect(v.ctaHref).toBe(URL_HWIN);
  });

  it('unavailable hoặc chưa tải: không có giá, dẫn sang HWIN', () => {
    const v = offerView(
      { status: 'unavailable', productKey: 'x', externalProductUrl: URL_HWIN, fetchedAt: NOW.toISOString(), currency: null, price: null, stockStatus: 'unknown', reason: 'not_configured', expiresAt: null },
      'https://hwingroup.com/san-pham/khac/',
      NOW,
    );
    expect(v.priceText).toBeNull();
    expect(v.note).toMatch(/HWIN/);
    expect(offerView(null, URL_HWIN, NOW).ctaHref).toBe(URL_HWIN);
  });

  it('dữ liệu mock được gắn nhãn', () => {
    expect(offerView({ ...available, dataSource: 'mock' }, URL_HWIN, NOW).isTestData).toBe(true);
  });

  it('nhãn CTA đúng yêu cầu', () => expect(BUY_CTA_LABEL).toBe('Xem giá và mua tại HWIN'));
});

const chatResponse = (): ChatResponse => ({
  sessionId: SESSION,
  clientMessageId: MSG,
  messageId: '9a1b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1d',
  kind: 'answer',
  answer: 'Muối xuyên tiêu dùng chấm hải sản.',
  sourceIds: [],
  sources: [],
  productCards: [],
  offerCards: [],
  suggestedActions: [],
  requestId: 'r',
  createdAt: NOW.toISOString(),
});

function memoryStore(initial: string | null = null): SessionStore & { value: string | null } {
  return {
    value: initial,
    get() {
      return this.value;
    },
    set(v) {
      this.value = v;
    },
  };
}

describe('chat client', () => {
  const pageContext = { categoryKey: 'food', productKey: 'muoi-xuyen-tieu' };

  it('chỉ gửi sessionId, clientMessageId, message, pageContext (không system prompt, không lịch sử)', async () => {
    const fetchMock = vi.fn(async () => json(200, chatResponse()));
    const store = memoryStore(SESSION);
    const result = await sendMessage(createChatApi(fetchMock), store, { clientMessageId: MSG, message: 'Dùng sao?', pageContext });
    expect(result.ok).toBe(true);
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/api/chat');
    expect(Object.keys(JSON.parse(init.body as string)).sort()).toEqual(['clientMessageId', 'message', 'pageContext', 'sessionId']);
    expect(JSON.parse(init.body as string).pageContext).toEqual(pageContext);
  });

  it('chưa có phiên: tạo phiên rồi gửi', async () => {
    const fetchMock = vi.fn(async (path: string) => (path === '/api/chat/sessions' ? json(201, { sessionId: SESSION, expiresAt: NOW.toISOString() }) : json(200, chatResponse())));
    const store = memoryStore();
    const result = await sendMessage(createChatApi(fetchMock as never), store, { clientMessageId: MSG, message: 'Hi', pageContext });
    expect(result.ok).toBe(true);
    expect(store.value).toBe(SESSION);
  });

  it('401: tạo phiên mới và gửi lại đúng một lần', async () => {
    let chatCalls = 0;
    const fetchMock = vi.fn(async (path: string) => {
      if (path === '/api/chat/sessions') return json(201, { sessionId: SESSION, expiresAt: NOW.toISOString() });
      chatCalls++;
      return apiError(401, 'UNAUTHORIZED');
    });
    const result = await sendMessage(createChatApi(fetchMock as never), memoryStore('11111111-1111-4111-8111-111111111111'), { clientMessageId: MSG, message: 'Hi', pageContext });
    expect(result.ok).toBe(false);
    expect(chatCalls).toBe(2);
  });

  it('409 đang xử lý: chờ rồi gửi lại cùng clientMessageId một lần', async () => {
    const bodies: string[] = [];
    const fetchMock = vi.fn(async (_p: string, init: RequestInit) => {
      bodies.push(init.body as string);
      return bodies.length === 1 ? apiError(409, 'CONFLICT', {}, { 'retry-after': '2' }) : json(200, chatResponse());
    });
    const wait = vi.fn(async () => {});
    const result = await sendMessage(createChatApi(fetchMock as never), memoryStore(SESSION), { clientMessageId: MSG, message: 'Hi', pageContext }, wait);
    expect(result.ok).toBe(true);
    expect(wait).toHaveBeenCalledWith(2000);
    expect(JSON.parse(bodies[0]!).clientMessageId).toBe(JSON.parse(bodies[1]!).clientMessageId);
  });

  it('lỗi mạng, 429, 503 trả về loại lỗi để giao diện hiển thị và cho thử lại', async () => {
    const run = (r: () => Promise<Response>) => sendMessage(createChatApi(vi.fn(r) as never), memoryStore(SESSION), { clientMessageId: MSG, message: 'Hi', pageContext });
    expect(await run(() => Promise.reject(new TypeError('fetch')))).toMatchObject({ ok: false, kind: 'network' });
    expect(await run(async () => apiError(429, 'RATE_LIMITED', {}, { 'retry-after': '30' }))).toMatchObject({ ok: false, kind: 'rate_limited', retryAfterSeconds: 30 });
    expect(await run(async () => apiError(503, 'FEATURE_UNAVAILABLE', { feature: 'chat' }))).toMatchObject({ ok: false, kind: 'unavailable' });
  });

  it('phản hồi sai schema không được hiển thị như câu trả lời', async () => {
    const result = await sendMessage(createChatApi(vi.fn(async () => json(200, { answer: 'giả' })) as never), memoryStore(SESSION), { clientMessageId: MSG, message: 'Hi', pageContext });
    expect(result).toMatchObject({ ok: false, kind: 'server' });
  });
});

describe('lead client', () => {
  const input: LeadSubmitInput = { fullName: 'Nguyễn An', phone: '0912 345 678', email: '', message: '', consent: true, productKey: 'muoi-xuyen-tieu', sessionId: null, source: 'form', clientRequestId: '5f2b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1b' };

  it('kiểm tra phía trình duyệt', () => {
    expect(validateLead(input)).toEqual({});
    expect(Object.keys(validateLead({ ...input, phone: '123', consent: false })).sort()).toEqual(['consent', 'phone']);
  });

  it('chỉ thành công khi 201 và body đúng schema', async () => {
    const ok = await submitLead(input, vi.fn(async () => json(201, { leadId: SESSION, status: 'received', createdAt: NOW.toISOString() })) as never);
    expect(ok).toEqual({ ok: true, leadId: SESSION });
    const fake200 = await submitLead(input, vi.fn(async () => json(200, { leadId: SESSION, status: 'received', createdAt: NOW.toISOString() })) as never);
    expect(fake200.ok).toBe(false);
    const bad201 = await submitLead(input, vi.fn(async () => json(201, { ok: true })) as never);
    expect(bad201.ok).toBe(false);
  });

  it('lỗi mạng / 500 / 429: không báo thành công, cho gửi lại', async () => {
    for (const r of [() => Promise.reject(new TypeError('x')), async () => apiError(500, 'INTERNAL_ERROR'), async () => apiError(429, 'RATE_LIMITED')]) {
      const result = await submitLead(input, vi.fn(r) as never);
      expect(result).toMatchObject({ ok: false, retryable: true });
    }
  });

  it('400: gắn lỗi theo trường', async () => {
    const result = await submitLead(input, vi.fn(async () => apiError(400, 'VALIDATION_ERROR', { details: [{ path: 'phone', message: 'x' }] })) as never);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.fieldErrors)).toEqual(['phone']);
  });

  it('401 khi gắn phiên chat: gửi lại một lần không gắn phiên', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn(async (_p: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string));
      return bodies.length === 1 ? apiError(401, 'UNAUTHORIZED') : json(201, { leadId: SESSION, status: 'received', createdAt: NOW.toISOString() });
    });
    const result = await submitLead({ ...input, sessionId: SESSION, source: 'chat' }, fetchMock as never);
    expect(result.ok).toBe(true);
    expect(bodies[0]).toHaveProperty('sessionId', SESSION);
    expect(bodies[1]).not.toHaveProperty('sessionId');
  });
});
