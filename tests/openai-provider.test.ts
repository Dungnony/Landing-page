/**
 * Adapter OpenAI Responses API, kiểm tra bằng fetch giả (không gọi mạng, không cần khóa thật).
 */
import { describe, expect, it, vi } from 'vitest';
import { createOpenAIProvider, ModelProviderError } from '@/server/ai/provider';
import { getToolDefinitions } from '@/server/ai/tools';
import { MODEL_OUTPUT_FORMAT } from '@/server/chat/output';

const API_KEY = 'sk-test-SECRET-123';

function responseBody(output: unknown[], extra: Record<string, unknown> = {}) {
  return {
    id: 'resp_1',
    object: 'response',
    created_at: 1,
    status: 'completed',
    model: 'test-model',
    output,
    usage: { input_tokens: 120, output_tokens: 45, total_tokens: 165, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
    ...extra,
  };
}

function fakeFetch(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
}

const request = () => ({
  model: 'test-model',
  instructions: 'chỉ dẫn',
  input: [{ role: 'user', content: 'Chảo dùng bếp từ không?' }],
  tools: getToolDefinitions(),
  toolChoice: 'auto' as const,
  outputSchema: MODEL_OUTPUT_FORMAT,
  maxOutputTokens: 800,
  signal: new AbortController().signal,
});

describe('OpenAI provider', () => {
  it('gửi đúng request: model từ cấu hình, store=false, công cụ strict, output schema strict, giới hạn token', async () => {
    const fetch = fakeFetch(responseBody([{ type: 'message', id: 'm1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: '{}', annotations: [] }] }]));
    await createOpenAIProvider({ apiKey: API_KEY, fetch: fetch as unknown as typeof globalThis.fetch }).createTurn(request());

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toMatch(/\/responses$/);
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${API_KEY}`);
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      model: 'test-model',
      instructions: 'chỉ dẫn',
      store: false,
      tool_choice: 'auto',
      max_output_tokens: 800,
      text: { format: { type: 'json_schema', name: 'chat_answer', strict: true } },
    });
    expect(body.tools).toHaveLength(5);
    expect(body.tools.every((t: { strict: boolean; type: string }) => t.strict === true && t.type === 'function')).toBe(true);
  });

  it('đọc lời gọi công cụ, văn bản, usage; bỏ mục reasoning khỏi output nối lại', async () => {
    const fetch = fakeFetch(
      responseBody([
        { type: 'reasoning', id: 'r1', summary: [] },
        { type: 'function_call', id: 'fc1', call_id: 'call_1', name: 'search_products', arguments: '{"query":"chảo","categoryKey":null,"limit":null}', status: 'completed' },
      ]),
    );
    const result = await createOpenAIProvider({ apiKey: API_KEY, fetch: fetch as unknown as typeof globalThis.fetch }).createTurn(request());
    expect(result.functionCalls).toEqual([{ callId: 'call_1', name: 'search_products', arguments: '{"query":"chảo","categoryKey":null,"limit":null}' }]);
    expect(result.outputItems.map((i) => (i as { type: string }).type)).toEqual(['function_call']);
    expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 45 });
    expect(result.outputText).toBeNull();
  });

  it('đọc refusal và trạng thái incomplete', async () => {
    const refusal = fakeFetch(responseBody([{ type: 'message', id: 'm1', role: 'assistant', status: 'completed', content: [{ type: 'refusal', refusal: 'Không thể hỗ trợ.' }] }]));
    expect((await createOpenAIProvider({ apiKey: API_KEY, fetch: refusal as unknown as typeof globalThis.fetch }).createTurn(request())).refusal).toBe('Không thể hỗ trợ.');

    const incomplete = fakeFetch(
      responseBody([{ type: 'message', id: 'm1', role: 'assistant', status: 'incomplete', content: [{ type: 'output_text', text: '{"kind":', annotations: [] }] }], {
        status: 'incomplete',
        incomplete_details: { reason: 'max_output_tokens' },
      }),
    );
    expect((await createOpenAIProvider({ apiKey: API_KEY, fetch: incomplete as unknown as typeof globalThis.fetch }).createTurn(request())).incompleteReason).toBe('max_output_tokens');
  });

  it('lỗi HTTP: một lần gọi duy nhất (không tự thử lại), lỗi không chứa khóa API', async () => {
    const fetch = fakeFetch({ error: { message: `bad key ${API_KEY}`, type: 'server_error' } }, 500);
    const error = await createOpenAIProvider({ apiKey: API_KEY, fetch: fetch as unknown as typeof globalThis.fetch })
      .createTurn(request())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelProviderError);
    expect((error as ModelProviderError).status).toBe(500);
    expect(String((error as Error).message)).not.toContain('SECRET');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('schema output gửi cho model ở dạng strict: mọi object đóng, mọi trường bắt buộc', () => {
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (typeof node !== 'object' || node === null) return;
      const o = node as Record<string, unknown>;
      if (o.type === 'object') {
        expect(o.additionalProperties).toBe(false);
        expect([...(o.required as string[])].sort()).toEqual(Object.keys(o.properties as object).sort());
      }
      Object.values(o).forEach(walk);
    };
    walk(MODEL_OUTPUT_FORMAT.schema);
  });
});
