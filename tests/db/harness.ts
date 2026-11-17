/**
 * Database kiểm thử: PostgreSQL thật (PGlite, chạy trong tiến trình) + toàn bộ migration của dự án.
 *
 * Mô phỏng phần Supabase liên quan tới ranh giới quyền:
 *   - các role anon, authenticated, service_role;
 *   - quyền mặc định Supabase cấp cho các role đó trên schema public;
 *   - bảng _prisma_migrations do Prisma tạo trong public trước khi chạy migration.
 *
 * Prisma kết nối qua socket với `SET ROLE hwin_app`, nên mọi truy vấn của service trong test
 * chạy đúng bằng quyền tối thiểu của role runtime, không phải quyền superuser.
 */
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { PrismaClient } from '@/generated/prisma/client';

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, '../../prisma/migrations');

export const SUPABASE_EMULATION_SQL = `
  CREATE ROLE anon NOLOGIN NOINHERIT;
  CREATE ROLE authenticated NOLOGIN NOINHERIT;
  CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
  CREATE TABLE public._prisma_migrations (id varchar(36) PRIMARY KEY, migration_name varchar(255) NOT NULL);
`;

export async function listMigrations(): Promise<{ name: string; sql: string }[]> {
  const names = (await readdir(MIGRATIONS_DIR, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  return Promise.all(names.map(async (name) => ({ name, sql: await readFile(path.join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8') })));
}

/** PGlite mới, đã mô phỏng Supabase và chạy toàn bộ migration (bằng role chủ sở hữu, như `prisma migrate deploy`). */
export async function createMigratedDatabase(): Promise<PGlite> {
  const db = await PGlite.create();
  await db.exec(SUPABASE_EMULATION_SQL);
  for (const migration of await listMigrations()) {
    try {
      await db.exec(migration.sql);
    } catch (error) {
      throw new Error(`Migration ${migration.name} lỗi: ${(error as Error).message}`);
    }
  }
  return db;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => (typeof address === 'object' && address ? resolve(address.port) : reject(new Error('no port'))));
    });
  });
}

export type TestDatabase = {
  db: PGlite;
  /** Prisma client chạy bằng role hwin_app (quyền tối thiểu của runtime). */
  prisma: PrismaClient;
  /**
   * Chạy SQL trực tiếp với một role (ví dụ 'anon'), rồi trả phiên về hwin_app.
   * 'owner' = role chủ sở hữu (postgres), dùng để dọn dữ liệu hoặc mô phỏng thao tác của quản trị viên database.
   */
  as<T>(role: string, fn: (db: PGlite) => Promise<T>): Promise<T>;
  /** Xóa dữ liệu mọi bảng nghiệp vụ (TRUNCATE bằng role chủ sở hữu). */
  reset(): Promise<void>;
  /**
   * Prisma client MỚI với pool riêng nối vào cùng database (role hwin_app): mô phỏng một instance serverless khác.
   * Nơi gọi tự đóng bằng $disconnect().
   */
  newClient(): Promise<{ prisma: PrismaClient; close(): Promise<void> }>;
  close(): Promise<void>;
};

const RUNTIME_ROLE = 'hwin_app';

export async function startTestDatabase(): Promise<TestDatabase> {
  const db = await createMigratedDatabase();
  const port = await freePort();
  // Adapter Prisma hủy kết nối gặp lỗi SQL rồi mở kết nối mới; cho phép vài kết nối để kết nối mới không bị từ chối
  // trong lúc kết nối cũ đang đóng. PGlite vẫn xếp hàng truy vấn trên một phiên duy nhất.
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 4 });
  await server.start();

  // PGlite chỉ có MỘT phiên dùng chung cho kết nối socket (Prisma) và truy cập trực tiếp,
  // nên pool tối đa 1 kết nối và mọi thao tác đổi role phải trả phiên về hwin_app.
  const pool = new pg.Pool({
    connectionString: `postgresql://postgres@127.0.0.1:${port}/postgres`,
    max: 1,
    // Hook bất đồng bộ của pg-pool: chạy xong mới giao kết nối cho Prisma.
    onConnect: async (client: pg.PoolClient) => {
      await client.query(`SET ROLE ${RUNTIME_ROLE}`);
    },
  } as unknown as pg.PoolConfig);
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  await prisma.$queryRaw`SELECT 1`; // mở kết nối để SET ROLE chạy trước mọi thao tác khác

  const as: TestDatabase['as'] = async (role, fn) => {
    await db.exec(role === 'owner' ? 'RESET ROLE' : `SET ROLE ${role}`);
    try {
      return await fn(db);
    } finally {
      await db.exec(`SET ROLE ${RUNTIME_ROLE}`);
    }
  };

  const newClient = async () => {
    const p = new pg.Pool({
      connectionString: `postgresql://postgres@127.0.0.1:${port}/postgres`,
      max: 1,
      onConnect: async (client: pg.PoolClient) => {
        await client.query(`SET ROLE ${RUNTIME_ROLE}`);
      },
    } as unknown as pg.PoolConfig);
    const c = new PrismaClient({ adapter: new PrismaPg(p) });
    await c.$queryRaw`SELECT 1`;
    return { prisma: c, close: async () => { await c.$disconnect(); await p.end(); } };
  };

  return {
    db,
    prisma,
    as,
    newClient,
    async reset() {
      await as('owner', async (d) => {
        const { rows } = await d.query<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname = 'app'`);
        await d.exec(`TRUNCATE ${rows.map((r) => `app."${r.tablename}"`).join(', ')} CASCADE`);
      });
    },
    async close() {
      await prisma.$disconnect();
      await pool.end();
      await server.stop();
      await db.close();
    },
  };
}
