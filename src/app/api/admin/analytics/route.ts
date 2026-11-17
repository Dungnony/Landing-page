import { z } from 'zod';
import { analyticsSummary } from '@/server/analytics/service';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, parseInput, queryObject } from '@/server/http';

export const runtime = 'nodejs';

/** Tổng hợp sự kiện analytics (chỉ Admin). purchase_click là lượt bấm sang HWIN, không phải doanh thu. */
export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'analytics.read');
  const { days } = parseInput(z.strictObject({ days: z.coerce.number().int().min(1).max(90).default(30) }), queryObject(request));
  return Response.json(await analyticsSummary(staff, days));
});
