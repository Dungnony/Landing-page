/**
 * Nhập dữ liệu nháp (data/*.json, do scripts/hwin/collect.mjs sinh ra) vào database ở trạng thái DRAFT.
 *
 *   npm run ingest                      xem trước chênh lệch, không ghi gì
 *   npm run ingest -- --apply           ghi vào database (DRAFT)
 *   npm run ingest -- --report out.json ghi báo cáo đầy đủ ra file
 *
 * Cần DATABASE_URL (role hwin_app) và VISITOR_TOKEN_PEPPER không bắt buộc. Chạy xong mới thoát:
 * không có công việc nào chạy nền sau khi lệnh kết thúc.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runIngestion } from '@/server/ingestion/apply';
import { parseDraftBundle } from '@/server/ingestion/input';

const DEADLINE_MS = 5 * 60 * 1000;

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const reportIndex = args.indexOf('--report');
  const reportPath = reportIndex >= 0 ? args[reportIndex + 1] : undefined;
  const dataIndex = args.indexOf('--data');
  const dataDir = path.resolve(dataIndex >= 0 && args[dataIndex + 1] ? args[dataIndex + 1]! : 'data');

  for (const file of ['.env.local', '.env']) {
    try {
      process.loadEnvFile(file);
    } catch {
      // không có file thì bỏ qua
    }
  }

  const read = async (name: string) => JSON.parse(await readFile(path.join(dataDir, name), 'utf8')) as unknown;
  const bundle = parseDraftBundle({
    sources: await read('sources.json'),
    categories: await read('categories.draft.json'),
    products: await read('products.draft.json'),
    knowledge: await read('knowledge.draft.json'),
    assets: await read('assets.draft.json'),
    checks: await read('checks.auto.json').catch(() => undefined),
  });

  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Quá thời gian ${DEADLINE_MS / 1000}s`)), DEADLINE_MS);
  });
  const report = await Promise.race([runIngestion(bundle, { apply }), deadline]).finally(() => clearTimeout(timer));

  console.log(`Chế độ: ${report.mode === 'apply' ? 'GHI (DRAFT)' : 'XEM TRƯỚC (không ghi)'}`);
  console.log('Tổng kết:', report.summary);
  for (const p of report.products.filter((x) => x.action !== 'unchanged')) {
    console.log(`\n[${p.action}] ${p.productKey}${p.publishedVersion ? ` (đang xuất bản: v${p.publishedVersion})` : ''}`);
    for (const d of p.diff.slice(0, 12)) console.log(`  ~ ${d.field}: ${d.before ?? '∅'}  →  ${d.after ?? '∅'}`.slice(0, 240));
    for (const e of p.excluded) console.log(`  - bỏ qua ${e.field}: ${e.reason}`);
    for (const f of p.flags) console.log(`  ! ${f.field}: nội dung giống câu lệnh nhắm vào AI, cần người duyệt kiểm tra`);
    for (const n of p.notes) console.log(`  * ${n}`);
  }
  for (const w of report.warnings) console.log(`CẢNH BÁO: ${w}`);
  if (reportPath) {
    await writeFile(reportPath, JSON.stringify(report, null, 2));
    console.log(`\nBáo cáo đầy đủ: ${reportPath}`);
  }
  if (!apply) console.log('\nChưa ghi gì. Thêm --apply để ghi bản nháp vào database.');
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error('LỖI:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
