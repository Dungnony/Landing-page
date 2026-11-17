import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';

export type RequestContext = { requestId: string; request: Request };

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(context: RequestContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(context, fn);
}

/** requestId của request đang xử lý (dùng cho log và AuditLog). */
export function currentRequestId(): string | null {
  return storage.getStore()?.requestId ?? null;
}
