#!/usr/bin/env node
// Sao lưu logic database (schema app + lịch sử migration) bằng pg_dump. Bổ sung cho backup của Supabase (tùy gói).
//
//   BACKUP_DATABASE_URL=<chuỗi kết nối role postgres, session mode 5432> node scripts/ops/backup.mjs --label production
//
// - Cần pg_dump cùng hoặc mới hơn phiên bản PostgreSQL của Supabase (xem Dashboard > Settings > Infrastructure).
// - Chuỗi kết nối đọc từ biến môi trường, KHÔNG truyền trên dòng lệnh, KHÔNG in ra.
// - File chứa dữ liệu cá nhân (yêu cầu tư vấn): lưu ở nơi được mã hóa, giới hạn người truy cập, xóa theo thời hạn lưu.
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

const url = process.env.BACKUP_DATABASE_URL;
const label = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1] : 'manual';
if (!url) {
  console.error('Thiếu BACKUP_DATABASE_URL (đặt trong môi trường, không dán vào lệnh).');
  process.exit(2);
}
const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['pg_dump'], { encoding: 'utf8' });
if (which.status !== 0) {
  console.error('Chưa cài pg_dump (PostgreSQL client). Cài bản trùng phiên bản server rồi chạy lại.');
  process.exit(2);
}
const dir = path.resolve('backups');
mkdirSync(dir, { recursive: true });
const file = path.join(dir, `hwin-${label}-${new Date().toISOString().replace(/[:.]/g, '-')}.dump`);
// Chuỗi kết nối truyền qua biến PGDATABASE (libpq nhận URI ở đây), không đặt trên dòng lệnh (tránh lộ qua danh sách tiến trình).
const res = spawnSync('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', '--schema=app', '--table=public._prisma_migrations', `--file=${file}`], {
  env: { ...process.env, PGDATABASE: url },
  stdio: ['ignore', 'inherit', 'pipe'],
  encoding: 'utf8',
});
if (res.status !== 0) {
  console.error(`pg_dump lỗi (exit ${res.status}). ${String(res.stderr ?? '').replaceAll(url, '<BACKUP_DATABASE_URL>')}`);
  process.exit(1);
}
console.log(`Đã sao lưu: ${file} (${statSync(file).size} byte). Chạy scripts/ops/restore-check.mjs để kiểm tra phục hồi.`);
