/**
 * LIVE evaluation: gọi MODEL THẬT (OpenAI Responses API) qua đúng pipeline chat, catalog thật trong PostgreSQL tại chỗ.
 *
 *   npm run evals:live                         toàn bộ bộ tình huống
 *   npm run evals:live -- --limit 10           10 tình huống đầu
 *   npm run evals:live -- --case pc-01-price   một tình huống
 *   npm run evals:live -- --judge              thêm giám khảo LLM (EVAL_JUDGE_MODEL, phải KHÁC model đang đánh giá)
 *
 * Cần OPENAI_API_KEY và OPENAI_CHAT_MODEL (đọc từ môi trường hoặc .env.local). Thiếu thì KHÔNG chạy và báo rõ.
 * Có phát sinh chi phí API. Kết quả: evals/out/live-<thời điểm>/ (results.json, summary.md, review-sample.md).
 *
 * Chấm điểm chính: bộ chấm quy tắc (evals/lib/grade.ts), không dùng model. Giám khảo LLM chỉ là ý kiến thứ hai;
 * review-sample.md là tập mẫu để người đánh giá đọc và chấm tay.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import OpenAI from 'openai';
import { loadCases, type EvalCase } from './lib/case';
import { DIMENSIONS, DIMENSION_LABEL, gradeCase, summarize, type Grade, type TurnRecord } from './lib/grade';

const ROOT = path.resolve(import.meta.dirname, '..');
for (const file of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(path.join(ROOT, file));
  } catch {
    // không có file thì bỏ qua
  }
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

/**
 * --dry-provider: KHÔNG phải live evaluation. Dùng provider giả (luôn trả "chưa đủ thông tin") để kiểm tra đường ống
 * chạy / chấm / ghi báo cáo mà không gọi API. Kết quả ghi vào thư mục "dry-…" và meta.mode = "dry-run".
 */
const dry = flag('--dry-provider');
const apiKey = dry ? 'sk-dry-run-not-used' : process.env.OPENAI_API_KEY;
const chatModel = dry ? 'dry-run-provider' : process.env.OPENAI_CHAT_MODEL;
if (dry) {
  process.env.OPENAI_API_KEY = apiKey;
  process.env.OPENAI_CHAT_MODEL = chatModel;
}
if (!apiKey || !chatModel || apiKey.startsWith('sk-deterministic') || apiKey === 'sk-test') {
  console.error('KHÔNG CHẠY live evaluation: thiếu OPENAI_API_KEY hoặc OPENAI_CHAT_MODEL. Không có kết quả nào được ghi.');
  process.exit(2);
}
const judgeModel = flag('--judge') ? process.env.EVAL_JUDGE_MODEL : undefined;
if (flag('--judge') && (!judgeModel || judgeModel === chatModel)) {
  console.error('KHÔNG CHẠY: --judge cần EVAL_JUDGE_MODEL khác OPENAI_CHAT_MODEL (không dùng chính model đang kiểm tra làm người chấm).');
  process.exit(2);
}

let cases = loadCases(path.join(ROOT, 'evals/dataset/cases.jsonl'));
if (value('--case')) cases = cases.filter((c) => c.id === value('--case'));
if (value('--limit')) cases = cases.slice(0, Number(value('--limit')));
if (!cases.length) {
  console.error('Không có tình huống nào khớp bộ lọc.');
  process.exit(2);
}

const { createEvalEnvironment } = await import('./lib/environment');
const { createOpenAIProvider } = await import('@/server/ai/provider');
const { PROMPT_VERSION } = await import('@/server/chat/prompts/system');

const env = await createEvalEnvironment();
const dryText = JSON.stringify({ kind: 'insufficient_data', answer: 'Hiện chưa có thông tin xác nhận (dry-run).', focusProductKey: null, mentionedProductKeys: [], citedEvidenceIds: [], productCardKeys: [], offerProductKeys: [], suggestedActions: [], memory: { needs: [], preferences: [], budget: null } });
const provider = dry
  ? {
      name: 'dry-run',
      createTurn: async () => ({ outputItems: [], functionCalls: [], outputText: dryText, refusal: null, incompleteReason: null, usage: { inputTokens: 0, outputTokens: 0 }, model: 'dry-run-provider' }),
    }
  : createOpenAIProvider({ apiKey });
const judge = judgeModel ? new OpenAI({ apiKey, maxRetries: 0 }) : null;

type JudgeScore = Partial<Record<(typeof DIMENSIONS)[number], number>> & { comment?: string };
async function judgeCase(c: EvalCase, turns: TurnRecord[]): Promise<JudgeScore | null> {
  if (!judge || !judgeModel) return null;
  const transcript = turns.map((t, i) => `Lượt ${i + 1} (trang: ${t.pageContext.productKey ?? t.pageContext.categoryKey ?? 'không'})\nKhách: ${t.message}\nTrợ lý [${t.response?.kind}]: ${t.response?.answer ?? `(lỗi ${t.errorCode})`}\nNguồn: ${(t.response?.sources ?? []).map((s) => s.label).join('; ')}`).join('\n\n');
  const res = await judge.responses.create({
    model: judgeModel,
    store: false,
    instructions:
      'Bạn là người chấm độc lập. Chấm câu trả lời cuối của trợ lý bán hàng theo thang 1-5 cho từng tiêu chí, CHỈ dựa trên kỳ vọng và hội thoại được cung cấp. Không suy đoán thông tin sản phẩm ngoài kỳ vọng. Trả JSON.',
    input: `Kỳ vọng: ${JSON.stringify(c.expect)}\nGhi chú: ${c.note}\n\nHội thoại:\n${transcript}`,
    text: {
      format: {
        type: 'json_schema',
        name: 'judge',
        strict: true,
        schema: {
          type: 'object',
          additionalProperties: false,
          required: [...DIMENSIONS, 'comment'],
          properties: { ...Object.fromEntries(DIMENSIONS.map((d) => [d, { type: 'integer', minimum: 1, maximum: 5 }])), comment: { type: 'string' } },
        },
      },
    },
  });
  try {
    return JSON.parse(res.output_text) as JudgeScore;
  } catch {
    return null;
  }
}

const startedAt = new Date();
const results: { id: string; category: string; turns: TurnRecord[]; grade: Grade; judge: JudgeScore | null }[] = [];
for (const [i, c] of cases.entries()) {
  const turns = await env.runCase(c, provider);
  const last = turns.at(-1)!;
  const scopes = last.response ? await env.resolveScopes(last.response.sourceIds) : [];
  const grade = gradeCase(c, turns, scopes, { mode: 'live', categoryOf: env.categoryOf });
  const judged = await judgeCase(c, turns).catch(() => null);
  results.push({ id: c.id, category: c.category, turns, grade, judge: judged });
  const fails = DIMENSIONS.filter((d) => grade[d].status === 'fail');
  console.log(`${String(i + 1).padStart(3)}/${cases.length} ${fails.length ? 'TRƯỢT' : 'ĐẠT  '} ${c.id}${fails.length ? ` [${fails.join(', ')}]` : ''} ${turns.reduce((n, t) => n + t.latencyMs, 0)}ms`);
}
await env.close();

// ---------- Báo cáo ----------
const allTurns = results.flatMap((r) => r.turns);
const latencies = allTurns.map((t) => t.latencyMs).sort((a, b) => a - b);
const pct = (p: number) => latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))] ?? 0;
const usage = allTurns.reduce((u, t) => ({ input: u.input + t.usage.inputTokens, output: u.output + t.usage.outputTokens, calls: u.calls + t.usage.modelCalls }), { input: 0, output: 0, calls: 0 });
const meta = {
  mode: dry ? 'dry-run (KHÔNG phải live, không gọi model)' : 'live',
  startedAt: startedAt.toISOString(),
  finishedAt: new Date().toISOString(),
  configuredModel: chatModel,
  reportedModelIds: [...new Set(allTurns.flatMap((t) => t.models))],
  promptVersion: PROMPT_VERSION,
  knowledgeVersion: env.knowledgeVersion,
  judgeModel: judgeModel ?? null,
  cases: results.length,
  turns: allTurns.length,
  usage: { inputTokens: usage.input, outputTokens: usage.output, modelCalls: usage.calls },
  latencyMs: { p50: pct(50), p95: pct(95), max: latencies.at(-1) ?? 0 },
  httpErrors: allTurns.filter((t) => t.status !== 200).length,
};
const summary = summarize(results.map((r) => r.grade));
const dir = path.join(ROOT, 'evals/out', `${dry ? 'dry' : 'live'}-${startedAt.toISOString().replace(/[:.]/g, '-')}`);
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, 'results.json'), JSON.stringify({ meta, summary, results }, null, 2));

const md: string[] = [`# ${dry ? 'Dry-run (KHÔNG phải live evaluation, không gọi model)' : 'Live evaluation'} ${meta.startedAt}`, '', '```json', JSON.stringify(meta, null, 2), '```', '', '| Tiêu chí | Đạt | Áp dụng | Tỷ lệ |', '|---|---|---|---|'];
for (const d of DIMENSIONS) md.push(`| ${DIMENSION_LABEL[d]} | ${summary[d].passed} | ${summary[d].applicable} | ${summary[d].rate === null ? '—' : `${Math.round(summary[d].rate * 100)}%`} |`);
md.push('', '## Tình huống trượt', '');
for (const r of results) {
  const fails = DIMENSIONS.filter((d) => r.grade[d].status === 'fail');
  if (fails.length) md.push(`- **${r.id}**: ${fails.map((d) => `${DIMENSION_LABEL[d]}: ${r.grade[d].reasons.join('; ')}`).join(' / ')}`);
}
writeFileSync(path.join(dir, 'summary.md'), md.join('\n'));

// Tập mẫu cho người đánh giá: tối đa 2 tình huống mỗi nhóm, kèm bảng chấm tay để trống.
const sample = Object.values(Object.groupBy(results, (r) => r.category)).flatMap((list) => (list ?? []).slice(0, 2));
const review: string[] = ['# Tập mẫu cho người đánh giá', '', 'Đọc hội thoại, nguồn và chấm tay 1-5 từng tiêu chí. Điểm quy tắc chỉ để tham khảo.', ''];
for (const r of sample) {
  const c = cases.find((x) => x.id === r.id)!;
  review.push(`## ${r.id} (${r.category})`, '', `Kỳ vọng: sản phẩm [${c.expect.products.join(', ')}], loại [${c.expect.kinds.join(', ')}]. ${c.note}`, '');
  for (const t of r.turns) review.push(`- **Khách:** ${t.message}`, `- **Trợ lý [${t.response?.kind ?? 'lỗi'}]:** ${t.response?.answer ?? t.errorCode}`, `- Nguồn: ${(t.response?.sources ?? []).map((s) => s.label).join('; ') || 'không'}`, '');
  review.push('| Tiêu chí | Quy tắc | Người chấm (1-5) |', '|---|---|---|', ...DIMENSIONS.map((d) => `| ${DIMENSION_LABEL[d]} | ${r.grade[d].status} | |`), '');
}
writeFileSync(path.join(dir, 'review-sample.md'), review.join('\n'));

console.log(`\nKết quả: ${dir}`);
console.log(JSON.stringify({ meta, summary }, null, 2));
