import 'server-only';
import OpenAI from 'openai';
import type { FunctionToolDefinition } from './tools';
import {
  abortableSleep,
  draftInstructions,
  fillNullableArgs,
  GROQ_FORMAT_NOTE,
  ModelProviderError,
  stripJsonFence,
  type ChatModelProvider,
  type ModelFunctionCall,
  type ModelTurnRequest,
  type ModelTurnResult,
  type ModelUsage,
} from './provider';

/**
 * Gemini qua lớp tương thích OpenAI (CHỈ Chat Completions, không có Responses API).
 * Adapter chuyển input dạng Responses của orchestrator <-> Chat Completions, và trả outputItems dạng Responses
 * để lịch sử gửi lại giữ nguyên định dạng chung.
 * Lệnh gọi công cụ giữ `extra_content` (thought_signature của Gemini 3) để gửi lại đúng nguyên văn ở lần gọi sau.
 * Hai bước như Groq: (1) tra cứu có công cụ, trả lời nháp; (2) định dạng KHÔNG có công cụ, response_format json_schema.
 * Output vẫn qua ModelOutputSchema + grounding ở server.
 */
export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';
/** Chờ tối đa khi Gemini báo 429/503 (quá tải tạm thời) trước khi gọi lại MỘT lần. */
export const GEMINI_RETRY_WAIT_MS = 2_000;

type Msg = OpenAI.Chat.Completions.ChatCompletionMessageParam;
type ResponsesItem = {
  type?: string;
  role?: string;
  content?: unknown;
  call_id?: string;
  name?: string;
  arguments?: string;
  output?: string;
  extra_content?: unknown;
};

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (p && typeof p === 'object' && 'text' in p ? String((p as { text: unknown }).text) : '')).join('');
  return '';
}

/** Input dạng Responses -> messages Chat Completions. Các function_call liền nhau gộp vào một tin assistant. */
export function toChatMessages(instructions: string, input: unknown[]): Msg[] {
  const out: Msg[] = [{ role: 'system', content: instructions }];
  let pendingCalls: OpenAI.Chat.Completions.ChatCompletionMessageToolCall[] = [];
  const flush = () => {
    if (pendingCalls.length) out.push({ role: 'assistant', content: null, tool_calls: pendingCalls });
    pendingCalls = [];
  };
  for (const raw of input) {
    const item = raw as ResponsesItem;
    if (item.type === 'function_call') {
      pendingCalls.push({
        id: item.call_id!,
        type: 'function',
        function: { name: item.name!, arguments: item.arguments ?? '{}' },
        ...(item.extra_content ? { extra_content: item.extra_content } : {}),
      } as OpenAI.Chat.Completions.ChatCompletionMessageToolCall);
      continue;
    }
    flush();
    if (item.type === 'function_call_output') {
      out.push({ role: 'tool', tool_call_id: item.call_id!, content: item.output ?? '' });
    } else if (item.type === 'message' || item.role) {
      const role = item.role === 'assistant' ? 'assistant' : item.role === 'developer' || item.role === 'system' ? 'system' : 'user';
      const text = textOf(item.content);
      if (role === 'assistant') out.push({ role: 'assistant', content: text });
      else if (role === 'system') out.push({ role: 'system', content: text });
      else out.push({ role: 'user', content: text });
    }
  }
  flush();
  return out;
}

export function toChatTools(tools: FunctionToolDefinition[]): OpenAI.Chat.Completions.ChatCompletionTool[] {
  return tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
}

const usageOf = (u: OpenAI.Completions.CompletionUsage | undefined): ModelUsage | null => (u ? { inputTokens: u.prompt_tokens, outputTokens: u.completion_tokens } : null);
const addUsage = (a: ModelUsage | null, b: ModelUsage | null): ModelUsage | null =>
  a && b ? { inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens } : (a ?? b);

export function createGeminiProvider(options: { apiKey: string; fetch?: typeof fetch }): ChatModelProvider {
  const client = new OpenAI({ apiKey: options.apiKey, baseURL: GEMINI_BASE_URL, maxRetries: 0, ...(options.fetch ? { fetch: options.fetch } : {}) });

  async function complete(body: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming, signal: AbortSignal, retried = false): Promise<OpenAI.Chat.Completions.ChatCompletion> {
    try {
      const res = await client.chat.completions.create(body, { signal });
      // Lớp tương thích đôi khi bọc phản hồi trong mảng.
      return (Array.isArray(res) ? res[0] : res) as OpenAI.Chat.Completions.ChatCompletion;
    } catch (error) {
      if (error instanceof Error && (error.name === 'AbortError' || error.name === 'APIUserAbortError')) throw error;
      const status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : null;
      // Ngoại lệ hẹp như Groq (docs/CHAT.md 5b): 429 / 503 quá tải tạm thời -> chờ ngắn, gọi lại MỘT lần.
      if (!retried && (status === 429 || status === 503)) {
        await abortableSleep(GEMINI_RETRY_WAIT_MS, signal);
        return complete(body, signal, true);
      }
      const detail = error instanceof Error ? error.message.replace(/(AIza|AQ\.)[A-Za-z0-9_.-]+/g, '[khóa]').slice(0, 300) : '';
      throw new ModelProviderError(`Gemini lỗi${status ? ` HTTP ${status}` : ''}${detail ? `: ${detail}` : ''}`, status);
    }
  }

  return {
    name: 'gemini',
    async createTurn(request: ModelTurnRequest): Promise<ModelTurnResult> {
      let draftUsage: ModelUsage | null = null;
      let draftText: string | null = null;
      if (request.toolChoice === 'auto') {
        const res = await complete(
          {
            model: request.model,
            messages: toChatMessages(draftInstructions(request.instructions), request.input),
            tools: toChatTools(request.tools),
            tool_choice: 'auto',
            max_tokens: request.maxOutputTokens,
            reasoning_effort: 'low',
          },
          request.signal,
        );
        draftUsage = usageOf(res.usage);
        const choice = res.choices?.[0];
        const msg = choice?.message;
        const calls = (msg?.tool_calls ?? []).filter((c): c is OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall => c.type === 'function');
        if (calls.length) {
          const functionCalls: ModelFunctionCall[] = calls.map((c) => fillNullableArgs({ callId: c.id, name: c.function.name, arguments: c.function.arguments || '{}' }, request.tools));
          const outputItems = calls.map((c, i) => ({
            type: 'function_call',
            call_id: c.id,
            name: c.function.name,
            arguments: functionCalls[i]!.arguments,
            ...((c as { extra_content?: unknown }).extra_content ? { extra_content: (c as { extra_content?: unknown }).extra_content } : {}),
          }));
          return { outputItems, functionCalls, outputText: null, refusal: null, incompleteReason: null, usage: draftUsage, model: res.model ?? null };
        }
        if (choice?.finish_reason === 'length') return { outputItems: [], functionCalls: [], outputText: null, refusal: null, incompleteReason: 'max_output_tokens', usage: draftUsage, model: res.model ?? null };
        draftText = msg?.content ?? null;
        if (!draftText) return { outputItems: [], functionCalls: [], outputText: null, refusal: msg?.refusal ?? null, incompleteReason: null, usage: draftUsage, model: res.model ?? null };
      }

      const input = [...request.input, ...(draftText ? [{ role: 'assistant', content: draftText }] : []), { role: 'user', content: `[Hệ thống] ${GROQ_FORMAT_NOTE}` }];
      const res = await complete(
        {
          model: request.model,
          messages: toChatMessages(request.instructions, input),
          max_tokens: request.maxOutputTokens,
          reasoning_effort: 'low',
          response_format: { type: 'json_schema', json_schema: { name: request.outputSchema.name, schema: request.outputSchema.schema, strict: true } },
        },
        request.signal,
      );
      const choice = res.choices?.[0];
      const text = stripJsonFence(choice?.message?.content ?? null);
      return {
        outputItems: text ? [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }] : [],
        functionCalls: [],
        outputText: text,
        refusal: choice?.message?.refusal ?? null,
        incompleteReason: choice?.finish_reason === 'length' ? 'max_output_tokens' : null,
        usage: addUsage(draftUsage, usageOf(res.usage)),
        model: res.model ?? null,
      };
    },
  };
}
