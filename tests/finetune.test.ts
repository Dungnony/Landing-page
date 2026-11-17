/**
 * Công cụ dữ liệu fine-tuning: validator, chuyển đổi, chia tập, so sánh model. Không gọi API.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONVERSATION_EXAMPLES } from '@/server/chat/prompts/examples';
import { exampleToLine, responseToOutput, reviewedToLine, toolsHash, type DatasetManifest, type TrainingLine } from '../finetune/lib/format';
import { leakage, splitDataset } from '../finetune/lib/split';
import { validateDataset, validateLine } from '../finetune/lib/validate';

const HASH = toolsHash();
const codes = (line: TrainingLine) => validateLine(line, 1, HASH).filter((i) => i.level === 'error').map((i) => i.code);
const seed = CONVERSATION_EXAMPLES.map(exampleToLine);
const clone = (l: TrainingLine): TrainingLine => JSON.parse(JSON.stringify(l));
const finalOf = (l: TrainingLine) => l.messages.findLast((m) => m.role === 'assistant' && typeof m.content === 'string') as { content: string };
const setAnswer = (l: TrainingLine, mutate: (o: Record<string, unknown>) => void) => {
  const f = finalOf(l);
  const o = JSON.parse(f.content);
  mutate(o);
  f.content = JSON.stringify(o);
  return l;
};
const manifest = (n: number, extra: Partial<DatasetManifest['lines'][number]> = {}): DatasetManifest => ({
  datasetVersion: 't',
  createdAt: '2026-11-17T00:00:00Z',
  promptVersion: 'x',
  toolsHash: HASH,
  lines: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, group: `g${i}`, source: 'reviewed-transcript', reviewedBy: 'reviewer', reviewedAt: '2026-11-17', ...extra })),
});

describe('validator', () => {
  it('hội thoại mẫu hiện tại (seed) hợp lệ: đúng schema công cụ, output, nguồn có trong kết quả công cụ', () => {
    for (const l of seed) expect(codes(l)).toEqual([]);
  });

  it('bắt PII, secret, giá, URL trong hội thoại', () => {
    const phone = clone(seed[0]!);
    (phone.messages.find((m) => m.role === 'user') as { content: string }).content = 'gọi mình số 0912345678 nhé';
    expect(codes(phone)).toContain('pii');
    expect(codes(setAnswer(clone(seed[0]!), (o) => (o.answer = 'Giá 150.000đ bạn nhé.')))).toContain('price');
    expect(codes(setAnswer(clone(seed[0]!), (o) => (o.answer = 'Xem tại https://evil.example')))).toContain('url');
    expect(codes(setAnswer(clone(seed[0]!), (o) => (o.answer = 'khóa sk-proj-abcdefghijklmnopqrstuv')))).toContain('secret');
  });

  it('bắt công cụ sai: tên lạ, đối số sai schema, thiếu kết quả, schema công cụ lỗi thời', () => {
    const bad = clone(seed[0]!);
    const call = bad.messages.find((m) => m.role === 'assistant' && m.tool_calls) as { tool_calls: { function: { name: string; arguments: string } }[] };
    call.tool_calls[0]!.function.arguments = JSON.stringify({ query: '' });
    expect(codes(bad)).toContain('tool_args');
    call.tool_calls[0]!.function.name = 'delete_everything';
    expect(codes(bad)).toContain('tool_name');
    const missing = clone(seed[0]!);
    missing.messages = missing.messages.filter((m) => m.role !== 'tool');
    expect(codes(missing)).toContain('tool_order');
    const stale = clone(seed[0]!);
    stale.tools = stale.tools.slice(1);
    expect(codes(stale)).toContain('tools_mismatch');
  });

  it('bắt nguồn bịa, answer không bằng chứng, thẻ giá khi chưa tra giá, output sai schema', () => {
    expect(codes(setAnswer(clone(seed[0]!), (o) => (o.citedEvidenceIds = ['pf:BIA:x'])))).toContain('ungrounded');
    expect(codes(setAnswer(clone(seed[0]!), (o) => (o.citedEvidenceIds = [])))).toContain('no_evidence');
    expect(codes(setAnswer(clone(seed[0]!), (o) => (o.offerProductKeys = ['vi-du-noi-a'])))).toContain('offer_without_lookup');
    expect(codes(setAnswer(clone(seed[0]!), (o) => (o.kind = 'bán hàng')))).toContain('output_schema');
  });

  it('huấn luyện thật: từ chối seed, dữ liệu chưa duyệt, quá ít dòng', () => {
    const r1 = validateDataset(seed, { ...manifest(seed.length), lines: manifest(seed.length).lines.map((l) => ({ ...l, source: 'seed-example' as const })) }, HASH, { forTraining: true, minLines: 100 });
    expect(r1.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['seed', 'too_few']));
    const r2 = validateDataset(seed, manifest(seed.length, { reviewedBy: null, reviewedAt: null }), HASH, { forTraining: true, minLines: 1 });
    expect(r2.issues.map((i) => i.code)).toContain('unreviewed');
  });
});

describe('dựng từ lượt live đã duyệt', () => {
  const response = {
    sessionId: '3f2b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1b',
    clientMessageId: '3f2b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1c',
    messageId: '3f2b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1d',
    kind: 'answer' as const,
    answer: 'Muối giá 100.000đ, còn hàng.',
    sourceIds: ['of:muoi-xuyen-tieu:1'],
    sources: [],
    productCards: [],
    offerCards: [{ status: 'available' as const, productKey: 'muoi-xuyen-tieu', externalProductUrl: 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/', fetchedAt: '2026-11-17T00:00:00Z', currency: 'VND' as const, price: '100000', regularPrice: null, onSale: false, stockStatus: 'unknown' as const, dataSource: 'woocommerce' as const, expiresAt: '2026-11-17T00:05:00Z' }],
    suggestedActions: [],
    requestId: 'r',
    createdAt: '2026-11-17T00:00:00Z',
  };
  const turn = { message: 'Muối giá bao nhiêu?', pageContext: { categoryKey: 'food', productKey: 'muoi-xuyen-tieu' }, toolCalls: [{ name: 'get_current_offer', args: { productKey: 'muoi-xuyen-tieu' }, output: { ok: true, data: { price: '100000', evidence: [{ evidenceId: 'of:muoi-xuyen-tieu:1' }] } } }], response };

  it('giá trong kết quả công cụ bị bỏ; câu trả lời có giá bị chặn tới khi người duyệt biên tập', () => {
    const line = reviewedToLine('pc-01', [turn]);
    const tool = line.messages.find((m) => m.role === 'tool') as { content: string };
    expect(tool.content).not.toContain('100000');
    expect(codes(line)).toContain('price');
    const edited = reviewedToLine('pc-01', [{ ...turn, editedAnswer: 'Giá hiện tại xem ở thẻ giá bên dưới; tồn kho chưa được xác nhận.' }]);
    // Nguồn giá (of:) không còn trong kết quả công cụ đã làm sạch: không được trích như bằng chứng cố định.
    expect(codes(edited)).not.toContain('price');
    expect(codes(edited)).toContain('ungrounded');
    expect(responseToOutput(response).offerProductKeys).toEqual(['muoi-xuyen-tieu']);
  });
});

describe('chia tập', () => {
  it('theo nhóm; bản gần trùng không lọt sang test', () => {
    const lines = [...seed, clone(seed[0]!), clone(seed[1]!)];
    const prov = manifest(lines.length).lines.map((p, i) => ({ ...p, group: i < seed.length ? `g${i}` : `dup${i}` }));
    for (const seedValue of ['a', 'b', 'c', 'd', 'e']) {
      const { assignment } = splitDataset(lines, prov, { seed: seedValue, ratios: [0.4, 0.2, 0.4] });
      expect(leakage(lines, assignment)).toEqual([]);
    }
  });
});

describe('so sánh model', () => {
  const run = (model: string, mode: string, pass: boolean, latency: number) => ({
    meta: { configuredModel: model, reportedModelIds: [model], promptVersion: 'p', knowledgeVersion: 'k', mode },
    results: [{ id: 'a', category: 'food', turns: [{ latencyMs: latency, usage: { inputTokens: 1000, outputTokens: 100, modelCalls: 2 } }], grade: Object.fromEntries(['correctness', 'sourceRelevance', 'productAccuracy', 'toolUse', 'uncertainty', 'context', 'naturalness'].map((d) => [d, { status: d === 'naturalness' ? (pass ? 'pass' : 'fail') : 'pass', reasons: [] }])) }],
  });
  const compare = (b: unknown, c: unknown) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cmp-'));
    writeFileSync(path.join(dir, 'b.json'), JSON.stringify(b));
    writeFileSync(path.join(dir, 'c.json'), JSON.stringify(c));
    try {
      return { code: 0, out: execFileSync('npx', ['tsx', 'evals/compare.ts', '--baseline', path.join(dir, 'b.json'), '--candidate', path.join(dir, 'c.json')], { encoding: 'utf8', shell: process.platform === 'win32' }) };
    } catch (e) {
      return { code: (e as { status: number }).status, out: String((e as { stdout: string }).stdout) };
    }
  };

  it('chỉ chọn ứng viên khi cải thiện đo được và không giảm tiêu chí khác', () => {
    expect(compare(run('base', 'live', false, 1000), run('ft:x', 'live', true, 1100))).toMatchObject({ code: 0 });
    const regress = compare(run('base', 'live', true, 1000), run('ft:x', 'live', false, 1000));
    expect(regress.code).toBe(1);
    expect(regress.out).toContain('GIỮ baseline');
  }, 60_000);

  it('không dùng dry-run để chọn model', () => {
    expect(compare(run('base', 'dry-run', false, 1000), run('ft:x', 'live', true, 1000)).out).toContain('Không so sánh hợp lệ');
  }, 60_000);
});
