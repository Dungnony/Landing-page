/**
 * Helper dùng chung cho test chat: provider giả có kịch bản và gọi route thật.
 */
import { randomUUID } from 'node:crypto';
import { POST as postChat } from '@/app/api/chat/route';
import { POST as postSession } from '@/app/api/chat/sessions/route';
import { setChatProviderForTests, type ChatModelProvider, type ModelTurnRequest, type ModelTurnResult } from '@/server/ai/provider';
import type { ModelOutput } from '@/server/chat/output';

export const BASE = 'http://localhost:3000';

// ---------- Provider giả ----------

export type Step = (request: ModelTurnRequest) => ModelTurnResult | Promise<ModelTurnResult>;
export const USAGE = { inputTokens: 100, outputTokens: 40 };

export function useProvider(steps: Step[]) {
  const calls: ModelTurnRequest[] = [];
  const provider: ChatModelProvider = {
    name: 'fake',
    async createTurn(request) {
      calls.push({ ...request, input: [...request.input] });
      const step = steps[Math.min(calls.length - 1, steps.length - 1)]!;
      return step(request);
    },
  };
  setChatProviderForTests(provider);
  return calls;
}

let callCounter = 0;
export function toolCalls(...calls: [string, Record<string, unknown> | string][]): ModelTurnResult {
  const functionCalls = calls.map(([name, args]) => ({ callId: `call_${++callCounter}`, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) }));
  return {
    outputItems: functionCalls.map((c) => ({ type: 'function_call', call_id: c.callId, name: c.name, arguments: c.arguments })),
    functionCalls,
    outputText: null,
    refusal: null,
    incompleteReason: null,
    usage: USAGE,
  };
}

export const BASE_OUTPUT: ModelOutput = {
  kind: 'answer',
  answer: '',
  focusProductKey: null,
  mentionedProductKeys: [],
  citedEvidenceIds: [],
  productCardKeys: [],
  offerProductKeys: [],
  suggestedActions: [],
  memory: { needs: [], preferences: [], budget: null },
};

export function final(output: Partial<ModelOutput>): ModelTurnResult {
  const text = JSON.stringify({ ...BASE_OUTPUT, ...output });
  return { outputItems: [{ type: 'message', content: [{ type: 'output_text', text }] }], functionCalls: [], outputText: text, refusal: null, incompleteReason: null, usage: USAGE };
}

/** Kết quả công cụ đã được server đưa vào input của lần gọi model hiện tại. */
export function toolOutputs(request: ModelTurnRequest): { ok: boolean; tool: string; data: Record<string, unknown>; error?: { code: string } }[] {
  return request.input.filter((i) => (i as { type?: string }).type === 'function_call_output').map((i) => JSON.parse((i as { output: string }).output));
}

export function evidenceIdOf(request: ModelTurnRequest, field: string): string {
  for (const out of toolOutputs(request)) {
    const facts = (out.data?.facts ?? out.data?.evidence ?? []) as { evidenceId: string; field: string }[];
    const found = facts.find((f) => f.field === field);
    if (found) return found.evidenceId;
  }
  throw new Error(`không thấy bằng chứng ${field}`);
}

// ---------- Gọi route ----------

export async function newSession(headers: Record<string, string> = {}) {
  const response = await postSession(new Request(`${BASE}/api/chat/sessions`, { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.10', ...headers } }), undefined);
  const setCookie = response.headers.get('set-cookie') ?? '';
  const token = /hwin_chat=([^;]+)/.exec(setCookie)?.[1] ?? '';
  return { response, body: await response.json(), setCookie, token, cookie: `hwin_chat=${token}` };
}

export type ChatBody = { sessionId?: string; clientMessageId?: string; message?: string; pageContext?: unknown; [k: string]: unknown };

export async function chat(session: { body: { sessionId: string }; cookie: string } | null, body: ChatBody, headers: Record<string, string> = {}) {
  const payload = { sessionId: session?.body.sessionId, clientMessageId: randomUUID(), pageContext: { categoryKey: null, productKey: null }, ...body };
  const response = await postChat(
    new Request(`${BASE}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10', ...(session ? { cookie: session.cookie } : {}), ...headers },
      body: JSON.stringify(payload),
    }),
    undefined,
  );
  return { status: response.status, body: await response.json(), headers: response.headers, payload };
}

