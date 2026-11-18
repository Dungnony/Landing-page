/**
 * Chế độ Groq (AI_PROVIDER=groq): kiểm tra request gửi đi và cách đọc output, bằng fetch giả (không gọi mạng).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpenAIProvider, fillNullableArgs, GROQ_BASE_URL, groqRetryAfterMs, groqTools, stripJsonFence } from '@/server/ai/provider';
import { getToolDefinitions } from '@/server/ai/tools';
import { getEnv } from '@/server/config/env';
import { getFeatures } from '@/server/config/features';

function fakeFetch(outputText: string) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(
      JSON.stringify({
        id: 'resp_1',
        object: 'response',
        status: 'completed',
        model: 'openai/gpt-oss-20b',
        output: [{ type: 'message', id: 'm1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: outputText, annotations: [] }] }],
        usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;
  return { fn, calls };
}

const request = () => ({
  model: 'openai/gpt-oss-20b',
  instructions: 'CHỈ DẪN',
  input: [{ role: 'user', content: 'chào' }],
  tools: getToolDefinitions(),
  toolChoice: 'auto' as const,
  outputSchema: { name: 'hwin_answer', schema: { type: 'object', properties: { kind: { type: 'string' } }, required: ['kind'], additionalProperties: false } },
  maxOutputTokens: 500,
  signal: new AbortController().signal,
});

afterEach(() => vi.unstubAllEnvs());

describe('provider Groq', () => {
  it('hai bước: tra cứu (có công cụ, không JSON) rồi định dạng (không công cụ, json_schema strict); không gửi store', async () => {
    const { fn, calls } = fakeFetch('```json\n{"kind":"answer"}\n```');
    const result = await createOpenAIProvider({ apiKey: 'gsk_test', provider: 'groq', fetch: fn }).createTurn(request());
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.url.startsWith(GROQ_BASE_URL))).toBe(true);
    const [draft, format] = calls.map((c) => c.body);
    expect(draft).not.toHaveProperty('store');
    expect(draft).not.toHaveProperty('text');
    expect(String(draft!.instructions)).toContain('CHỈ DẪN');
    expect((draft!.tools as { name: string }[]).map((t) => t.name)).toEqual(getToolDefinitions().map((t) => t.name));
    expect(format).not.toHaveProperty('store');
    expect(format).not.toHaveProperty('tools');
    expect(format).toMatchObject({ text: { format: { type: 'json_schema', name: 'hwin_answer', strict: true } } });
    // Câu trả lời nháp được đưa vào input của bước định dạng.
    expect(JSON.stringify(format!.input)).toContain('kind');
    expect(result.outputText).toBe('{"kind":"answer"}');
    expect(result.usage).toEqual({ inputTokens: 20, outputTokens: 10 });
  });

  it('bước tra cứu trả về lệnh gọi công cụ: không gọi bước định dạng', async () => {
    const calls: unknown[] = [];
    const fn = (async (_u: string | URL | Request, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({ id: 'r', object: 'response', status: 'completed', model: 'm', output: [{ type: 'function_call', id: 'f', call_id: 'c1', name: 'search_products', arguments: '{"query":"chao","categoryKey":null,"limit":null}', status: 'completed' }], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const result = await createOpenAIProvider({ apiKey: 'gsk_test', provider: 'groq', fetch: fn }).createTurn(request());
    expect(calls).toHaveLength(1);
    expect(result.functionCalls.map((c) => c.name)).toEqual(['search_products']);
  });

  it('OpenAI giữ nguyên: store=false và json_schema strict', async () => {
    const { fn, calls } = fakeFetch('{"kind":"answer"}');
    await createOpenAIProvider({ apiKey: 'sk-test', fetch: fn }).createTurn(request());
    expect(calls[0]!.url.startsWith('https://api.openai.com/')).toBe(true);
    expect(calls[0]!.body).toMatchObject({ store: false, text: { format: { type: 'json_schema', strict: true } } });
  });

  it('stripJsonFence', () => {
    expect(stripJsonFence('  {"a":1} ')).toBe('{"a":1}');
    expect(stripJsonFence('```\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripJsonFence(null)).toBeNull();
  });

  it('cấu hình: AI_PROVIDER=groq cần GROQ_API_KEY và GROQ_CHAT_MODEL; giá trị lạ bị từ chối', () => {
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('DATABASE_URL', 'postgresql://x@127.0.0.1:5432/x');
    vi.stubEnv('VISITOR_TOKEN_PEPPER', 'p'.repeat(48));
    vi.stubEnv('AI_PROVIDER', 'groq');
    vi.stubEnv('OPENAI_API_KEY', 'sk-khong-dung');
    vi.stubEnv('OPENAI_CHAT_MODEL', 'khong-dung');
    expect(getFeatures(getEnv()).chat).toMatchObject({ status: 'unconfigured', missing: ['GROQ_API_KEY', 'GROQ_CHAT_MODEL'] });
    vi.stubEnv('GROQ_API_KEY', 'gsk_x');
    vi.stubEnv('GROQ_CHAT_MODEL', 'openai/gpt-oss-20b');
    expect(getFeatures(getEnv()).chat.status).toBe('available');
    expect(getEnv().openaiChatModel).toBe('openai/gpt-oss-20b');
    vi.stubEnv('AI_PROVIDER', 'bard');
    expect(getEnv().invalid).toContain('AI_PROVIDER');
    expect(getFeatures(getEnv()).chat.status).not.toBe('available');
  });
});

describe('Groq 429: chờ đúng thời gian báo, thử lại tối đa một lần', () => {
  it('đọc thời gian chờ từ thông báo lỗi', () => {
    expect(groqRetryAfterMs(new Error('Rate limit reached ... Please try again in 4.9125s.'))).toBe(5163);
    expect(groqRetryAfterMs(new Error('Please try again in 975ms'))).toBe(1225);
    expect(groqRetryAfterMs(new Error('khác'))).toBeNull();
  });

  it('429 rồi thành công: gọi 2 lần; 429 liên tiếp: báo lỗi sau lần thử lại; OpenAI không thử lại', async () => {
    const make = (statuses: number[]) => {
      let i = 0;
      return {
        count: () => i,
        fn: (async () => {
          const status = statuses[Math.min(i++, statuses.length - 1)]!;
          if (status === 429) return new Response(JSON.stringify({ error: { message: 'Rate limit reached. Please try again in 10ms.' } }), { status: 429, headers: { 'content-type': 'application/json' } });
          return new Response(JSON.stringify({ id: 'r', object: 'response', status: 'completed', model: 'm', output: [{ type: 'function_call', id: 'f', call_id: 'c', name: 'search_products', arguments: '{}', status: 'completed' }], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }), { status: 200, headers: { 'content-type': 'application/json' } });
        }) as typeof fetch,
      };
    };
    const ok = make([429, 200]);
    await createOpenAIProvider({ apiKey: 'gsk_t', provider: 'groq', fetch: ok.fn }).createTurn(request());
    expect(ok.count()).toBe(2);
    const bad = make([429, 429, 429]);
    await expect(createOpenAIProvider({ apiKey: 'gsk_t', provider: 'groq', fetch: bad.fn }).createTurn(request())).rejects.toMatchObject({ status: 429 });
    expect(bad.count()).toBe(2);
    const oa = make([429, 200]);
    await expect(createOpenAIProvider({ apiKey: 'sk-t', fetch: oa.fn }).createTurn(request())).rejects.toMatchObject({ status: 429 });
    expect(oa.count()).toBe(1);
  });
});

describe('Groq: tham số có thể null', () => {
  it('không bắt buộc khi gửi; điền null khi model bỏ qua', () => {
    const tools = getToolDefinitions();
    const sk = groqTools(tools).find((t) => t.name === 'search_knowledge')!;
    expect((sk.parameters as { required: string[] }).required).not.toContain('limit');
    const filled = fillNullableArgs({ callId: 'c', name: 'search_knowledge', arguments: JSON.stringify({ query: 'bảo quản' }) }, tools);
    expect(JSON.parse(filled.arguments)).toMatchObject({ query: 'bảo quản', limit: null });
    expect(fillNullableArgs({ callId: 'c', name: 'search_knowledge', arguments: 'không phải json' }, tools).arguments).toBe('không phải json');
  });
});

describe('Groq: model riêng cho bước định dạng', () => {
  it('bước tra cứu dùng model chính, bước định dạng dùng formatModel', async () => {
    const calls: { model: string }[] = [];
    const fn = (async (_u: string | URL | Request, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({ id: 'r', object: 'response', status: 'completed', model: 'm', output: [{ type: 'message', id: 'm1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: '{"kind":"answer"}', annotations: [] }] }], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    await createOpenAIProvider({ apiKey: 'gsk_t', provider: 'groq', fetch: fn, formatModel: 'openai/gpt-oss-20b' }).createTurn({ ...request(), model: 'openai/gpt-oss-120b' });
    expect(calls.map((c) => c.model)).toEqual(['openai/gpt-oss-120b', 'openai/gpt-oss-20b']);
  });
});

describe('Groq: bước định dạng gửi gọn', () => {
  it('chỉ câu hỏi + bản nháp, không gửi lại kết quả công cụ; chỉ dẫn chỉ gồm NGUỒN + ĐỊNH DẠNG OUTPUT', async () => {
    const calls: Record<string, unknown>[] = [];
    const fn = (async (_u: string | URL | Request, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return new Response(
        JSON.stringify({ id: 'r', object: 'response', status: 'completed', model: 'm', output: [{ type: 'message', id: 'm1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Nháp. Nguồn: pf:1; Sản phẩm: a', annotations: [] }] }], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const input = [
      { role: 'user', content: 'chảo có dùng bếp từ?' },
      { type: 'function_call', call_id: 'c1', name: 'get_product_facts', arguments: '{}' },
      { type: 'function_call_output', call_id: 'c1', output: 'KẾT_QUẢ_CÔNG_CỤ_DÀI' },
    ];
    await createOpenAIProvider({ apiKey: 'gsk_t', provider: 'groq', fetch: fn }).createTurn({
      ...request(),
      instructions: 'Bạn là trợ lý.\nKIẾN THỨC\n- ...\nNGUỒN\n- ghi evidenceId\nĐỊNH DẠNG OUTPUT (JSON theo schema)\n- kind ...\n\nHỘI THOẠI MẪU\nví dụ dài',
      input,
    });
    const format = calls[1]!;
    expect(JSON.stringify(format.input)).not.toContain('KẾT_QUẢ_CÔNG_CỤ_DÀI');
    expect(JSON.stringify(format.input)).toContain('chảo có dùng bếp từ?');
    expect(JSON.stringify(format.input)).toContain('Nguồn: pf:1');
    expect(String(format.instructions)).toContain('NGUỒN');
    expect(String(format.instructions)).toContain('ĐỊNH DẠNG OUTPUT');
    expect(String(format.instructions)).not.toContain('KIẾN THỨC');
    expect(String(format.instructions)).not.toContain('HỘI THOẠI MẪU');
  });
});
