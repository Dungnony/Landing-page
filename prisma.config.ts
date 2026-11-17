import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma CLI không tự nạp .env ở v7. Nạp .env.local / .env nếu có (Node >= 20.12).
for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

// Migration CHỈ dùng DIRECT_URL: kết nối trực tiếp hoặc session pooler (cổng 5432) bằng role chủ sở hữu (postgres).
// Không lui về DATABASE_URL: đó là role runtime hwin_app, không có quyền DDL, và là pooler chế độ transaction.
// Để trống thì `prisma generate` / `prisma validate` vẫn chạy; `prisma migrate` sẽ báo thiếu URL.
const url = process.env.DIRECT_URL;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  ...(url ? { datasource: { url } } : {}),
});
