import { healthReport } from '@/server/ops/checks';
import { apiRoute } from '@/server/http';

export const runtime = 'nodejs';

/**
 * Health check công khai cho giám sát uptime. Chỉ trả trạng thái ngắn; không có tên biến, cấu hình hay lỗi chi tiết.
 * 200: ok / degraded (tính năng tùy chọn thiếu, có fallback). 503: down (thiếu tính năng bắt buộc của môi trường).
 */
export const GET = apiRoute(async () => {
  const report = await healthReport();
  return Response.json(report, { status: report.status === 'down' ? 503 : 200 });
});
