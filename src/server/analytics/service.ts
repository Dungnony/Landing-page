import 'server-only';
import type { AnalyticsEventName } from '@/generated/prisma/enums';
import { ANALYTICS_EVENTS, type AnalyticsEvent } from '@/lib/contracts';
import { authorize, type StaffContext } from '../auth/staff';
import { assertFeature } from '../config/features';
import { getDb } from '../db/client';
import { consumeUsage } from '../usage/limits';

/**
 * Analytics tối thiểu, lưu trong database của dự án (không gửi cho bên thứ ba).
 * Mỗi sự kiện chỉ có: tên, productKey, categoryKey, đường dẫn. Không lưu IP, phiên, user agent, nội dung chat,
 * số điện thoại hay email. Giới hạn tần suất dùng HMAC của IP (không lưu IP gốc), đếm ở bảng UsageBucket.
 */
const TO_DB: Record<AnalyticsEvent['name'], AnalyticsEventName> = {
  product_view: 'PRODUCT_VIEW',
  chat_open: 'CHAT_OPEN',
  purchase_click: 'PURCHASE_CLICK',
  lead_submit_success: 'LEAD_SUBMIT_SUCCESS',
};
const FROM_DB = Object.fromEntries(Object.entries(TO_DB).map(([k, v]) => [v, k])) as Record<AnalyticsEventName, AnalyticsEvent['name']>;

export async function recordEvent(event: AnalyticsEvent, subjectHash: string, now: Date = new Date()): Promise<void> {
  assertFeature('database');
  await consumeUsage('analytics.event', subjectHash, now);
  await getDb().analyticsEvent.create({
    data: { name: TO_DB[event.name], productKey: event.productKey, categoryKey: event.categoryKey, pagePath: event.path, createdAt: now },
  });
}

export type AnalyticsSummary = {
  from: string;
  to: string;
  /** purchase_click là lượt bấm sang trang HWIN, KHÔNG phải đơn hàng hay doanh thu. */
  totals: Record<AnalyticsEvent['name'], number>;
  byProduct: { productKey: string; productViews: number; purchaseClicks: number; leads: number }[];
  byDay: { date: string; name: AnalyticsEvent['name']; count: number }[];
  note: string;
};

export async function analyticsSummary(staff: StaffContext, days: number, now: Date = new Date()): Promise<AnalyticsSummary> {
  authorize(staff, 'analytics.read');
  const db = getDb();
  const from = new Date(now.getTime() - days * 86_400_000);
  const where = { createdAt: { gte: from, lte: now } };
  const byName = await db.analyticsEvent.groupBy({ by: ['name'], where, _count: { _all: true } });
  const byProduct = await db.analyticsEvent.groupBy({ by: ['productKey', 'name'], where: { ...where, productKey: { not: null } }, _count: { _all: true } });
  const byDay = await db.$queryRaw<{ day: string; name: string; count: bigint }[]>`
    SELECT to_char(date_trunc('day', "createdAt" AT TIME ZONE 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD') AS day, name::text AS name, count(*) AS count
    FROM app."AnalyticsEvent" WHERE "createdAt" >= ${from} AND "createdAt" <= ${now} GROUP BY 1, 2 ORDER BY 1, 2`;

  const totals = Object.fromEntries(ANALYTICS_EVENTS.map((n) => [n, 0])) as Record<AnalyticsEvent['name'], number>;
  for (const row of byName) totals[FROM_DB[row.name]] = row._count._all;
  const products = new Map<string, { productKey: string; productViews: number; purchaseClicks: number; leads: number }>();
  for (const row of byProduct) {
    const key = row.productKey!;
    const p = products.get(key) ?? { productKey: key, productViews: 0, purchaseClicks: 0, leads: 0 };
    if (row.name === 'PRODUCT_VIEW') p.productViews += row._count._all;
    if (row.name === 'PURCHASE_CLICK') p.purchaseClicks += row._count._all;
    if (row.name === 'LEAD_SUBMIT_SUCCESS') p.leads += row._count._all;
    products.set(key, p);
  }
  return {
    from: from.toISOString(),
    to: now.toISOString(),
    totals,
    byProduct: [...products.values()].sort((a, b) => b.productViews - a.productViews),
    byDay: byDay.map((d) => ({ date: d.day, name: FROM_DB[d.name as AnalyticsEventName], count: Number(d.count) })),
    note: 'purchase_click là lượt bấm sang trang HWIN, không phải đơn hàng hay doanh thu.',
  };
}
