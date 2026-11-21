import 'server-only';

export const APP_ENVS = ['local', 'test', 'staging', 'production'] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export const COMMERCE_MODES = ['disabled', 'mock', 'woocommerce'] as const;
export type CommerceMode = (typeof COMMERCE_MODES)[number];

export const DEFAULT_OFFER_TTL_SECONDS = 300;
export const DEFAULT_COMMERCE_TIMEOUT_MS = 5000;

/** Giới hạn của một lượt chat. Có mặc định an toàn; chỉnh qua biến môi trường. */
export type ChatLimits = {
  /** Số vòng model -> công cụ -> model tối đa. */
  maxToolRounds: number;
  /** Tổng số lần gọi công cụ tối đa trong một lượt. */
  maxToolCalls: number;
  /** max_output_tokens cho mỗi lần gọi model. */
  maxOutputTokens: number;
  /** Tổng thời gian tối đa của một lượt (mọi lần gọi model và công cụ). */
  timeoutMs: number;
  /** Số lần yêu cầu model sửa output sai schema trước khi dùng câu trả lời dự phòng. */
  repairAttempts: number;
  /** Ngân sách token (đầu vào + đầu ra) của một phiên chat mỗi ngày. */
  sessionDailyTokens: number;
  /** Số ký tự lịch sử hội thoại tối đa đưa vào ngữ cảnh. */
  historyChars: number;
  /** Ngân sách token của TOÀN HỆ THỐNG mỗi ngày (mọi phiên cộng lại). Vượt thì chat tạm ngưng tới ngày sau. */
  globalDailyTokens: number;
};

export const CHAT_LIMIT_DEFAULTS: ChatLimits = {
  maxToolRounds: 4,
  maxToolCalls: 8,
  maxOutputTokens: 1200,
  timeoutMs: 25_000,
  repairAttempts: 1,
  sessionDailyTokens: 100_000,
  historyChars: 6000,
  globalDailyTokens: 2_000_000,
};

const CHAT_LIMIT_VARS: Record<keyof ChatLimits, [name: string, min: number, max: number]> = {
  maxToolRounds: ['CHAT_MAX_TOOL_ROUNDS', 1, 8],
  maxToolCalls: ['CHAT_MAX_TOOL_CALLS', 1, 20],
  maxOutputTokens: ['CHAT_MAX_OUTPUT_TOKENS', 256, 4000],
  timeoutMs: ['CHAT_TIMEOUT_MS', 1000, 55_000],
  repairAttempts: ['CHAT_REPAIR_ATTEMPTS', 0, 2],
  sessionDailyTokens: ['CHAT_SESSION_DAILY_TOKENS', 1000, 10_000_000],
  historyChars: ['CHAT_HISTORY_CHARS', 500, 40_000],
  globalDailyTokens: ['CHAT_GLOBAL_DAILY_TOKENS', 10_000, 1_000_000_000],
};

export type Env = {
  appEnv: AppEnv;
  appUrl: string | undefined;
  supabaseUrl: string | undefined;
  supabasePublishableKey: string | undefined;
  databaseUrl: string | undefined;
  directUrl: string | undefined;
  visitorTokenPepper: string | undefined;
  /** Nhà cung cấp model chat: "openai" (mặc định), "groq" hoặc "gemini" (có gói miễn phí). undefined khi AI_PROVIDER sai. */
  aiProvider: AiProvider | undefined;
  /** Khóa và model của nhà cung cấp đang chọn: OPENAI_API_KEY / OPENAI_CHAT_MODEL hoặc GROQ_API_KEY / GROQ_CHAT_MODEL. */
  openaiApiKey: string | undefined;
  openaiChatModel: string | undefined;
  /** Groq: model cho bước định dạng JSON (tùy chọn, ví dụ openai/gpt-oss-20b). Trống = dùng GROQ_CHAT_MODEL. */
  groqFormatModel: string | undefined;
  /** undefined khi COMMERCE_MODE có giá trị không hợp lệ. */
  commerceMode: CommerceMode | undefined;
  woocommerceUrl: string | undefined;
  woocommerceConsumerKey: string | undefined;
  woocommerceConsumerSecret: string | undefined;
  offerTtlSeconds: number;
  /** Thời gian chờ tối đa mỗi request tới hệ thống bán hàng. */
  commerceTimeoutMs: number;
  chatLimits: ChatLimits;
  cronSecret: string | undefined;
  retention: Retention;
  /** Cấu hình triển khai sai (ví dụ preview dùng APP_ENV=production): chặn mọi tính năng cần database. */
  deploymentProblem: string | null;
  /** Tên các biến có giá trị không hợp lệ (không chứa giá trị). */
  invalid: string[];
};

export const AI_PROVIDERS = ['openai', 'groq', 'gemini'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

function read(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function isOneOf<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value);
}

/**
 * Đọc cấu hình từ biến môi trường. Không ném lỗi khi thiếu: mỗi tính năng tự báo
 * trạng thái qua getFeatures() để phần còn lại của ứng dụng vẫn chạy.
 * Đọc lại mỗi lần gọi (rẻ) để test có thể thay đổi process.env.
 */
export function getEnv(): Env {
  const invalid: string[] = [];

  const rawAppEnv = read('APP_ENV');
  let appEnv: AppEnv;
  if (rawAppEnv === undefined) {
    // Bản build production không khai báo APP_ENV được coi là production (mức chặt nhất).
    appEnv = process.env.NODE_ENV === 'production' ? 'production' : process.env.NODE_ENV === 'test' ? 'test' : 'local';
  } else if (isOneOf(APP_ENVS, rawAppEnv)) {
    appEnv = rawAppEnv;
  } else {
    invalid.push('APP_ENV');
    appEnv = 'production';
  }

  const rawMode = read('COMMERCE_MODE') ?? 'disabled';
  let commerceMode: CommerceMode | undefined;
  if (isOneOf(COMMERCE_MODES, rawMode)) commerceMode = rawMode;
  else invalid.push('COMMERCE_MODE');

  const rawTtl = read('OFFER_TTL_SECONDS');
  let offerTtlSeconds = DEFAULT_OFFER_TTL_SECONDS;
  if (rawTtl !== undefined) {
    const ttl = Number(rawTtl);
    if (Number.isInteger(ttl) && ttl >= 1 && ttl <= 86_400) offerTtlSeconds = ttl;
    else invalid.push('OFFER_TTL_SECONDS');
  }

  const rawTimeout = read('COMMERCE_TIMEOUT_MS');
  let commerceTimeoutMs = DEFAULT_COMMERCE_TIMEOUT_MS;
  if (rawTimeout !== undefined) {
    const timeout = Number(rawTimeout);
    if (Number.isInteger(timeout) && timeout >= 100 && timeout <= 30_000) commerceTimeoutMs = timeout;
    else invalid.push('COMMERCE_TIMEOUT_MS');
  }

  const chatLimits = { ...CHAT_LIMIT_DEFAULTS };
  for (const [key, [name, min, max]] of Object.entries(CHAT_LIMIT_VARS) as [keyof ChatLimits, [string, number, number]][]) {
    const raw = read(name);
    if (raw === undefined) continue;
    const value = Number(raw);
    if (Number.isInteger(value) && value >= min && value <= max) chatLimits[key] = value;
    else invalid.push(name);
  }

  const rawProvider = read('AI_PROVIDER') ?? 'openai';
  const aiProvider = (AI_PROVIDERS as readonly string[]).includes(rawProvider) ? (rawProvider as AiProvider) : undefined;
  if (!aiProvider) invalid.push('AI_PROVIDER');
  if (aiProvider === 'groq' && read('CHAT_TIMEOUT_MS') === undefined) {
    chatLimits.timeoutMs = 50_000;
  }
  return {
    appEnv,
    appUrl: read('APP_URL'),
    supabaseUrl: read('NEXT_PUBLIC_SUPABASE_URL'),
    supabasePublishableKey: read('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
    databaseUrl: read('DATABASE_URL'),
    directUrl: read('DIRECT_URL'),
    visitorTokenPepper: read('VISITOR_TOKEN_PEPPER'),
    aiProvider,
    openaiApiKey: aiProvider === 'groq' ? read('GROQ_API_KEY') : aiProvider === 'gemini' ? read('GEMINI_API_KEY') : read('OPENAI_API_KEY'),
    groqFormatModel: aiProvider === 'groq' ? (read('GROQ_FORMAT_MODEL') ?? 'openai/gpt-oss-20b') : undefined,
    openaiChatModel: aiProvider === 'groq' ? read('GROQ_CHAT_MODEL') : aiProvider === 'gemini' ? read('GEMINI_CHAT_MODEL') : read('OPENAI_CHAT_MODEL'),
    commerceMode,
    woocommerceUrl: read('WOOCOMMERCE_URL'),
    woocommerceConsumerKey: read('WOOCOMMERCE_CONSUMER_KEY'),
    woocommerceConsumerSecret: read('WOOCOMMERCE_CONSUMER_SECRET'),
    offerTtlSeconds,
    commerceTimeoutMs,
    chatLimits,
    cronSecret: read('CRON_SECRET'),
    retention: readRetention(invalid),
    deploymentProblem: deploymentProblem(appEnv),
    invalid,
  };
}

/** Thời hạn lưu dữ liệu (ngày). null = không tự xóa / ẩn danh. */
export type Retention = { chatDays: number; leadDays: number | null; analyticsDays: number | null };

function readRetention(invalid: string[]): Retention {
  const days = (name: string, fallback: number | null, min: number, max: number): number | null => {
    const raw = read(name);
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (Number.isInteger(value) && value >= min && value <= max) return value;
    invalid.push(name);
    return fallback;
  };
  return {
    chatDays: days('CHAT_RETENTION_DAYS', 30, 1, 3650) ?? 30,
    leadDays: days('LEAD_RETENTION_DAYS', null, 30, 3650),
    analyticsDays: days('ANALYTICS_RETENTION_DAYS', null, 30, 3650),
  };
}

/**
 * Cấu hình triển khai nguy hiểm: deployment preview của Vercel KHÔNG được chạy với APP_ENV=production
 * (tránh preview tự nối database production). Có vấn đề thì mọi tính năng cần database bị tắt (misconfigured).
 */
function deploymentProblem(appEnv: AppEnv): string | null {
  const vercelEnv = process.env.VERCEL_ENV;
  if (vercelEnv === 'preview' && appEnv === 'production') return 'Deployment preview không được dùng APP_ENV=production';
  if (vercelEnv === 'development' && appEnv === 'production') return 'vercel dev không được dùng APP_ENV=production';
  return null;
}

/** Mock chỉ được phép ở local và test. */
export function isMockAllowed(appEnv: AppEnv): boolean {
  return appEnv === 'local' || appEnv === 'test';
}
