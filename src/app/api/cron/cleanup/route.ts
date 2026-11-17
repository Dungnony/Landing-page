import { timingSafeEqual } from 'node:crypto';
import { getEnv } from '@/server/config/env';
import { AppError } from '@/server/errors';
import { apiRoute } from '@/server/http';
import { emitConfigAlerts, healthReport } from '@/server/ops/checks';
import { runRetention } from '@/server/ops/retention';
import { currentRequestId } from '@/server/request-context';

export const runtime = 'nodejs';
/** Giới hạn thời gian hàm (giây). Vercel Hobby cho tối đa 60s; việc dọn tự dừng trước 45s và làm tiếp ở lần chạy sau. */
export const maxDuration = 60;

/**
 * Tác vụ định kỳ (Vercel Cron, vercel.json): dọn dữ liệu theo retention và kiểm tra cấu hình.
 * Xác thực: Vercel gửi `Authorization: Bearer <CRON_SECRET>` khi biến CRON_SECRET được đặt.
 * Thiếu CRON_SECRET: 503 (không chạy). Sai: 401. Chạy lại nhiều lần không gây hại (idempotent).
 */
export const GET = apiRoute(async (request) => {
  const secret = getEnv().cronSecret;
  if (!secret || secret.length < 32) throw new AppError('FEATURE_UNAVAILABLE', 'Tác vụ định kỳ chưa được cấu hình.', { feature: 'cron', logDetail: 'thiếu hoặc quá ngắn CRON_SECRET' });
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new AppError('UNAUTHORIZED', 'Cần xác thực.');

  const requestId = currentRequestId() ?? 'cron';
  const report = await healthReport();
  const alerts = emitConfigAlerts(report, requestId);
  const retention = report.checks.databaseConnection === 'ok' ? await runRetention() : null;
  console.info(JSON.stringify({ event: 'ops.cron.cleanup', requestId, status: report.status, alerts, retention }));
  return Response.json({ status: report.status, alerts, retention });
});
