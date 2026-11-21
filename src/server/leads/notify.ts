import 'server-only';

/**
 * Báo cho nhân viên khi có yêu cầu tư vấn mới, qua Telegram Bot API.
 * - Tùy chọn: thiếu TELEGRAM_BOT_TOKEN hoặc TELEGRAM_CHAT_ID thì không làm gì.
 * - Không bao giờ làm hỏng việc lưu lead: mọi lỗi chỉ ghi log ngắn (không token, không PII).
 * - Mặc định KHÔNG gửi tên / số điện thoại / nội dung của khách sang Telegram; chỉ gửi link trang quản trị.
 *   Đặt LEAD_NOTIFY_INCLUDE_CONTACT=1 để kèm tên + số điện thoại (bên thứ ba sẽ thấy dữ liệu này).
 */

export type LeadNotice = {
  leadId: string;
  source: 'chat' | 'form';
  productKey: string | null;
  fullName: string;
  phone: string;
};

export const NOTIFY_TIMEOUT_MS = 3500;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function buildLeadMessage(notice: LeadNotice, options: { appUrl?: string; includeContact: boolean }): string {
  const lines = [`🔔 <b>Yêu cầu tư vấn mới</b> (${notice.source === 'chat' ? 'từ chatbot' : 'từ form'})`];
  if (notice.productKey) lines.push(`Sản phẩm: <code>${escapeHtml(notice.productKey)}</code>`);
  if (options.includeContact) {
    lines.push(`Khách: ${escapeHtml(notice.fullName)}`);
    lines.push(`SĐT: ${escapeHtml(notice.phone)}`);
  }
  const base = options.appUrl?.replace(/\/+$/, '');
  lines.push(base ? `Xem: ${base}/admin/leads/${encodeURIComponent(notice.leadId)}` : `Mã: ${escapeHtml(notice.leadId)}`);
  return lines.join('\n');
}

export async function notifyNewLead(notice: LeadNotice, fetchImpl: typeof fetch = fetch): Promise<'sent' | 'skipped' | 'failed'> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) return 'skipped';
  const text = buildLeadMessage(notice, {
    appUrl: process.env.APP_URL?.trim(),
    includeContact: process.env.LEAD_NOTIFY_INCLUDE_CONTACT?.trim() === '1',
  });
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
    });
    if (res.ok) return 'sent';
    console.error(JSON.stringify({ event: 'ops.alert', code: 'lead_notify_failed', status: res.status }));
    return 'failed';
  } catch (error) {
    const name = error instanceof Error ? error.name : 'unknown';
    console.error(JSON.stringify({ event: 'ops.alert', code: 'lead_notify_failed', error: name }));
    return 'failed';
  }
}
