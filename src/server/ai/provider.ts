import 'server-only';
import OpenAI from 'openai';
import { getEnv } from '../config/env';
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

export function createOpenAIProvider(options: { apiKey: string; fetch?: typeof fetch }): ChatModelProvider {
  // maxRetries: 0 -> không tự thử lại; orchestrator quyết định (có giới hạn).
  const client = new OpenAI({ apiKey: options.apiKey, maxRetries: 0, ...(options.fetch ? { fetch: options.fetch } : {}) });
  return {
    name: 'openai',
    async createTurn(request) {
      let response;
      try {
        response = await client.responses.create(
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
            text: { format: { type: 'json_schema', name: request.outputSchema.name, schema: request.outputSchema.schema, strict: true } },
          },
          { signal: request.signal },
        );
      } catch (error) {
        if (error instanceof Error && (error.name === 'AbortError' || error.name === 'APIUserAbortError')) throw error;
        const status = typeof (error as { status?: unknown }).status === 'number' ? ((error as { status: number }).status) : null;
        throw new ModelProviderError(`OpenAI lỗi${status ? ` HTTP ${status}` : ''}`, status);
      }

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
    },
  };
}

let providerOverride: ChatModelProvider | undefined;

/** Provider theo cấu hình (OPENAI_API_KEY). Model lấy từ OPENAI_CHAT_MODEL, không hardcode. */
export function getChatProvider(): ChatModelProvider {
  const env = getEnv();
  assertFeature('chat', env);
  if (providerOverride) return providerOverride;
  return createOpenAIProvider({ apiKey: env.openaiApiKey! });
}

/** Chỉ dùng trong kiểm thử. */
export function setChatProviderForTests(provider: ChatModelProvider | undefined): void {
  if (getEnv().appEnv !== 'test') throw new Error('setChatProviderForTests chỉ dùng khi APP_ENV=test');
  providerOverride = provider;
}
