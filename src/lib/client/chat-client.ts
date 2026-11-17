import { ApiErrorSchema, ChatResponseSchema, ChatSessionResponseSchema, type ChatResponse, type PageContext } from '../contracts';

/**
 * Gọi API chat từ trình duyệt. Không gửi system prompt hay lịch sử: chỉ tin nhắn và trang đang xem.
 * Token phiên nằm trong cookie HttpOnly (trình duyệt tự gửi); ở đây chỉ giữ sessionId.
 * sessionId được giữ trong sessionStorage (mất khi đóng tab). Nội dung hội thoại KHÔNG lưu vào storage.
 */

export type ChatFailure = {
  ok: false;
  kind: 'unauthorized' | 'busy' | 'rate_limited' | 'unavailable' | 'invalid' | 'network' | 'server';
  message: string;
  retryAfterSeconds: number | null;
};
export type ChatResult = { ok: true; response: ChatResponse } | ChatFailure;

const SESSION_KEY = 'hwin_chat_session';

export type SessionStore = {
  get(): string | null;
  set(sessionId: string | null): void;
};

/** sessionStorage có thể bị chặn (chế độ riêng tư, iframe): mọi lỗi đều bị bỏ qua. */
export const browserSessionStore: SessionStore = {
  get() {
    try {
      return window.sessionStorage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
  },
  set(sessionId) {
    try {
      if (sessionId) window.sessionStorage.setItem(SESSION_KEY, sessionId);
      else window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // bỏ qua
    }
  },
};

const MESSAGES: Record<ChatFailure['kind'], string> = {
  unauthorized: 'Phiên trò chuyện đã hết hạn.',
  busy: 'Tin nhắn trước vẫn đang được xử lý.',
  rate_limited: 'Bạn gửi hơi nhanh. Vui lòng thử lại sau ít phút.',
  unavailable: 'Trợ lý tư vấn chưa sẵn sàng. Bạn có thể để lại yêu cầu tư vấn.',
  invalid: 'Tin nhắn không hợp lệ.',
  network: 'Không kết nối được. Kiểm tra mạng rồi thử lại.',
  server: 'Trợ lý tạm thời không phản hồi. Bạn thử lại nhé.',
};

async function failureFrom(response: Response): Promise<ChatFailure> {
  const parsed = ApiErrorSchema.safeParse(await response.json().catch(() => null));
  const code = parsed.success ? parsed.data.error.code : null;
  const retryAfter = Number(response.headers.get('retry-after'));
  const kind: ChatFailure['kind'] =
    response.status === 401
      ? 'unauthorized'
      : response.status === 409 && response.headers.has('retry-after')
        ? 'busy'
        : response.status === 429
          ? 'rate_limited'
          : response.status === 503 || code === 'FEATURE_UNAVAILABLE'
            ? 'unavailable'
            : response.status === 400 || response.status === 409
              ? 'invalid'
              : 'server';
  return { ok: false, kind, message: kind === 'server' && parsed.success ? parsed.data.error.message : MESSAGES[kind], retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null };
}

export type ChatApi = {
  createSession(): Promise<{ ok: true; sessionId: string } | ChatFailure>;
  send(input: { sessionId: string; clientMessageId: string; message: string; pageContext: PageContext }): Promise<ChatResult>;
};

export function createChatApi(fetchImpl: typeof fetch = (...args) => fetch(...args)): ChatApi {
  const post = async (path: string, body?: unknown): Promise<Response | null> => {
    try {
      return await fetchImpl(path, {
        method: 'POST',
        headers: body === undefined ? {} : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
        cache: 'no-store',
      });
    } catch {
      return null;
    }
  };
  return {
    async createSession() {
      const response = await post('/api/chat/sessions');
      if (!response) return { ok: false, kind: 'network', message: MESSAGES.network, retryAfterSeconds: null };
      if (response.status !== 201) return failureFrom(response);
      const parsed = ChatSessionResponseSchema.safeParse(await response.json().catch(() => null));
      return parsed.success ? { ok: true, sessionId: parsed.data.sessionId } : { ok: false, kind: 'server', message: MESSAGES.server, retryAfterSeconds: null };
    },
    async send(input) {
      const response = await post('/api/chat', input);
      if (!response) return { ok: false, kind: 'network', message: MESSAGES.network, retryAfterSeconds: null };
      if (!response.ok) return failureFrom(response);
      const parsed = ChatResponseSchema.safeParse(await response.json().catch(() => null));
      return parsed.success ? { ok: true, response: parsed.data } : { ok: false, kind: 'server', message: MESSAGES.server, retryAfterSeconds: null };
    },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Gửi một tin nhắn, có khôi phục giới hạn:
 * - chưa có phiên / phiên hết hạn (401): tạo phiên mới rồi gửi lại MỘT lần;
 * - lượt đang xử lý (409 + Retry-After): chờ (tối đa 5 giây) rồi gửi lại MỘT lần với cùng clientMessageId
 *   (server trả lại câu trả lời đã có, không gọi AI lần nữa).
 * Không tự thử lại lỗi khác: người dùng bấm "Thử lại" (cùng clientMessageId).
 */
export async function sendMessage(
  api: ChatApi,
  store: SessionStore,
  input: { clientMessageId: string; message: string; pageContext: PageContext },
  wait: (ms: number) => Promise<unknown> = sleep,
): Promise<ChatResult> {
  let sessionId = store.get();
  let recreated = false;
  let waited = false;
  for (;;) {
    if (!sessionId) {
      const created = await api.createSession();
      if (!created.ok) return created;
      sessionId = created.sessionId;
      store.set(sessionId);
      recreated = true;
    }
    const result = await api.send({ sessionId, ...input });
    if (result.ok) return result;
    if (result.kind === 'unauthorized' && !recreated) {
      store.set(null);
      sessionId = null;
      continue;
    }
    if (result.kind === 'busy' && !waited) {
      waited = true;
      await wait(Math.min(5, result.retryAfterSeconds ?? 3) * 1000);
      continue;
    }
    return result;
  }
}
