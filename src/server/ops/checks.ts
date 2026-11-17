import 'server-only';
import { getEnv, type AppEnv } from '../config/env';
import { FEATURE_NAMES, getFeatures, type FeatureName } from '../config/features';
import { getDb } from '../db/client';

/**
 * Kiểm tra sức khỏe và cấu hình. Kết quả chỉ gồm trạng thái ngắn ("ok", "unconfigured"...),
 * KHÔNG có tên biến môi trường, giá trị cấu hình, chuỗi kết nối hay thông báo lỗi chi tiết.
 */

export type CheckStatus = 'ok' | 'disabled' | 'unconfigured' | 'misconfigured' | 'error';
export type HealthReport = {
  status: 'ok' | 'degraded' | 'down';
  appEnv: AppEnv;
  version: string | null;
  checks: Record<FeatureName | 'databaseConnection', CheckStatus>;
};

/** Tính năng BẮT BUỘC theo môi trường; thiếu là "down" và phát cảnh báo. Chat và commerce là tùy chọn (có fallback). */
export const REQUIRED: Record<AppEnv, FeatureName[]> = {
  local: [],
  test: [],
  staging: ['database', 'auth', 'leads', 'chatSessions'],
  production: ['database', 'auth', 'leads', 'chatSessions'],
};

const statusOf = (s: { status: string }): CheckStatus => (s.status === 'available' ? 'ok' : (s.status as CheckStatus));

async function pingDatabase(timeoutMs: number): Promise<CheckStatus> {
  try {
    await Promise.race([getDb().$queryRaw`SELECT 1`, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs))]);
    return 'ok';
  } catch {
    return 'error';
  }
}

export async function healthReport(): Promise<HealthReport> {
  const env = getEnv();
  const features = getFeatures(env);
  const checks = Object.fromEntries(FEATURE_NAMES.map((n) => [n, statusOf(features[n])])) as HealthReport['checks'];
  checks.databaseConnection = checks.database === 'ok' ? await pingDatabase(2000) : checks.database;
  const required = REQUIRED[env.appEnv];
  const down = required.some((n) => checks[n] !== 'ok') || (required.includes('database') && checks.databaseConnection !== 'ok');
  const degraded = Object.values(checks).some((c) => c === 'misconfigured' || c === 'error' || c === 'unconfigured');
  return {
    status: down ? 'down' : degraded ? 'degraded' : 'ok',
    appEnv: env.appEnv,
    // Mã commit ngắn do Vercel cung cấp (không phải secret), để biết bản đang chạy.
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? null,
    checks,
  };
}

/** Phát log cảnh báo cấu hình (dạng JSON, có mã) để công cụ giám sát / log drain bắt được. */
export function emitConfigAlerts(report: HealthReport, requestId: string): string[] {
  const alerts: string[] = [];
  for (const [name, status] of Object.entries(report.checks)) {
    const required = REQUIRED[report.appEnv].includes(name as FeatureName) || (name === 'databaseConnection' && REQUIRED[report.appEnv].includes('database'));
    if (status === 'ok' || status === 'disabled') continue;
    if (!required && status === 'unconfigured') continue;
    alerts.push(`${name}:${status}`);
  }
  if (alerts.length) console.warn(JSON.stringify({ event: 'ops.alert', code: 'config_problem', requestId, appEnv: report.appEnv, problems: alerts }));
  return alerts;
}
