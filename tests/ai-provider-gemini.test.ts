/**
 * Adapter Gemini (AI_PROVIDER=gemini): chuyển đổi Responses <-> Chat Completions, giữ thought_signature,
 * hai bước tra cứu / định dạng. Dùng fetch giả, không gọi mạng.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGeminiProvider, GEMINI_BASE_URL, toChatMessages } from '@/server/ai/gemini';
import { getToolDefinitions } from '@/server/ai/tools';
import { getEnv } from '@/server/config/env';
import { getFeatures } from '@/server/config/features';

type Reply = { message: Record<string, unknown>; finish?: string } | { status: number; error: string };
function fakeFetch(replies: Reply[]) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  let i = 0;
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    const r = replies[Math.min(i++, replies.length - 1)]!;
    if ('status' in r) return new Response(JSON.stringify({ error: { message: r.error } }), { status: r.status, headers: { 'content-type': 'application/json' } });
    return new Response(
      JSON.stringify({ id: 'c', object: 'chat.completion', created: 1, model: 'gemini-x', choices: [{ index: 0, finish_reason: r.finish ?? 'stop', message: { role: 'assistant', ...r.message } }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;
  return { fn, calls };
}

const request = (input: unknown[] = [{ role: 'user', content: 'chào' }]) => ({
  model: 'gemini-x',
  instructions: 'CHỈ DẪN\nĐỊNH DẠNG OUTPUT (JSON theo schema)\n- kind ...',
  input,
  tools: getToolDefinitions(),
  toolChoice: 'auto' as const,
  outputSchema: { name: 'hwin_answer', schema: { type: 'object', properties: { kind: { type: 'string' } }, required: ['kind'], additionalProperties: false } },
  maxOutputTokens: 500,
  signal: new AbortController().signal,
});

afterEach(() => vi.unstubAllEnvs());

describe('adapter Gemini', () => {
  it('lệnh gọi công cụ: trả function_call dạng Responses, giữ extra_content, điền null cho tham số bỏ trống', async () => {
    const sig = { google: { thought_signature: 'SIG' } };
    const { fn, calls } = fakeFetch([{ message: { content: null, tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'search_knowledge', arguments: '{"query":"bảo quản"}' }, extra_content: sig }] }, finish: 'tool_calls' }]);
    const r = await createGeminiProvider({ apiKey: 'k', fetch: fn }).createTurn(request());
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url.startsWith(GEMINI_BASE_URL)).toBe(true);
    // Bước tra cứu: có công cụ, chỉ dẫn bỏ mục ĐỊNH DẠNG OUTPUT, không response_format.
    expect(calls[0]!.body).not.toHaveProperty('response_format');
    expect((calls[0]!.body.tools as unknown[]).length).toBe(getToolDefinitions().length);
    const system = (calls[0]!.body.messages as { role: string; content: string }[])[0]!;
    expect(system.content).toContain('CHỈ DẪN');
    expect(system.content).not.toContain('ĐỊNH DẠNG OUTPUT');
    expect(r.functionCalls[0]).toMatchObject({ callId: 'call_1', name: 'search_knowledge' });
    expect(JSON.parse(r.functionCalls[0]!.arguments)).toMatchObject({ query: 'bảo quản', limit: null });
    expect(r.outputItems[0]).toMatchObject({ type: 'function_call', call_id: 'call_1', extra_content: sig });
  });

  it('lịch sử gửi lại: function_call + output -> tin assistant tool_calls (giữ extra_content) + tin tool', () => {
    const msgs = toChatMessages('SYS', [
      { role: 'user', content: 'hỏi' },
      { type: 'function_call', call_id: 'a', name: 'get_policy', arguments: '{}', extra_content: { google: { thought_signature: 'S' } } },
      { type: 'function_call', call_id: 'b', name: 'get_policy', arguments: '{}' },
      { type: 'function_call_output', call_id: 'a', output: '{"ok":true}' },
      { type: 'function_call_output', call_id: 'b', output: '{"ok":true}' },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'nháp' }] },
      { role: 'developer', content: 'sửa lại' },
    ]);
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool', 'tool', 'assistant', 'system']);
    const calls = (msgs[2] as { tool_calls: { id: string; extra_content?: unknown }[] }).tool_calls;
    expect(calls.map((c) => c.id)).toEqual(['a', 'b']);
    expect(calls[0]!.extra_content).toEqual({ google: { thought_signature: 'S' } });
  });

  it('trả lời nháp -> bước định dạng không công cụ, json_schema strict; 503 thì gọi lại một lần', async () => {
    const { fn, calls } = fakeFetch([{ message: { content: 'Chảo dùng được bếp từ.' } }, { status: 503, error: 'high demand' }, { message: { content: '```json\n{"kind":"answer"}\n```' } }]);
    const r = await createGeminiProvider({ apiKey: 'k', fetch: fn }).createTurn(request());
    expect(calls).toHaveLength(3);
    const format = calls[2]!.body;
    expect(format).not.toHaveProperty('tools');
    expect(format).toMatchObject({ response_format: { type: 'json_schema', json_schema: { name: 'hwin_answer', strict: true } } });
    expect(JSON.stringify(format.messages)).toContain('Chảo dùng được bếp từ.');
    expect(r.outputText).toBe('{"kind":"answer"}');
    expect(r.usage).toEqual({ inputTokens: 20, outputTokens: 10 });
  });

  it('lỗi khác 429/503 không gọi lại; không lộ khóa trong thông báo', async () => {
    const { fn, calls } = fakeFetch([{ status: 400, error: 'bad key AQ.secretvalue123' }]);
    await expect(createGeminiProvider({ apiKey: 'k', fetch: fn }).createTurn(request())).rejects.toMatchObject({ status: 400, message: expect.not.stringContaining('secretvalue') });
    expect(calls).toHaveLength(1);
  });

  it('cấu hình: AI_PROVIDER=gemini cần GEMINI_API_KEY và GEMINI_CHAT_MODEL', () => {
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('DATABASE_URL', 'postgresql://x@127.0.0.1:5432/x');
    vi.stubEnv('VISITOR_TOKEN_PEPPER', 'p'.repeat(48));
    vi.stubEnv('AI_PROVIDER', 'gemini');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('GEMINI_CHAT_MODEL', '');
    expect(getFeatures(getEnv()).chat).toMatchObject({ status: 'unconfigured', missing: ['GEMINI_API_KEY', 'GEMINI_CHAT_MODEL'] });
    vi.stubEnv('GEMINI_API_KEY', 'k');
    vi.stubEnv('GEMINI_CHAT_MODEL', 'gemini-x');
    expect(getFeatures(getEnv()).chat.status).toBe('available');
  });
});
