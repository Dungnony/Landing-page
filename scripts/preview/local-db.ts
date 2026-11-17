/**
 * Database PREVIEW cục bộ để xem giao diện mà không cần Supabase:
 * PostgreSQL trong tiến trình (PGlite) + toàn bộ migration + dữ liệu nháp thật trong data/ (nhập rồi duyệt, xuất bản tự động).
 *
 *   npm run preview:db            (giữ tiến trình chạy; Ctrl+C để dừng, dữ liệu mất khi dừng)
 *   rồi ở terminal khác: npm run dev với .env.local có
 *     APP_ENV=local
 *     DATABASE_URL=postgresql://postgres@127.0.0.1:54329/postgres
 *     ADMIN_LOCAL_PREVIEW=1   (tùy chọn: đăng nhập /admin bằng preview-admin@ / preview-editor@ / preview-support@example.invalid)
 *
 * Chỉ chạy khi APP_ENV=local. Trang hiển thị nhãn "LOCAL" (EnvBanner). Nội dung tự xuất bản ở đây CHƯA được người duyệt;
 * không dùng cách này cho staging/production (ở đó xuất bản qua API quản trị, xem docs/KNOWLEDGE_PIPELINE.md).
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { createMigratedDatabase } from '../../tests/db/harness';

const PORT = Number(process.env.PREVIEW_DB_PORT ?? 54329);

async function main() {
  if ((process.env.APP_ENV ?? 'local') !== 'local') throw new Error('preview:db chỉ chạy với APP_ENV=local');
  process.env.APP_ENV = 'local';
  process.env.DATABASE_URL = `postgresql://postgres@127.0.0.1:${PORT}/postgres`;

  const db = await createMigratedDatabase();
  // PGlite chỉ có MỘT phiên dùng chung cho mọi kết nối socket: đặt role runtime cho cả phiên,
  // để ứng dụng chạy đúng quyền tối thiểu của hwin_app (RLS, không có quyền chủ sở hữu).
  await db.exec('SET ROLE hwin_app');
  const server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 12 });
  await server.start();

  const { runIngestion } = await import('@/server/ingestion/apply');
  const { parseDraftBundle } = await import('@/server/ingestion/input');
  const { approveProductRevision, publishProductRevision } = await import('@/server/catalog/revisions');
  const { approveKnowledgeVersion, publishKnowledgeVersion } = await import('@/server/knowledge/versions');
  const { getDb } = await import('@/server/db/client');
  const { resolveIssue } = await import('@/server/admin/issues');

  const read = (name: string) => JSON.parse(readFileSync(path.resolve('data', name), 'utf8')) as unknown;
  const bundle = parseDraftBundle({
    sources: read('sources.json'),
    categories: read('categories.draft.json'),
    products: read('products.draft.json'),
    knowledge: read('knowledge.draft.json'),
    assets: read('assets.draft.json'),
    checks: read('checks.auto.json'),
  });
  await runIngestion(bundle, { apply: true });

  const prisma = getDb();
  const staff = await prisma.staffProfile.create({ data: { id: randomUUID(), email: 'preview-admin@example.invalid', displayName: 'Preview ADMIN', role: 'ADMIN', isActive: true } });
  const admin = { staffId: staff.id, email: staff.email, displayName: 'Preview', role: staff.role } as Parameters<typeof approveProductRevision>[0];

  await db.exec(`RESET ROLE; UPDATE app."Category" SET status = 'PUBLISHED', "publishedAt" = now(); SET ROLE hwin_app;`);
  // Cờ chặn phải được đóng kèm ghi chú trước khi xuất bản. Preview đóng tự động và ghi rõ đây là preview, chưa có người duyệt thật.
  for (const i of await prisma.contentIssue.findMany({ where: { status: 'OPEN', blocking: true }, select: { id: true } })) {
    await resolveIssue(admin, i.id, 'Preview cục bộ: tự đóng để xem giao diện, CHƯA được người duyệt kiểm tra.');
  }
  for (const r of await prisma.productRevision.findMany({ select: { id: true } })) {
    await approveProductRevision(admin, r.id);
    await publishProductRevision(admin, r.id);
  }
  for (const v of await prisma.knowledgeVersion.findMany({ select: { id: true } })) {
    await approveKnowledgeVersion(admin, v.id);
    await publishKnowledgeVersion(admin, v.id);
  }
  // Tài khoản preview cho từng vai trò (chỉ dùng với đăng nhập preview cục bộ: ADMIN_LOCAL_PREVIEW=1 + next dev).
  for (const role of ['EDITOR', 'SUPPORT'] as const) {
    await prisma.staffProfile.create({ data: { id: randomUUID(), email: `preview-${role.toLowerCase()}@example.invalid`, displayName: `Preview ${role}`, role, isActive: true } });
  }
  const products = await prisma.product.count();
  console.log(`Preview DB sẵn sàng: ${process.env.DATABASE_URL} (${products} sản phẩm, APP_ENV=local). Ctrl+C để dừng.`);

  const stop = async () => {
    await server.stop();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
