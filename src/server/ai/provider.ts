import 'server-only';
import OpenAI from 'openai';
import { getEnv, type AiProvider } from '../config/env';
import { createGeminiProvider } from './gemini';
import { assertFeature } from '../config/features';
import type { FunctionToolDefinition } from './tools';

/**
 * Lớp trừu tượng cho nhà cung cấp model. Orchestrator chỉ biết interface này.
 * Bản cài đặt thật: OpenAI Responses API. Test dùng provider giả (setChatProviderForTests).
 */

export type ModelFunctionCall = { callId: string; name: string; arguments: string };
export type ModelUsage = { inputTokens: number; outputTokens: number };

export type ModelTurnRequest = {
  model: string;
  instructions: string;
  /** Các mục input theo định dạng Responses API (message, function_call, function_call_output...). */
  input: unknown[];
  tools: FunctionToolDefinition[];
  /** "none": không cho gọi công cụ nữa (đã hết vòng), buộc model trả lời. */
  toolChoice: 'auto' | 'none';
  outputSchema: { name: string; schema: Record<string, unknown> };
  maxOutputTokens: number;
  signal: AbortSignal;
};

export type ModelTurnResult = {
  /** Các mục output để nối vào input của lần gọi kế tiếp (đã bỏ mục reasoning, vì store=false). */
  outputItems: unknown[];
  functionCalls: ModelFunctionCall[];
  outputText: string | null;
  refusal: string | null;
  /** Lý do dừng sớm (ví dụ max_output_tokens), nếu có. */
  incompleteReason: string | null;
  usage: ModelUsage | null;
  /** Model ID thực tế nhà cung cấp trả về (có thể là bản cụ thể của alias trong OPENAI_CHAT_MODEL). */
  model?: string | null;
};

export interface ChatModelProvider {
  readonly name: string;
  createTurn(request: ModelTurnRequest): Promise<ModelTurnResult>;
}

/** Lỗi phía nhà cung cấp (HTTP lỗi, mạng). Không chứa khóa API. */
export class ModelProviderError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'ModelProviderError';
  }
}

/** Groq: Responses API tương thích OpenAI, có gói miễn phí (giới hạn tần suất). */
export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

/** Chỉ dẫn cho bước tra cứu của Groq: trả lời nháp bằng văn bản; bước sau mới định dạng JSON. */
export const GROQ_DRAFT_NOTE =
  '\n\nQUY TRÌNH: 1) search_products chỉ để tìm productKey, KHÔNG phải bằng chứng. 2) Trước khi nêu bất kỳ thông tin sản phẩm nào, PHẢI gọi get_product_facts (đặc điểm, thành phần, cách dùng, bảo quản...), get_current_offer (giá, tồn kho) hoặc search_knowledge / get_policy để lấy bằng chứng có evidenceId. 3) Khi đã có bằng chứng, viết câu trả lời cho khách bằng văn bản tiếng Việt bình thường (không JSON, không gọi công cụ nào ngoài danh sách). Cuối câu trả lời ghi một dòng "Nguồn: <các evidenceId đã dùng>; Sản phẩm: <các productKey đã nhắc>" để bước sau định dạng; thiếu bằng chứng thì nói rõ là chưa có thông tin.';

/**
 * Bước tra cứu của Groq: bỏ mục "ĐỊNH DẠNG OUTPUT (JSON theo schema)" (và phần hội thoại mẫu nếu có) khỏi chỉ dẫn,
 * vì gpt-oss thấy yêu cầu JSON sẽ cố "gọi công cụ json" và Groq trả HTTP 400. Bước định dạng vẫn dùng chỉ dẫn đầy đủ.
 */
export function draftInstructions(instructions: string): string {
  const cut = instructions.indexOf('\nĐỊNH DẠNG OUTPUT');
  return (cut >= 0 ? instructions.slice(0, cut) : instructions) + GROQ_DRAFT_NOTE;
}

/**
 * Chỉ dẫn GỌN cho bước định dạng (Groq): chỉ các mục NGUỒN + ĐỊNH DẠNG OUTPUT của chỉ dẫn gốc, không kèm hội thoại mẫu.
 * Cùng với input gọn (câu hỏi + bản nháp), bước này tốn khoảng vài trăm token thay vì gửi lại toàn bộ lịch sử và kết quả
 * công cụ, để một lượt chat nằm trong hạn mức token/phút của gói miễn phí.
 */
export function formatInstructions(instructions: string): string {
  const from = instructions.indexOf('\nNGUỒN');
  const examples = instructions.indexOf('\nHỘI THOẠI MẪU');
  const rules = from >= 0 ? instructions.slice(from, examples > from ? examples : undefined) : instructions;
  return `Bạn định dạng câu trả lời nháp của trợ lý tư vấn HWIN thành JSON đúng schema. Giữ nguyên ý và giọng "mình – bạn"; không thêm thông tin; chỉ dùng evidenceId và productKey có trong bản nháp.
${rules}`;
}

/** Tin nhắn cuối của khách trong input (bỏ các ghi chú hệ thống). */
export function lastCustomerMessage(input: unknown[]): string {
  for (let i = input.length - 1; i >= 0; i--) {
    const m = input[i] as { role?: string; content?: unknown };
    if (m.role === 'user' && typeof m.content === 'string' && !m.content.startsWith('[Hệ thống]')) return m.content;
  }
  return '';
}

/** Trích danh sách mã evidenceId và productKey từ kết quả công cụ trong lượt để bước định dạng không bị sót nguồn. */
function summarizeToolRefs(input: unknown[]): string {
  const eids = new Set<string>();
  const pkeys = new Set<string>();
  for (const item of input) {
    const out = (item as { type?: string; output?: unknown })?.type === 'function_call_output' ? String((item as { output?: unknown }).output ?? '') : '';
    if (!out) continue;
    for (const m of out.matchAll(/"evidenceId"\s*:\s*"([^"]+)"/g)) if (m[1]) eids.add(m[1]);
    for (const m of out.matchAll(/"productKey"\s*:\s*"([^"]+)"/g)) if (m[1]) pkeys.add(m[1]);
  }
  if (!eids.size && !pkeys.size) return '';
  return ` Mã hợp lệ từ công cụ đã gọi: evidenceId=[${[...eids].slice(0, 12).join(', ')}]; productKey=[${[...pkeys].slice(0, 8).join(', ')}].`;
}

/** Chỉ dẫn cho bước định dạng của Groq (không có công cụ, structured output strict). */
export const GROQ_FORMAT_NOTE =
  'Chuyển câu trả lời nháp ngay phía trên thành JSON đúng schema. Giữ nguyên ý; chỉ dùng thông tin, productKey và evidenceId có trong kết quả công cụ ở trên; không thêm thông tin mới.';

/** Bỏ khung ```json ... ``` nếu model lỡ bọc output. */
export function stripJsonFence(text: string | null): string | null {
  if (text === null) return null;
  const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(text);
  return m ? m[1]! : text.trim();
}

/** Thời gian chờ tối đa khi Groq báo 429 (giới hạn token/phút). */
export const GROQ_MAX_WAIT_MS = 25_000;

/** Đọc thời gian chờ từ header retry-after hoặc câu "try again in 4.9s" / "975ms" của Groq. null nếu không rõ. */
export function groqRetryAfterMs(error: unknown): number | null {
  const headers = (error as { headers?: Headers | Record<string, string> }).headers;
  const header = headers instanceof Headers ? headers.get('retry-after') : headers?.['retry-after'];
  if (header && /^\d+(\.\d+)?$/.test(header)) return Math.ceil(Number(header) * 1000) + 250;
  const m = /try again in ([\d.]+)(ms|s)\b/i.exec(error instanceof Error ? error.message : '');
  if (!m) return null;
  return Math.ceil(Number(m[1]) * (m[2] === 's' ? 1000 : 1)) + 250;
}

export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    const t = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

type JsonSchema = { type?: unknown; anyOf?: JsonSchema[]; properties?: Record<string, JsonSchema>; required?: string[] };
const isNullable = (s: JsonSchema | undefined): boolean =>
  !!s && ((Array.isArray(s.type) && s.type.includes('null')) || s.type === 'null' || (s.anyOf ?? []).some((x) => isNullable(x)));

/** Các tham số có thể null của từng công cụ. */
function nullableParams(tools: FunctionToolDefinition[]): Map<string, string[]> {
  return new Map(
    tools.map((t) => {
      const props = (t.parameters as JsonSchema).properties ?? {};
      return [t.name, Object.keys(props).filter((k) => isNullable(props[k]))];
    }),
  );
}

/**
 * Groq kiểm tra đối số công cụ theo `required` và từ chối (HTTP 400) khi model bỏ trường có thể null.
 * Gửi đi: bỏ các trường có thể null khỏi `required`. Nhận về: điền null cho trường đó nếu thiếu,
 * để đối số khớp schema strict của ứng dụng (server vẫn kiểm tra lại bằng Zod như mọi nhà cung cấp).
 */
export function groqTools(tools: FunctionToolDefinition[]) {
  const nullable = nullableParams(tools);
  return tools.map(({ strict: _strict, ...tool }) => {
    const params = tool.parameters as JsonSchema & Record<string, unknown>;
    const skip = nullable.get(tool.name) ?? [];
    return { ...tool, strict: false, parameters: { ...params, required: (params.required ?? []).filter((k) => !skip.includes(k)) } };
  });
}

export function fillNullableArgs(call: ModelFunctionCall, tools: FunctionToolDefinition[]): ModelFunctionCall {
  const keys = nullableParams(tools).get(call.name);
  if (!keys?.length) return call;
  try {
    const args = JSON.parse(call.arguments) as Record<string, unknown>;
    if (!args || typeof args !== 'object' || Array.isArray(args)) return call;
    for (const k of keys) if (!(k in args)) args[k] = null;
    return { ...call, arguments: JSON.stringify(args) };
  } catch {
    return call;
  }
}

type Parsed = Omit<ModelTurnResult, 'usage'> & { usage: ModelUsage | null };

function parseResponse(response: OpenAI.Responses.Response): Parsed {
  const functionCalls: ModelFunctionCall[] = [];
  let outputText: string | null = null;
  let refusal: string | null = null;
  for (const item of response.output) {
    if (item.type === 'function_call') functionCalls.push({ callId: item.call_id, name: item.name, arguments: item.arguments });
    if (item.type === 'message') {
      for (const part of item.content) {
        if (part.type === 'output_text') outputText = (outputText ?? '') + part.text;
        if (part.type === 'refusal') refusal = part.refusal;
      }
    }
  }
  return {
    outputItems: response.output.filter((item) => item.type !== 'reasoning'),
    functionCalls,
    outputText,
    refusal,
    incompleteReason: response.status === 'incomplete' ? (response.incomplete_details?.reason ?? 'incomplete') : null,
    usage: response.usage ? { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens } : null,
    model: typeof response.model === 'string' ? response.model : null,
  };
}

const addUsage = (a: ModelUsage | null, b: ModelUsage | null): ModelUsage | null =>
  a && b ? { inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens } : (a ?? b);

export function createOpenAIProvider(options: { apiKey: string; provider?: AiProvider; fetch?: typeof fetch; formatModel?: string }): ChatModelProvider {
  const groq = options.provider === 'groq';
  // maxRetries: 0 -> không tự thử lại; orchestrator quyết định (có giới hạn).
  const client = new OpenAI({ apiKey: options.apiKey, maxRetries: 0, ...(groq ? { baseURL: GROQ_BASE_URL } : {}), ...(options.fetch ? { fetch: options.fetch } : {}) });

  async function call(body: OpenAI.Responses.ResponseCreateParamsNonStreaming, signal: AbortSignal, waited = false): Promise<Parsed> {
    try {
      return parseResponse(await client.responses.create(body, { signal }));
    } catch (error) {
      if (error instanceof Error && (error.name === 'AbortError' || error.name === 'APIUserAbortError')) throw error;
      const status = typeof (error as { status?: unknown }).status === 'number' ? ((error as { status: number }).status) : null;
      // NGOẠI LỆ có chủ đích với quy tắc "không tự retry" (docs/CHAT.md mục 5b): chỉ Groq, chỉ HTTP 429 (giới hạn token/phút
      // của gói miễn phí), chờ đúng thời gian Groq báo (tối đa GROQ_MAX_WAIT_MS), mỗi lần gọi thử lại tối đa MỘT lần,
      // vẫn trong thời hạn của lượt chat (signal). Lỗi khác không thử lại.
      if (groq && status === 429 && !waited) {
        const ms = groqRetryAfterMs(error);
        if (ms !== null && ms <= GROQ_MAX_WAIT_MS) {
          await abortableSleep(ms, signal);
          return call(body, signal, true);
        }
      }
      // Groq từ chối khi model sinh lệnh gọi công cụ hỏng cú pháp (lỗi ngẫu nhiên của model): thử lại MỘT lần.
      if (groq && status === 400 && !waited && error instanceof Error && /Failed to parse tool call arguments/i.test(error.message)) {
        return call(body, signal, true);
      }
      // Kèm thông báo lỗi của nhà cung cấp (đã cắt ngắn, bỏ chuỗi giống khóa) để chẩn đoán ở log server; không trả cho client.
      const detail = error instanceof Error ? error.message.replace(/(sk-|gsk_)[A-Za-z0-9_-]+/g, '[khóa]').slice(0, 300) : '';
      throw new ModelProviderError(`${groq ? 'Groq' : 'OpenAI'} lỗi${status ? ` HTTP ${status}` : ''}${detail ? `: ${detail}` : ''}`, status);
    }
  }

  const jsonFormat = (request: ModelTurnRequest) =>
    ({ format: { type: 'json_schema', name: request.outputSchema.name, schema: request.outputSchema.schema, strict: true } }) as const;

  return {
    name: groq ? 'groq' : 'openai',
    async createTurn(request) {
      if (!groq) {
        return call(
          {
            model: request.model,
            instructions: request.instructions,
            input: request.input as OpenAI.Responses.ResponseInput,
            tools: request.tools,
            tool_choice: request.toolChoice,
            parallel_tool_calls: true,
            max_output_tokens: request.maxOutputTokens,
            // Không lưu hội thoại ở phía OpenAI.
            store: false,
            text: jsonFormat(request),
          },
          request.signal,
        );
      }

      /*
       * Groq: không có store; structured output không dùng chung được với công cụ, và gpt-oss hay đưa JSON vào
       * "kênh công cụ" khi được yêu cầu JSON. Nên tách hai bước trong MỘT lượt gọi provider:
       *  1) tra cứu: có công cụ, trả lời nháp bằng văn bản;
       *  2) định dạng: KHÔNG có công cụ, structured output strict (Groq hỗ trợ khi không có công cụ).
       * Output vẫn qua ModelOutputSchema + grounding ở server như mọi nhà cung cấp.
       */
      let draft: Parsed | null = null;
      if (request.toolChoice === 'auto') {
        draft = await call(
          {
            model: request.model,
            instructions: draftInstructions(request.instructions),
            input: request.input as OpenAI.Responses.ResponseInput,
            tools: groqTools(request.tools),
            tool_choice: 'auto',
            parallel_tool_calls: true,
            max_output_tokens: request.maxOutputTokens,
            // gpt-oss suy luận ít: bớt token (gói miễn phí giới hạn token/phút) và trả lời nhanh hơn.
            reasoning: { effort: 'low' },
          },
          request.signal,
        );
        if (draft.functionCalls.length) {
          // Điền null cho tham số có thể null mà model bỏ qua (cả lệnh gọi lẫn lịch sử gửi lại).
          const functionCalls = draft.functionCalls.map((c) => fillNullableArgs(c, request.tools));
          const byId = new Map(functionCalls.map((c) => [c.callId, c.arguments]));
          const outputItems = draft.outputItems.map((item) => {
            const it = item as { type?: string; call_id?: string };
            return it.type === 'function_call' && it.call_id && byId.has(it.call_id) ? { ...it, arguments: byId.get(it.call_id) } : item;
          });
          return { ...draft, functionCalls, outputItems };
        }
        if (draft.refusal || draft.incompleteReason || !draft.outputText) return draft;
      }
      // Có bản nháp: chỉ gửi câu hỏi + bản nháp (gọn) kèm danh sách mã bằng chứng đã tra. Không có bản nháp: gửi đủ input.
      const refsHint = summarizeToolRefs(request.input);
      const formatInput = draft
        ? [
            { role: 'user', content: lastCustomerMessage(request.input) },
            { role: 'assistant', content: draft.outputText },
            { role: 'user', content: `[Hệ thống] ${GROQ_FORMAT_NOTE}${refsHint}` },
          ]
        : [...(request.input as unknown[]), { role: 'user', content: `[Hệ thống] ${GROQ_FORMAT_NOTE}${refsHint}` }];
      const formatted = await call(
        {
          // Bước định dạng đơn giản: có thể dùng model nhỏ hơn (GROQ_FORMAT_MODEL), hạn mức token/phút tính riêng từng model.
          model: options.formatModel ?? request.model,
          instructions: draft ? formatInstructions(request.instructions) : request.instructions,
          input: formatInput as OpenAI.Responses.ResponseInput,
          max_output_tokens: request.maxOutputTokens,
          reasoning: { effort: 'low' },
          text: jsonFormat(request),
        },
        request.signal,
      );
      return { ...formatted, outputText: stripJsonFence(formatted.outputText), usage: addUsage(draft?.usage ?? null, formatted.usage) };
    },
  };
}

let providerOverride: ChatModelProvider | undefined;

/** Provider theo cấu hình: AI_PROVIDER (openai | groq) + khóa/model tương ứng, không hardcode model. */
export function getChatProvider(): ChatModelProvider {
  const env = getEnv();
  assertFeature('chat', env);
  if (providerOverride) return providerOverride;
  if (env.aiProvider === 'gemini') return createGeminiProvider({ apiKey: env.openaiApiKey! });
  return createOpenAIProvider({ apiKey: env.openaiApiKey!, provider: env.aiProvider, ...(env.groqFormatModel ? { formatModel: env.groqFormatModel } : {}) });
}

/** Chỉ dùng trong kiểm thử. */
export function setChatProviderForTests(provider: ChatModelProvider | undefined): void {
  if (getEnv().appEnv !== 'test') throw new Error('setChatProviderForTests chỉ dùng khi APP_ENV=test');
  providerOverride = provider;
}
