import 'server-only';
import type { z } from 'zod';
import { vi as viLocale } from 'zod/locales';
import type { ApiError } from '@/lib/contracts';
import { getEnv } from './config/env';
import { AppError } from './errors';
import { runWithRequestContext } from './request-context';

const MAX_JSON_BODY_BYTES = 16 * 1024;
const vietnamese = viLocale();

function finalize(response: Response, requestId: string): Response {
  const { appEnv } = getEnv();
  response.headers.set('x-request-id', requestId);
  // Mặc định không cache ở đâu cả. Chỉ endpoint công khai tự đặt cache công khai (src/server/public-cache.ts).
  if (!response.headers.has('cache-control')) response.headers.set('cache-control', 'private, no-store');
  // Response có Set-Cookie (phiên chat, đăng nhập preview) KHÔNG BAO GIỜ được cache công khai, dù handler đặt gì.
  if (response.headers.has('set-cookie')) response.headers.set('cache-control', 'private, no-store');
  if (appEnv !== 'production') {
    // Môi trường thử: gắn nhãn và không cho máy tìm kiếm lập chỉ mục.
    response.headers.set('x-app-env', appEnv);
    response.headers.set('x-robots-tag', 'noindex, nofollow');
  }
  return response;
}

/** Mã lỗi ngắn (không chứa chuỗi kết nối hay mật khẩu). */
function errorCode(error: unknown): string {
  const e = error as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.code ?? e?.cause?.code;
  return typeof code === 'string' ? code.slice(0, 40) : 'unknown';
}

/** Lỗi do không kết nối / mất kết nối database (khác lỗi SQL hay lỗi lập trình). */
export function isDatabaseUnavailable(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const e = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof e.code === 'string' && ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNRESET', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'P1001', 'P1002', 'P1008', 'P1017', 'P2024', '57P01', '57P03', '53300'].includes(e.code)) return true;
    if (typeof e.message === 'string' && /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET|EHOSTUNREACH|ENETUNREACH|Connection terminated|timeout exceeded when trying to connect|Can't reach database server|too many clients/i.test(e.message)) return true;
    current = e.cause;
  }
  return false;
}

function errorResponse(error: unknown, requestId: string): Response {
  let appError: AppError;
  if (error instanceof AppError) {
    appError = error;
    if (error.status >= 500) {
      console.warn(`[api] ${error.code} requestId=${requestId} feature=${error.feature ?? '-'} ${error.logDetail ?? ''}`.trim());
    }
  } else if (isDatabaseUnavailable(error)) {
    // Sự cố hạ tầng (không kết nối được database): 503 để giám sát phân biệt với lỗi lập trình. Không lộ chi tiết kết nối.
    console.error(JSON.stringify({ event: 'ops.alert', code: 'database_unavailable', requestId, detail: errorCode(error) }));
    appError = new AppError('FEATURE_UNAVAILABLE', 'Hệ thống đang bận. Vui lòng thử lại sau.', { feature: 'database' });
  } else {
    // Lỗi không lường trước: ghi log đầy đủ ở server, trả thông báo chung cho client.
    console.error(`[api] INTERNAL_ERROR requestId=${requestId}`, error);
    appError = new AppError('INTERNAL_ERROR', 'Đã xảy ra lỗi. Vui lòng thử lại sau.');
  }
  const body: ApiError = {
    error: {
      code: appError.code,
      message: appError.message,
      requestId,
      ...(appError.details ? { details: appError.details } : {}),
      ...(appError.feature ? { feature: appError.feature } : {}),
    },
  };
  const response = Response.json(body, { status: appError.status });
  if (appError.retryAfterSeconds) response.headers.set('retry-after', String(appError.retryAfterSeconds));
  return response;
}

/** Bọc Route Handler: gắn requestId, header chung và chuyển mọi lỗi thành ApiError. */
export function apiRoute<Context = unknown>(handler: (request: Request, context: Context) => Promise<Response>) {
  return async (request: Request, context: Context): Promise<Response> => {
    const requestId = crypto.randomUUID();
    return runWithRequestContext({ requestId, request }, async () => {
      try {
        return finalize(await handler(request, context), requestId);
      } catch (error) {
        return finalize(errorResponse(error, requestId), requestId);
      }
    });
  };
}

/** Trả JSON đã được kiểm tra theo contract. Dữ liệu sai contract là lỗi server (500), không phải lỗi của client. */
export function ok<Schema extends z.ZodType>(schema: Schema, data: z.input<Schema>, init?: ResponseInit): Response {
  return Response.json(schema.parse(data), init);
}

/** Kiểm tra dữ liệu đầu vào; sai thì ném VALIDATION_ERROR kèm chi tiết từng trường. */
export function parseInput<Schema extends z.ZodType>(schema: Schema, input: unknown): z.output<Schema> {
  // Thông báo lỗi mặc định bằng tiếng Việt, chỉ áp dụng cho lần kiểm tra này (không đổi cấu hình Zod toàn cục).
  const result = schema.safeParse(input, { error: vietnamese.localeError });
  if (result.success) return result.data;
  throw new AppError('VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', {
    details: result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  });
}

/** Query string -> object; bỏ qua tham số rỗng (ví dụ `?category=&query=`). */
export function queryObject(request: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of new URL(request.url).searchParams) {
    if (value !== '') out[key] = value;
  }
  return out;
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_JSON_BODY_BYTES) {
    throw new AppError('VALIDATION_ERROR', 'Nội dung gửi lên quá lớn.');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Nội dung gửi lên phải là JSON hợp lệ.');
  }
}

/**
 * Chống CSRF cho request ghi dùng cookie: phải là JSON (form HTML không gửi được JSON mà không qua CORS),
 * và nếu trình duyệt gửi Origin thì Origin phải trùng site (APP_URL hoặc chính URL của request).
 */
export function assertSameOriginJson(request: Request): void {
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    throw new AppError('VALIDATION_ERROR', 'Nội dung gửi lên phải là JSON.', { details: [{ path: 'content-type', message: 'Cần application/json' }] });
  }
  const origin = request.headers.get('origin');
  if (!origin) return;
  const allowed = new Set([new URL(request.url).origin]);
  const appUrl = getEnv().appUrl;
  if (appUrl) {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // APP_URL sai định dạng: chỉ chấp nhận origin của chính request
    }
  }
  if (!allowed.has(origin)) throw new AppError('FORBIDDEN', 'Yêu cầu không hợp lệ.', { logDetail: `origin lạ: ${origin}` });
}

/** Token trong header `Authorization: Bearer <token>`, hoặc null nếu không có. */
export function optionalBearerToken(request: Request): string | null {
  return /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? null;
}

/** Lấy token bắt buộc từ header `Authorization: Bearer <token>`. */
export function bearerToken(request: Request): string {
  const token = optionalBearerToken(request);
  if (!token) throw new AppError('UNAUTHORIZED', 'Thiếu hoặc sai visitor token.');
  return token;
}
