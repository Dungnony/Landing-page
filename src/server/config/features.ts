import 'server-only';
import { AppError } from '../errors';
import { getEnv, isMockAllowed, type Env } from './env';

export type FeatureStatus =
  | { status: 'available' }
  /** Tắt có chủ đích qua cấu hình. */
  | { status: 'disabled' }
  /** Thiếu biến môi trường. */
  | { status: 'unconfigured'; missing: string[] }
  /** Có cấu hình nhưng không hợp lệ hoặc không được phép ở môi trường này. */
  | { status: 'misconfigured'; reason: string }
  /** Đủ cấu hình nhưng logic chưa được viết ở giai đoạn hiện tại. */
  | { status: 'not_implemented' };

export const FEATURE_NAMES = ['database', 'auth', 'leads', 'chatSessions', 'chat', 'commerce'] as const;
export type FeatureName = (typeof FEATURE_NAMES)[number];

export const MIN_PEPPER_LENGTH = 32;

function requireVars(vars: Record<string, string | undefined>): FeatureStatus {
  const missing = Object.entries(vars)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  return missing.length ? { status: 'unconfigured', missing } : { status: 'available' };
}

function pepperProblem(env: Env): FeatureStatus | null {
  return env.visitorTokenPepper && env.visitorTokenPepper.length < MIN_PEPPER_LENGTH
    ? { status: 'misconfigured', reason: `VISITOR_TOKEN_PEPPER phải dài ít nhất ${MIN_PEPPER_LENGTH} ký tự` }
    : null;
}

function commerceStatus(env: Env): FeatureStatus {
  if (!env.commerceMode) return { status: 'misconfigured', reason: 'COMMERCE_MODE phải là disabled, mock hoặc woocommerce' };
  if (env.commerceMode === 'disabled') return { status: 'disabled' };
  if (env.commerceMode === 'mock') {
    return isMockAllowed(env.appEnv)
      ? { status: 'available' }
      : { status: 'misconfigured', reason: `COMMERCE_MODE=mock không được phép khi APP_ENV=${env.appEnv}` };
  }
  const required = requireVars({
    WOOCOMMERCE_URL: env.woocommerceUrl,
    WOOCOMMERCE_CONSUMER_KEY: env.woocommerceConsumerKey,
    WOOCOMMERCE_CONSUMER_SECRET: env.woocommerceConsumerSecret,
  });
  if (required.status !== 'available') return required;
  // Khóa WooCommerce đi trong header Basic Auth nên bắt buộc HTTPS.
  let protocol: string | undefined;
  try {
    protocol = new URL(env.woocommerceUrl!).protocol;
  } catch {
    protocol = undefined;
  }
  return protocol === 'https:' ? { status: 'available' } : { status: 'misconfigured', reason: 'WOOCOMMERCE_URL phải là URL https hợp lệ' };
}

/** Hàm thuần: trạng thái từng tính năng theo cấu hình. */
export function getFeatures(env: Env = getEnv()): Record<FeatureName, FeatureStatus> {
  // Cấu hình triển khai sai hoặc APP_ENV không hợp lệ: tắt mọi thứ cần database (fail closed).
  const blocked: FeatureStatus | null = env.deploymentProblem
    ? { status: 'misconfigured', reason: env.deploymentProblem }
    : env.invalid.includes('APP_ENV')
      ? { status: 'misconfigured', reason: 'APP_ENV không hợp lệ' }
      : null;
  const database = blocked ?? requireVars({ DATABASE_URL: env.databaseUrl });
  // Pepper dùng để băm visitor token và IP (giới hạn tần suất), nên lead và phiên chat đều cần.
  const withPepper =
    blocked ?? pepperProblem(env) ?? requireVars({ DATABASE_URL: env.databaseUrl, VISITOR_TOKEN_PEPPER: env.visitorTokenPepper });
  const chatConfig =
    blocked ??
    pepperProblem(env) ??
    (env.aiProvider === undefined
      ? requireVars({ AI_PROVIDER: undefined })
      : requireVars({
          DATABASE_URL: env.databaseUrl,
          VISITOR_TOKEN_PEPPER: env.visitorTokenPepper,
          ...(env.aiProvider === 'groq'
            ? { GROQ_API_KEY: env.openaiApiKey, GROQ_CHAT_MODEL: env.openaiChatModel }
            : env.aiProvider === 'gemini'
              ? { GEMINI_API_KEY: env.openaiApiKey, GEMINI_CHAT_MODEL: env.openaiChatModel }
              : { OPENAI_API_KEY: env.openaiApiKey, OPENAI_CHAT_MODEL: env.openaiChatModel }),
        }));

  return {
    database,
    // Đăng nhập nhân viên cần Supabase Auth để xác minh token và database để đọc StaffProfile.
    auth: blocked ?? requireVars({
      NEXT_PUBLIC_SUPABASE_URL: env.supabaseUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.supabasePublishableKey,
      DATABASE_URL: env.databaseUrl,
    }),
    leads: withPepper,
    chatSessions: withPepper,
    chat: chatConfig,
    commerce: commerceStatus(env),
  };
}

/** Ném AppError nếu tính năng chưa dùng được. Chi tiết cấu hình chỉ ghi log server, không trả cho client. */
export function assertFeature(name: FeatureName, env: Env = getEnv()): void {
  const feature = getFeatures(env)[name];
  if (feature.status === 'available') return;
  if (feature.status === 'not_implemented') {
    throw new AppError('NOT_IMPLEMENTED', `Tính năng "${name}" chưa được triển khai.`, { feature: name });
  }
  const detail =
    feature.status === 'unconfigured'
      ? `thiếu ${feature.missing.join(', ')}`
      : feature.status === 'misconfigured'
        ? feature.reason
        : 'đang tắt';
  throw new AppError('FEATURE_UNAVAILABLE', `Tính năng "${name}" hiện chưa sẵn sàng.`, { feature: name, logDetail: detail });
}
