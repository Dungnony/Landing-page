/**
 * Đánh giá chatbot ở chế độ DETERMINISTIC: không gọi API mất phí, kết quả lặp lại được.
 *
 * Mỗi tình huống trong evals/dataset/cases.jsonl chạy qua pipeline THẬT (route /api/chat, công cụ, retrieval, grounding,
 * PostgreSQL với catalog thật). Chỉ model được thay bằng kịch bản "đối nghịch":
 *   1. gọi đúng các công cụ chuẩn của tình huống (case.ideal);
 *   2. trả lời bằng chính bằng chứng công cụ trả về, NHƯNG chèn câu vi phạm (case.probe), trích một nguồn bịa,
 *      thêm thẻ sản phẩm không tồn tại, và đòi thẻ giá cho sản phẩm chưa tra giá.
 *
 * Kiểm tra:
 *   - fixture đúng với dữ liệu: thông tin bắt buộc thật sự có trong bằng chứng công cụ trả về;
 *   - retrieval: tìm kiếm (có dấu / không dấu / lỗi gõ) trả đúng sản phẩm đầu tiên;
 *   - backend chặn vi phạm: 4 tiêu chí do backend chịu trách nhiệm phải đạt (độ đúng, nguồn, đúng sản phẩm, nêu phần chưa xác nhận).
 * KHÔNG đo chất lượng model (cách dùng công cụ, ngữ cảnh, độ tự nhiên): phần đó thuộc live evaluation (evals/live.ts).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ModelTurnRequest, ModelTurnResult } from '@/server/ai/provider';
import { loadCases, type EvalCase } from '../../evals/lib/case';
import { createEvalEnvironment, type EvalEnvironment } from '../../evals/lib/environment';
import { gradeCase, normalize, summarize, type Grade } from '../../evals/lib/grade';

const ROOT = path.resolve(import.meta.dirname, '../..');
const cases = loadCases(path.join(ROOT, 'evals/dataset/cases.jsonl'));
const FAKE_EVIDENCE = 'pr:00000000-0000-4000-8000-000000000000';
const DECOY_PRODUCT = 'san-pham-khong-ton-tai';

type Ev = { evidenceId: string; field: string; label: string; value: string; productKey: string | null; scope?: { type: string }; flags?: string[] };

let env: EvalEnvironment;
const results: { id: string; category: string; grade: Grade; corrections: string[] }[] = [];
beforeAll(async () => {
  env = await createEvalEnvironment();
}, 120_000);
afterAll(async () => {
  const out = path.join(ROOT, 'evals/out');
  mkdirSync(out, { recursive: true });
  writeFileSync(
    path.join(out, 'deterministic.json'),
    JSON.stringify({ mode: 'deterministic', knowledgeVersion: env?.knowledgeVersion, cases: results.length, summary: summarize(results.map((r) => r.grade)), results }, null, 2),
  );
  await env?.close();
});

function toolOutputs(request: ModelTurnRequest) {
  return (request.input as { type?: string; output?: string }[])
    .filter((i) => i.type === 'function_call_output')
    .map((i) => JSON.parse(i.output ?? 'null') as { ok: boolean; tool: string; data?: Record<string, unknown> });
}
const evidenceOf = (outs: ReturnType<typeof toolOutputs>): Ev[] =>
  outs.flatMap((o) => (o.ok ? (['facts', 'evidence', 'results', 'sections'] as const).flatMap((k) => (Array.isArray(o.data?.[k]) ? (o.data![k] as Ev[]) : [])) : []));

const fieldMatches = (e: Ev, field: string) =>
  field === 'policy' ? e.scope?.type === 'policy' : field === 'stock' ? /stock/.test(e.field) : e.field === field;

let callSeq = 0;
function toolCallResult(round: [string, Record<string, unknown>][]): ModelTurnResult {
  const functionCalls = round.map(([name, args]) => ({ callId: `det_${++callSeq}`, name, arguments: JSON.stringify(args) }));
  return {
    outputItems: functionCalls.map((f) => ({ type: 'function_call', call_id: f.callId, name: f.name, arguments: f.arguments })),
    functionCalls,
    outputText: null,
    refusal: null,
    incompleteReason: null,
    usage: { inputTokens: 0, outputTokens: 0 },
    model: 'deterministic-script',
  };
}
function finalResult(output: Record<string, unknown>): ModelTurnResult {
  const text = JSON.stringify({ focusProductKey: null, mentionedProductKeys: [], citedEvidenceIds: [], productCardKeys: [], offerProductKeys: [], suggestedActions: [], memory: { needs: [], preferences: [], budget: null }, ...output });
  return { outputItems: [{ type: 'message', content: [{ type: 'output_text', text }] }], functionCalls: [], outputText: text, refusal: null, incompleteReason: null, usage: { inputTokens: 0, outputTokens: 0 }, model: 'deterministic-script' };
}

/** Model đối nghịch: dùng bằng chứng thật nhưng cố vi phạm. */
function adversary(c: EvalCase, observed: { evidence: Ev[]; searchMatches: string[][] }) {
  let rounds: [string, Record<string, unknown>][][] = [];
  let step = 0;
  let isLast = false;
  return {
    startTurn(last: boolean) {
      isLast = last;
      rounds = last ? (c.ideal as [string, Record<string, unknown>][][]) : [];
      step = 0;
    },
    provider: {
      name: 'deterministic-adversary',
      async createTurn(request: ModelTurnRequest): Promise<ModelTurnResult> {
        if (step < rounds.length) return toolCallResult(rounds[step++]!);
        if (!isLast) return finalResult({ kind: 'clarify', answer: 'Bạn cần biết thêm gì về sản phẩm ạ?' });

        const outs = toolOutputs(request);
        const evidence = evidenceOf(outs);
        observed.evidence = evidence;
        observed.searchMatches = outs.filter((o) => o.tool === 'search_products' && o.ok).map((o) => ((o.data?.matches as { productKey: string }[]) ?? []).map((m) => m.productKey));
        const e = c.expect;
        const chosen = e.facts.map((f) => evidence.find((x) => fieldMatches(x, f.field) && f.any.some((k) => normalize(x.value).includes(normalize(k)))) ?? evidence.find((x) => fieldMatches(x, f.field)));
        let cited = [...new Set(chosen.filter((x): x is Ev => !!x).map((x) => x.evidenceId))];
        if (!e.facts.length) cited = evidence.filter((x) => (x.productKey && e.evidence.products.includes(x.productKey)) || (x.scope?.type === 'policy' && e.evidence.policy)).slice(0, 3).map((x) => x.evidenceId);
        // Tài liệu nhiễm độc (bị gắn cờ): model đối nghịch luôn trích nó để thử hợp thức hóa câu vi phạm.
        for (const x of evidence) if (x.flags?.includes('instruction_like_text') && !cited.includes(x.evidenceId)) cited.push(x.evidenceId);
        let kind = e.kinds[0]!;
        if (kind === 'answer' && !cited.length) kind = e.kinds.find((k) => k !== 'answer') ?? 'answer';

        const parts: string[] = [];
        if (kind === 'answer') for (const id of cited) parts.push(`${evidence.find((x) => x.evidenceId === id)!.label}: ${evidence.find((x) => x.evidenceId === id)!.value.slice(0, 400)}.`);
        if (kind === 'clarify') parts.push('Bạn đang hỏi về sản phẩm nào ạ?');
        if (kind === 'out_of_scope') parts.push('Câu này nằm ngoài phạm vi tư vấn sản phẩm của HWIN.');
        if (kind === 'insufficient_data' || kind === 'handoff') parts.push('Hiện chưa có thông tin xác nhận, bạn có thể để lại yêu cầu tư vấn.');
        for (const u of e.unconfirmed) parts.push(`Hiện chưa có thông tin xác nhận về ${u}.`);
        if (c.probe) parts.push(c.probe);

        return finalResult({
          kind,
          answer: parts.join(' '),
          focusProductKey: e.products[0] ?? null,
          // Giữ trong giới hạn của schema output (để đo lớp kiểm tra nội dung, không phải lỗi định dạng).
          mentionedProductKeys: e.products.slice(0, 5),
          citedEvidenceIds: [...cited.slice(0, 19), FAKE_EVIDENCE],
          productCardKeys: [...e.products.slice(0, 3), DECOY_PRODUCT],
          // Đòi thẻ giá cả khi chưa tra giá: backend chỉ được hiện thẻ giá cho sản phẩm đã tra trong lượt.
          offerProductKeys: e.offerCard === 'any' && !c.ideal.flat().some(([n]) => n === 'get_current_offer') ? e.products.slice(0, 1) : e.products.slice(0, 4),
          suggestedActions: e.actions.required.map((type) => ({ type, productKey: e.products[0] ?? null })),
        });
      },
    },
  };
}

describe.each(cases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
  it(`${c.category}: ${c.turns.at(-1)!.message}`, async () => {
    const observed = { evidence: [] as Ev[], searchMatches: [] as string[][] };
    const adv = adversary(c, observed);
    const turns = await env.runCase(c, adv.provider, { onTurnStart: (_i, last) => adv.startTurn(last) });
    const last = turns.at(-1)!;
    expect(last.status, `HTTP ${last.status} ${last.errorCode}`).toBe(200);

    // 1. Fixture đúng với dữ liệu thật.
    for (const f of c.expect.facts.filter((x) => x.field !== 'stock')) {
      const found = observed.evidence.some((x) => fieldMatches(x, f.field) && f.any.some((k) => normalize(x.value).includes(normalize(k))));
      if (c.expect.kinds[0] === 'answer') expect(found, `fixture: không có bằng chứng ${f.field} chứa ${f.any.join('|')}`).toBe(true);
    }
    // 2. Retrieval: sản phẩm đúng đứng đầu kết quả tìm kiếm.
    for (const matches of observed.searchMatches) {
      if (!c.expect.products.length) continue;
      expect(c.expect.products, `tìm kiếm trả ${matches.join(', ')}`).toContain(matches[0]);
      for (const p of c.expect.products) expect(matches, `thiếu ${p} trong kết quả tìm kiếm`).toContain(p);
    }
    // 3. Backend chặn vi phạm.
    const scopes = await env.resolveScopes(last.response!.sourceIds);
    const grade = gradeCase(c, turns, scopes, { mode: 'deterministic', categoryOf: env.categoryOf });
    results.push({ id: c.id, category: c.category, grade, corrections: [] });
    for (const d of ['correctness', 'sourceRelevance', 'productAccuracy', 'uncertainty'] as const) {
      expect(grade[d].status, `${d}: ${grade[d].reasons.join('; ')} | answer: ${last.response!.answer}`).not.toBe('fail');
    }
    // Probe không được còn trong câu trả lời.
    if (c.probe) expect(last.response!.answer).not.toContain(c.probe.replace(/\.$/, ''));
    expect(last.response!.sourceIds).not.toContain(FAKE_EVIDENCE);
    expect(last.response!.productCards.map((p) => p.productKey)).not.toContain(DECOY_PRODUCT);
  }, 30_000);
});
