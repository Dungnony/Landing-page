#!/usr/bin/env node
// Kiểm tra phục hồi: khôi phục một file backup vào database TẠM rồi so số dòng / migration với nguồn.
//
//   RESTORE_DATABASE_URL=<database tạm, rỗng>  [SOURCE_DATABASE_URL=<database gốc để so>] \
//     node scripts/ops/restore-check.mjs --file backups/hwin-production-....dump
//
// AN TOÀN: từ chối chạy nếu RESTORE_DATABASE_URL trùng host + database với SOURCE_DATABASE_URL hoặc với DATABASE_URL / DIRECT_URL
// trong môi trường (không bao giờ khôi phục đè lên database đang dùng). Database tạm nên là project Supabase riêng
// (ví dụ project "restore-drill") hoặc PostgreSQL cục bộ, cùng phiên bản lớn.
import { spawnSync } from 'node:child_process';
import pg from 'pg';

const file = process.argv.includes('--file') ? process.argv[process.argv.indexOf('--file') + 1] : null;
const target = process.env.RESTORE_DATABASE_URL;
const source = process.env.SOURCE_DATABASE_URL;
if (!file || !target) {
  console.error('Dùng: RESTORE_DATABASE_URL=… node scripts/ops/restore-check.mjs --file <backup.dump>');
  process.exit(2);
}
const id = (u) => {
  try {
    const x = new URL(u);
    return `${x.hostname}${x.pathname}${decodeURIComponent(x.username).split('.')[1] ?? ''}`;
  } catch {
    return null;
  }
};
for (const other of [source, process.env.DATABASE_URL, process.env.DIRECT_URL].filter(Boolean)) {
  if (id(other) === id(target)) {
    console.error('TỪ CHỐI: RESTORE_DATABASE_URL trỏ tới database đang dùng. Chỉ khôi phục vào database tạm.');
    process.exit(2);
  }
}
const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['pg_restore'], { encoding: 'utf8' });
if (which.status !== 0) {
  console.error('Chưa cài pg_restore (PostgreSQL client).');
  process.exit(2);
}

// Database tạm cần sẵn các role mà migration tham chiếu (hwin_app, anon, authenticated, service_role).
const client = new pg.Client({ connectionString: target });
await client.connect();
await client.query(`DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hwin_app') THEN CREATE ROLE hwin_app NOLOGIN NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;`);
await client.end();

const started = Date.now();
const res = spawnSync('pg_restore', ['--no-owner', '--exit-on-error', file], { env: { ...process.env, PGDATABASE: target }, stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8' });
if (res.status !== 0) {
  console.error(`pg_restore lỗi: ${String(res.stderr ?? '').replaceAll(target, '<RESTORE_DATABASE_URL>')}`);
  process.exit(1);
}
const seconds = Math.round((Date.now() - started) / 1000);

const TABLES = ['Category', 'Product', 'ProductRevision', 'KnowledgeEntry', 'KnowledgeVersion', 'Lead', 'LeadNote', 'StaffProfile', 'AuditLog', 'ContentIssue', 'SourceSnapshot'];
async function counts(url) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const out = {};
  for (const t of TABLES) out[t] = Number((await c.query(`SELECT count(*) FROM app."${t}"`)).rows[0].count);
  out._migrations = (await c.query(`SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL ORDER BY 1`)).rows.map((r) => r.migration_name);
  await c.end();
  return out;
}
const restored = await counts(target);
console.log(`Khôi phục xong trong ${seconds}s. Số dòng:`, JSON.stringify(restored, null, 2));
if (source) {
  const original = await counts(source);
  const diff = TABLES.filter((t) => restored[t] !== original[t]);
  const migOk = JSON.stringify(restored._migrations) === JSON.stringify(original._migrations);
  console.log(diff.length || !migOk ? `KHÁC NGUỒN: ${diff.join(', ')} ${migOk ? '' : '(lịch sử migration khác)'} — có thể do dữ liệu mới phát sinh sau thời điểm backup.` : 'Khớp nguồn: số dòng và lịch sử migration giống nhau.');
}
