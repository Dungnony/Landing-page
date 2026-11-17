import type { AnalyticsEvent } from '../contracts';

/**
 * Gửi sự kiện analytics tới POST /api/events. Chỉ nhận tên sự kiện, productKey, categoryKey;
 * đường dẫn lấy từ location.pathname (không có query string). Không có tham số nào để truyền nội dung chat,
 * số điện thoại hay email. Lỗi bị bỏ qua: analytics không bao giờ làm hỏng trải nghiệm.
 */
export function buildEventBody(name: AnalyticsEvent['name'], context: { productKey?: string | null; categoryKey?: string | null }, pathname: string | null): string {
  const path = pathname && /^\/[a-z0-9/_-]*$/.test(pathname) ? pathname.slice(0, 200) : null;
  return JSON.stringify({ name, productKey: context.productKey ?? null, categoryKey: context.categoryKey ?? null, path });
}

export function track(name: AnalyticsEvent['name'], context: { productKey?: string | null; categoryKey?: string | null } = {}): void {
  try {
    const body = buildEventBody(name, context, typeof window !== 'undefined' ? window.location.pathname : null);
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      if (navigator.sendBeacon('/api/events', new Blob([body], { type: 'application/json' }))) return;
    }
    void fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true, credentials: 'same-origin' }).catch(() => {});
  } catch {
    // bỏ qua
  }
}
