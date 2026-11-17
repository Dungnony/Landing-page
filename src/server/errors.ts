import type { ApiErrorCode } from '@/lib/contracts';

export const HTTP_STATUS: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  NOT_IMPLEMENTED: 501,
  UPSTREAM_ERROR: 502,
  FEATURE_UNAVAILABLE: 503,
};

export type ErrorDetail = { path: string; message: string };

type AppErrorOptions = {
  details?: ErrorDetail[];
  feature?: string;
  /** Chỉ ghi log phía server, không trả cho client. */
  logDetail?: string;
  /** Với RATE_LIMITED: số giây nên chờ (header Retry-After). */
  retryAfterSeconds?: number;
};

/** Lỗi có chủ đích, được chuyển thành ApiError ở tầng HTTP. */
export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly details?: ErrorDetail[];
  readonly feature?: string;
  readonly logDetail?: string;
  readonly retryAfterSeconds?: number;

  constructor(code: ApiErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = options.details;
    this.feature = options.feature;
    this.logDetail = options.logDetail;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }

  get status(): number {
    return HTTP_STATUS[this.code];
  }
}

/** Mã lỗi Prisma khi vi phạm ràng buộc unique. */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}
