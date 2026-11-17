import 'server-only';
import { PrismaPg } from '@prisma/adapter-pg';
import { attachDatabasePool } from '@vercel/functions';
import pg from 'pg';
import { PrismaClient } from '@/generated/prisma/client';
import { getEnv } from '../config/env';
import { assertFeature } from '../config/features';

/**
 * Cấu hình pool cho serverless (Vercel Fluid compute):
 * - DATABASE_URL trỏ tới Supavisor ở chế độ transaction (cổng 6543), đăng nhập bằng role hwin_app.
 * - Mỗi instance giữ ít kết nối; pooler phía Supabase mới là nơi gộp kết nối thật.
 * - node-postgres dùng prepared statement không tên, tương thích chế độ transaction của pooler.
 * - attachDatabasePool đóng kết nối rảnh trước khi Vercel tạm dừng instance, tránh rò kết nối.
 * Migration KHÔNG chạy ở đây; xem `npm run db:migrate:deploy` và docs/DATABASE.md.
 */
export const POOL_CONFIG = {
  max: 3,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 5_000,
} as const;

type Holder = { __prisma?: PrismaClient; __pool?: pg.Pool };
// Giữ một client duy nhất qua các lần hot-reload ở môi trường dev.
const holder = globalThis as unknown as Holder;

/** Trả Prisma client; ném FEATURE_UNAVAILABLE nếu chưa cấu hình DATABASE_URL. */
export function getDb(): PrismaClient {
  const env = getEnv();
  assertFeature('database', env);
  if (!holder.__prisma) {
    const pool = new pg.Pool({ connectionString: env.databaseUrl, ...POOL_CONFIG });
    attachDatabasePool(pool);
    holder.__pool = pool;
    holder.__prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  }
  return holder.__prisma;
}

/** Chỉ dùng trong kiểm thử: thay client bằng client nối tới database kiểm thử. */
export function setDbClientForTests(client: PrismaClient | undefined): void {
  if (getEnv().appEnv !== 'test') throw new Error('setDbClientForTests chỉ dùng khi APP_ENV=test');
  holder.__prisma = client;
}

export type Db = PrismaClient;
/** Client bên trong prisma.$transaction(async (tx) => ...). */
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
