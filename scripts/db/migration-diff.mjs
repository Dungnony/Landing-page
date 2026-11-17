#!/usr/bin/env node
// So sánh database dựng từ prisma/migrations với prisma/schema.prisma, không cần database ngoài.
// Dựng PostgreSQL trong tiến trình (PGlite), chạy toàn bộ migration, rồi gọi `prisma migrate diff`.
//
//   node scripts/db/migration-diff.mjs           in SQL còn thiếu (dùng để soạn migration mới)
//   node scripts/db/migration-diff.mjs --check   exit 0 nếu khớp, 2 nếu lệch (dùng trong CI)
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const check = process.argv.includes('--check');

// Giống tests/db/harness.ts: các role của Supabase mà migration bảo mật tham chiếu tới.
const SUPABASE_ROLES = `
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
  CREATE TABLE public._prisma_migrations (id varchar(36) PRIMARY KEY, migration_name varchar(255) NOT NULL);`;

const port = await new Promise((resolve, reject) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port: p } = s.address();
    s.close(() => resolve(p));
  });
  s.once('error', reject);
});

const db = await PGlite.create();
await db.exec(SUPABASE_ROLES);
const dir = path.join(ROOT, 'prisma', 'migrations');
for (const name of (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  await db.exec(await readFile(path.join(dir, name, 'migration.sql'), 'utf8'));
}
const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 4 });
await server.start();

// Phải dùng spawn bất đồng bộ: spawnSync chặn vòng lặp sự kiện nên server PGlite trong tiến trình này không trả lời được.
const result = await new Promise((resolve) => {
  const child = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['prisma', 'migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script', ...(check ? ['--exit-code'] : [])],
    { cwd: ROOT, env: { ...process.env, DIRECT_URL: `postgresql://postgres@127.0.0.1:${port}/postgres` }, shell: process.platform === 'win32' },
  );
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d));
  child.stderr.on('data', (d) => (stderr += d));
  child.on('error', (error) => resolve({ status: null, stdout, stderr, error }));
  child.on('close', (status) => resolve({ status, stdout, stderr }));
});
await server.stop();
await db.close();

const sql = result.stdout.replace(/^Loaded Prisma config.*\n/m, '').trim();
if (result.error || (result.status !== 0 && result.status !== 2)) {
  console.error(result.stderr || result.error);
  process.exit(1);
}
if (check) {
  if (result.status === 2) {
    console.error('Migration LỆCH với schema.prisma. SQL còn thiếu:\n' + sql);
    process.exit(2);
  }
  console.log('Migration khớp với schema.prisma.');
} else {
  console.log(sql || '-- Không có khác biệt.');
}
