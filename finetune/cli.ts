/**
 * CLI fine-tuning. Mặc định KHÔNG gọi API và KHÔNG phát sinh chi phí.
 *
 *   npm run ft -- build-seed                       seed từ hội thoại mẫu hư cấu (chỉ để kiểm tra công cụ)
 *   npm run ft -- build-reviewed --results <evals/out/live-…/results.json> --approved <approved.json> --version v1
 *                                                  dựng dataset từ lượt live ĐÃ ĐƯỢC NGƯỜI DUYỆT chấp nhận
 *   npm run ft -- validate <thư mục dataset> [--for-training]
 *   npm run ft -- split <thư mục dataset>          chia train / validation / test theo nhóm, chống gần trùng
 *   npm run ft -- plan <thư mục dataset> --base-model <id> [--price-per-1m <USD>] [--epochs 3]
 *   npm run ft -- submit <thư mục dataset> --base-model <id> --confirm-paid-job
 *                                                  TẠO JOB TRẢ PHÍ: cần OPENAI_API_KEY, dataset đã duyệt, đủ dòng, model còn hạn
 *   npm run ft -- status <job-id>
 *
 * Chọn model sau khi đánh giá: đổi OPENAI_CHAT_MODEL (rollback = đặt lại giá trị cũ). Xem docs/FINE_TUNING_ASSESSMENT.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CONVERSATION_EXAMPLES } from '@/server/chat/prompts/examples';
import { buildCorePrompt } from '@/server/chat/prompts/system';
import { datasetHash, exampleToLine, reviewedToLine, toolsHash, type DatasetManifest, type ReviewedTurn, type TrainingLine } from './lib/format';
import { leakage, splitDataset } from './lib/split';
import { estimateTokens, validateDataset } from './lib/validate';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const flag = (name: string) => args.includes(name);

/**
 * Model cơ sở cho SFT theo tài liệu OpenAI, KIỂM TRA NGÀY 2026-11-17:
 * https://developers.openai.com/api/docs/guides/supervised-fine-tuning
 * - Nền tảng fine-tuning đang ngừng; KHÔNG mở cho người dùng mới; khách cũ đủ điều kiện tạo job tới 2027-01-06.
 * - Model fine-tuned ngừng cùng model gốc. Phải kiểm tra lại tài liệu và tài khoản trước khi dùng.
 */
const BASE_MODELS: Record<string, { shutdown: string }> = {
  'gpt-4.1-2025-04-14': { shutdown: '2027-01-14' },
  'gpt-4.1-mini-2025-04-14': { shutdown: '2027-01-14' },
  'gpt-4.1-nano-2025-04-14': { shutdown: '2026-10-23' },
};
const JOB_CREATION_DEADLINE = '2027-01-06';
const MIN_USEFUL_DAYS = 90;
const MIN_TRAINING_LINES = 100;

function load(dir: string) {
  const lines = readFileSync(path.join(dir, 'all.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as TrainingLine);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as DatasetManifest;
  return { lines, manifest };
}
function save(dir: string, lines: TrainingLine[], manifest: DatasetManifest) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'all.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
}
function report(dir: string, forTraining: boolean) {
  const { lines, manifest } = load(dir);
  const r = validateDataset(lines, manifest, toolsHash(), { forTraining, minLines: forTraining ? MIN_TRAINING_LINES : 10 });
  console.log(`Dataset ${manifest.datasetVersion}: ${r.lines} hội thoại, ~${r.estimatedTokens} token (ước lượng), ${r.errors} lỗi, ${r.warnings} cảnh báo.`);
  for (const i of r.issues) console.log(`  ${i.level === 'error' ? 'LỖI    ' : 'CẢNHBÁO'} dòng ${i.line} [${i.code}] ${i.message}`);
  return { r, lines, manifest };
}
function daysUntil(date: string) {
  return Math.floor((new Date(`${date}T00:00:00Z`).getTime() - Date.now()) / 86_400_000);
}

switch (cmd) {
  case 'build-seed': {
    const lines = CONVERSATION_EXAMPLES.map(exampleToLine);
    const manifest: DatasetManifest = {
      datasetVersion: `seed-v1-${datasetHash(lines)}`,
      createdAt: new Date().toISOString(),
      promptVersion: buildCorePrompt().version,
      toolsHash: toolsHash(),
      lines: CONVERSATION_EXAMPLES.map((e) => ({ id: e.id, group: e.id, source: 'seed-example', reviewedBy: null, reviewedAt: null, note: e.title })),
    };
    const dir = path.join(ROOT, 'finetune/data/seed-v1');
    save(dir, lines, manifest);
    console.log(`Đã tạo ${dir} (${lines.length} hội thoại, sản phẩm hư cấu). KHÔNG dùng để huấn luyện thật.`);
    break;
  }
  case 'build-reviewed': {
    // approved.json: [{ "caseId": "...", "group": "...", "reviewedBy": "...", "reviewedAt": "...", "editedAnswers"?: { "<index lượt>": "câu trả lời đã biên tập" } }]
    const results = JSON.parse(readFileSync(opt('--results')!, 'utf8')) as { results: { id: string; category: string; turns: (ReviewedTurn & { status: number })[] }[] };
    const approved = JSON.parse(readFileSync(opt('--approved')!, 'utf8')) as { caseId: string; group?: string; reviewedBy: string; reviewedAt: string; editedAnswers?: Record<string, string> }[];
    const lines: TrainingLine[] = [];
    const provenance: DatasetManifest['lines'] = [];
    for (const a of approved) {
      const r = results.results.find((x) => x.id === a.caseId);
      if (!r || r.turns.some((t) => t.status !== 200 || !t.response)) {
        console.warn(`Bỏ qua ${a.caseId}: không có trong results hoặc có lượt lỗi.`);
        continue;
      }
      lines.push(reviewedToLine(a.caseId, r.turns.map((t, i) => ({ ...t, editedAnswer: a.editedAnswers?.[String(i)] }))));
      provenance.push({ id: a.caseId, group: a.group ?? r.category, source: 'reviewed-transcript', reviewedBy: a.reviewedBy, reviewedAt: a.reviewedAt });
    }
    const version = opt('--version') ?? 'v1';
    const manifest: DatasetManifest = { datasetVersion: `${version}-${datasetHash(lines)}`, createdAt: new Date().toISOString(), promptVersion: buildCorePrompt().version, toolsHash: toolsHash(), lines: provenance };
    const dir = path.join(ROOT, 'finetune/data', version);
    save(dir, lines, manifest);
    console.log(`Đã tạo ${dir}: ${lines.length} hội thoại đã duyệt. Chạy validate trước khi dùng.`);
    break;
  }
  case 'validate': {
    const { r } = report(args[1]!, flag('--for-training'));
    process.exit(r.errors ? 1 : 0);
    break;
  }
  case 'split': {
    const dir = args[1]!;
    const { lines, manifest } = load(dir);
    const { assignment, moved } = splitDataset(lines, manifest.lines);
    for (const s of ['train', 'validation', 'test'] as const) {
      writeFileSync(path.join(dir, `${s}.jsonl`), lines.filter((_, i) => assignment[i] === s).map((l) => JSON.stringify(l)).join('\n') + '\n');
    }
    const leaks = leakage(lines, assignment);
    writeFileSync(path.join(dir, 'split.json'), JSON.stringify({ assignment: manifest.lines.map((p, i) => ({ id: p.id, group: p.group, split: assignment[i] })), movedNearDuplicates: moved, leaks }, null, 2));
    const count = (s: string) => assignment.filter((x) => x === s).length;
    console.log(`train ${count('train')} / validation ${count('validation')} / test ${count('test')}; chuyển ${moved.length} bản gần trùng về train; rò rỉ còn lại: ${leaks.length}.`);
    process.exit(leaks.length ? 1 : 0);
    break;
  }
  case 'plan': {
    const dir = args[1]!;
    const base = opt('--base-model') ?? '';
    const { r, lines } = report(dir, true);
    const epochs = Number(opt('--epochs') ?? 3);
    const trainTokens = lines.reduce((n, l) => n + estimateTokens(JSON.stringify(l)), 0) * epochs;
    const model = BASE_MODELS[base];
    console.log('\nKẾ HOẠCH (không gọi API):');
    console.log(`  model cơ sở: ${base || '(chưa chọn)'} ${model ? `(ngừng ${model.shutdown}, còn ${daysUntil(model.shutdown)} ngày)` : '(KHÔNG có trong danh sách hỗ trợ đã kiểm tra)'}`);
    console.log(`  hạn tạo job của nền tảng: ${JOB_CREATION_DEADLINE} (còn ${daysUntil(JOB_CREATION_DEADLINE)} ngày); tài khoản mới không dùng được`);
    console.log(`  token huấn luyện ước lượng: ~${trainTokens} (${epochs} epoch). Đây là ước lượng thô; xem số chính xác trên dashboard sau khi tạo job.`);
    if (opt('--price-per-1m')) console.log(`  chi phí ước lượng: ~${((trainTokens / 1e6) * Number(opt('--price-per-1m'))).toFixed(2)} USD (giá lấy từ trang giá hiện hành, do người chạy nhập)`);
    else console.log('  chi phí: nhập --price-per-1m <USD / 1 triệu token huấn luyện> theo trang giá hiện hành của OpenAI; script không lưu sẵn giá.');
    console.log(`  dataset đủ điều kiện huấn luyện: ${r.errors ? 'KHÔNG' : 'có'}`);
    break;
  }
  case 'submit': {
    const dir = args[1]!;
    const base = opt('--base-model') ?? '';
    const model = BASE_MODELS[base];
    const stop = (msg: string) => {
      console.error(`TỪ CHỐI: ${msg}`);
      process.exit(2);
    };
    if (!flag('--confirm-paid-job')) stop('đây là job TRẢ PHÍ; thêm --confirm-paid-job sau khi đã xem `plan`.');
    if (!process.env.OPENAI_API_KEY) stop('thiếu OPENAI_API_KEY (đặt trong môi trường, không dán vào lệnh).');
    if (!model) stop(`model "${base}" không nằm trong danh sách SFT đã kiểm tra (${Object.keys(BASE_MODELS).join(', ')}).`);
    if (daysUntil(JOB_CREATION_DEADLINE) < 0) stop(`đã quá hạn tạo job của nền tảng (${JOB_CREATION_DEADLINE}).`);
    if (daysUntil(model!.shutdown) < MIN_USEFUL_DAYS && !flag('--allow-short-lived')) stop(`model ngừng sau ${daysUntil(model!.shutdown)} ngày (< ${MIN_USEFUL_DAYS}): model fine-tuned sẽ ngừng theo.`);
    const { r, manifest } = report(dir, true);
    if (r.errors) stop('dataset chưa đạt validate --for-training.');
    const OpenAI = (await import('openai')).default;
    const client = new OpenAI({ maxRetries: 0 });
    const upload = async (name: string) => (await client.files.create({ file: (await import('node:fs')).createReadStream(path.join(dir, name)), purpose: 'fine-tune' })).id;
    const training = await upload('train.jsonl');
    const validation = await upload('validation.jsonl');
    const epochs = Number(opt('--epochs') ?? 3);
    const job = await client.fineTuning.jobs.create({
      model: base,
      training_file: training,
      validation_file: validation,
      suffix: `hwin-${manifest.datasetVersion}`.slice(0, 40),
      method: { type: 'supervised', supervised: { hyperparameters: { n_epochs: epochs } } },
    });
    const run = { jobId: job.id, baseModel: base, datasetVersion: manifest.datasetVersion, promptVersion: manifest.promptVersion, toolsHash: manifest.toolsHash, epochs, createdAt: new Date().toISOString() };
    mkdirSync(path.join(ROOT, 'finetune/runs'), { recursive: true });
    writeFileSync(path.join(ROOT, 'finetune/runs', `${job.id}.json`), JSON.stringify(run, null, 2));
    console.log(`Đã tạo job ${job.id}. Ghi tại finetune/runs/${job.id}.json`);
    break;
  }
  case 'status': {
    if (!process.env.OPENAI_API_KEY) {
      console.error('Thiếu OPENAI_API_KEY.');
      process.exit(2);
    }
    const OpenAI = (await import('openai')).default;
    const job = await new OpenAI({ maxRetries: 0 }).fineTuning.jobs.retrieve(args[1]!);
    console.log(JSON.stringify({ id: job.id, status: job.status, model: job.model, fine_tuned_model: job.fine_tuned_model, trained_tokens: job.trained_tokens, error: job.error }, null, 2));
    break;
  }
  default:
    console.error('Lệnh: build-seed | build-reviewed | validate | split | plan | submit | status. Xem đầu file finetune/cli.ts.');
    process.exit(2);
}
