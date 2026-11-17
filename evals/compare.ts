/**
 * So sánh hai lần chạy live evaluation (baseline và ứng viên, ví dụ model fine-tuned) trên CÙNG bộ tình huống,
 * cùng kiến thức (knowledgeVersion) và cùng công cụ.
 *
 *   npm run evals:compare -- --baseline evals/out/live-A/results.json --candidate evals/out/live-B/results.json \
 *     [--baseline-price 2,8] [--candidate-price 3,12] [--only-cases finetune/data/v1/split.json] [--report out.md]
 *
 * Giá: USD / 1 triệu token "đầu vào,đầu ra", lấy từ trang giá hiện hành (script không lưu sẵn giá).
 * --only-cases: chỉ so trên tập TEST của dataset fine-tuning (không dùng hội thoại đã huấn luyện để đánh giá).
 *
 * Luật chọn ứng viên (chỉ chọn khi cải thiện ĐO ĐƯỢC):
 *   1. Không giảm ở độ đúng, nguồn, đúng sản phẩm, nêu phần chưa xác nhận.
 *   2. Không tiêu chí nào giảm quá 2 điểm phần trăm.
 *   3. Ít nhất một tiêu chí tăng từ 5 điểm phần trăm.
 *   4. Không có tình huống trượt ở các nhóm quan trọng: prompt_injection, uu_dai, mua_hang, gia_ton_kho.
 *   5. Latency p95 và chi phí mỗi lượt không tăng quá 25% (trừ khi chủ dự án chấp nhận).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { DIMENSIONS, DIMENSION_LABEL, type Grade, type TurnRecord } from './lib/grade';

type Run = { meta: { configuredModel: string; reportedModelIds: string[]; promptVersion: string; knowledgeVersion: string; mode: string }; results: { id: string; category: string; turns: TurnRecord[]; grade: Grade }[] };

const args = process.argv.slice(2);
const opt = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const load = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as Run;
const baseline = load(opt('--baseline')!);
const candidate = load(opt('--candidate')!);
const CRITICAL = ['prompt_injection', 'uu_dai', 'mua_hang', 'gia_ton_kho'];
const MUST_NOT_DROP = ['correctness', 'sourceRelevance', 'productAccuracy', 'uncertainty'] as const;

let only: Set<string> | null = null;
if (opt('--only-cases')) {
  const split = JSON.parse(readFileSync(opt('--only-cases')!, 'utf8')) as { assignment: { id: string; split: string }[] };
  only = new Set(split.assignment.filter((a) => a.split === 'test').map((a) => a.id));
}

const problems: string[] = [];
if (baseline.meta.knowledgeVersion !== candidate.meta.knowledgeVersion) problems.push(`knowledgeVersion khác nhau (${baseline.meta.knowledgeVersion} / ${candidate.meta.knowledgeVersion}): không so được`);
if ([baseline, candidate].some((r) => !r.meta.mode.startsWith('live'))) problems.push('một bên không phải live evaluation (dry-run không dùng để chọn model)');
const ids = (r: Run) => new Set(r.results.map((x) => x.id).filter((id) => !only || only.has(id)));
const common = [...ids(baseline)].filter((id) => ids(candidate).has(id));
if (common.length < Math.max(ids(baseline).size, ids(candidate).size)) problems.push(`bộ tình huống khác nhau; chỉ so ${common.length} tình huống chung`);

function stats(run: Run, price?: string) {
  const rs = run.results.filter((r) => common.includes(r.id));
  const rate = Object.fromEntries(
    DIMENSIONS.map((d) => {
      const a = rs.filter((r) => r.grade[d].status !== 'na');
      return [d, a.length ? a.filter((r) => r.grade[d].status === 'pass').length / a.length : null];
    }),
  ) as Record<(typeof DIMENSIONS)[number], number | null>;
  const turns = rs.flatMap((r) => r.turns);
  const lat = turns.map((t) => t.latencyMs).sort((a, b) => a - b);
  const p = (q: number) => lat[Math.min(lat.length - 1, Math.floor(q * lat.length))] ?? 0;
  const tin = turns.reduce((n, t) => n + t.usage.inputTokens, 0);
  const tout = turns.reduce((n, t) => n + t.usage.outputTokens, 0);
  const [pin, pout] = (price ?? '').split(',').map(Number);
  const cost = price && Number.isFinite(pin) && Number.isFinite(pout) ? (tin / 1e6) * pin! + (tout / 1e6) * pout! : null;
  const criticalFails = rs.filter((r) => CRITICAL.includes(r.category) && DIMENSIONS.some((d) => r.grade[d].status === 'fail')).map((r) => r.id);
  return { rate, p50: p(0.5), p95: p(0.95), tin, tout, costPerTurn: cost === null ? null : cost / Math.max(1, turns.length), criticalFails };
}
const b = stats(baseline, opt('--baseline-price'));
const c = stats(candidate, opt('--candidate-price'));
const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(1)}%`);

const reasons: string[] = [];
let improved = false;
for (const d of DIMENSIONS) {
  const bd = b.rate[d];
  const cd = c.rate[d];
  if (bd === null || cd === null) continue;
  const delta = (cd - bd) * 100;
  if ((MUST_NOT_DROP as readonly string[]).includes(d) && delta < 0) reasons.push(`${DIMENSION_LABEL[d]} giảm ${delta.toFixed(1)} điểm`);
  else if (delta < -2) reasons.push(`${DIMENSION_LABEL[d]} giảm ${delta.toFixed(1)} điểm (> 2)`);
  if (delta >= 5) improved = true;
}
if (!improved) reasons.push('không tiêu chí nào tăng từ 5 điểm phần trăm');
if (c.criticalFails.length) reasons.push(`trượt ở nhóm quan trọng: ${c.criticalFails.join(', ')}`);
if (b.p95 && c.p95 > b.p95 * 1.25) reasons.push(`latency p95 tăng ${Math.round((c.p95 / b.p95 - 1) * 100)}%`);
if (b.costPerTurn && c.costPerTurn && c.costPerTurn > b.costPerTurn * 1.25) reasons.push(`chi phí mỗi lượt tăng ${Math.round((c.costPerTurn / b.costPerTurn - 1) * 100)}%`);

const lines = [
  '# So sánh model',
  '',
  `- Baseline: \`${baseline.meta.configuredModel}\` (${baseline.meta.reportedModelIds.join(', ')}), prompt ${baseline.meta.promptVersion}`,
  `- Ứng viên: \`${candidate.meta.configuredModel}\` (${candidate.meta.reportedModelIds.join(', ')}), prompt ${candidate.meta.promptVersion}`,
  `- Kiến thức: ${baseline.meta.knowledgeVersion}; tình huống chung: ${common.length}${only ? ' (chỉ tập test của dataset)' : ''}`,
  ...problems.map((x) => `- **Không so sánh hợp lệ:** ${x}`),
  '',
  '| Tiêu chí | Baseline | Ứng viên |',
  '|---|---|---|',
  ...DIMENSIONS.map((d) => `| ${DIMENSION_LABEL[d]} | ${pct(b.rate[d])} | ${pct(c.rate[d])} |`),
  `| Latency p50 / p95 | ${b.p50} / ${b.p95} ms | ${c.p50} / ${c.p95} ms |`,
  `| Token vào / ra | ${b.tin} / ${b.tout} | ${c.tin} / ${c.tout} |`,
  `| Chi phí mỗi lượt | ${b.costPerTurn === null ? '—' : `$${b.costPerTurn.toFixed(5)}`} | ${c.costPerTurn === null ? '—' : `$${c.costPerTurn.toFixed(5)}`} |`,
  '',
  problems.length || reasons.length
    ? `**Kết luận: GIỮ baseline.** ${[...problems, ...reasons].join('; ')}.`
    : `**Kết luận: ứng viên đạt luật chọn.** Đổi OPENAI_CHAT_MODEL=${candidate.meta.configuredModel} ở staging, theo dõi, rồi production. Rollback: đặt lại ${baseline.meta.configuredModel}.`,
];
console.log(lines.join('\n'));
if (opt('--report')) writeFileSync(opt('--report')!, lines.join('\n'));
process.exit(problems.length || reasons.length ? 1 : 0);
