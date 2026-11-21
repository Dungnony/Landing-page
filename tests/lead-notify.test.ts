import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLeadMessage, notifyNewLead, type LeadNotice } from '@/server/leads/notify';

const notice: LeadNotice = { leadId: 'lead_1', source: 'form', productKey: 'chao-24', fullName: 'Lê <Văn> C', phone: '0911222333' };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('báo lead qua Telegram', () => {
  it('mặc định không gửi tên / SĐT, có link quản trị', () => {
    const text = buildLeadMessage(notice, { appUrl: 'https://x.vn/', includeContact: false });
    expect(text).toContain('https://x.vn/admin/leads/lead_1');
    expect(text).not.toMatch(/0911222333|Lê/);
  });

  it('LEAD_NOTIFY_INCLUDE_CONTACT: kèm tên (đã escape HTML) và SĐT', () => {
    const text = buildLeadMessage(notice, { includeContact: true });
    expect(text).toContain('Lê &lt;Văn&gt; C');
    expect(text).toContain('0911222333');
  });

  it('thiếu cấu hình: bỏ qua, không gọi mạng', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    const f = vi.fn();
    expect(await notifyNewLead(notice, f as unknown as typeof fetch)).toBe('skipped');
    expect(f).not.toHaveBeenCalled();
  });

  it('gửi thành công / lỗi không ném và log không lộ token', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '123:BiMat');
    vi.stubEnv('TELEGRAM_CHAT_ID', '-100');
    const okFetch = vi.fn(async () => new Response('{}', { status: 200 }));
    expect(await notifyNewLead(notice, okFetch as unknown as typeof fetch)).toBe('sent');
    const body = JSON.parse((okFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.chat_id).toBe('-100');

    const logs: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((m: unknown) => void logs.push(String(m)));
    const bad = vi.fn(async () => { throw new Error('network 123:BiMat'); });
    expect(await notifyNewLead(notice, bad as unknown as typeof fetch)).toBe('failed');
    expect(logs.join()).toContain('lead_notify_failed');
    expect(logs.join()).not.toContain('BiMat');
  });
});
