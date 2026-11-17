import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseDraftBundle, type DraftBundle } from '@/server/ingestion/input';

const DATA = path.resolve(import.meta.dirname, '../../data');
const read = (name: string) => JSON.parse(readFileSync(path.join(DATA, name), 'utf8')) as unknown;

/** Dữ liệu nháp thật do scripts/hwin/collect.mjs thu thập. */
export function loadRealBundle(): DraftBundle {
  return parseDraftBundle({
    sources: read('sources.json'),
    categories: read('categories.draft.json'),
    products: read('products.draft.json'),
    knowledge: read('knowledge.draft.json'),
    assets: read('assets.draft.json'),
    checks: read('checks.auto.json'),
  });
}

/**
 * Nhập dữ liệu thật rồi xuất bản toàn bộ qua service (như admin duyệt). Trả ngữ cảnh admin.
 * Dùng chung cho test truy xuất và test chat.
 */
export async function seedPublishedCatalog(t: import('./harness').TestDatabase) {
  const { connectTestDb, createStaff, staffContext } = await import('./fixtures');
  const { runIngestion } = await import('@/server/ingestion/apply');
  const { approveProductRevision, publishProductRevision } = await import('@/server/catalog/revisions');
  const { approveKnowledgeVersion, publishKnowledgeVersion } = await import('@/server/knowledge/versions');
  const { resolveIssue } = await import('@/server/admin/issues');
  await t.reset();
  connectTestDb(t.prisma);
  const admin = staffContext(await createStaff(t.prisma, 'ADMIN'));
  await runIngestion(loadRealBundle(), { apply: true });
  await t.as('owner', (db) => db.exec(`UPDATE app."Category" SET status = 'PUBLISHED', "publishedAt" = now()`));
  // Cờ mâu thuẫn / cần xác minh chặn xuất bản: Admin đóng kèm ghi chú như quy trình thật.
  for (const i of await t.prisma.contentIssue.findMany({ where: { status: 'OPEN', blocking: true }, select: { id: true } })) {
    await resolveIssue(admin, i.id, 'Đã kiểm tra trong dữ liệu kiểm thử');
  }
  for (const r of await t.prisma.productRevision.findMany({ select: { id: true } })) {
    await approveProductRevision(admin, r.id);
    await publishProductRevision(admin, r.id);
  }
  for (const v of await t.prisma.knowledgeVersion.findMany({ select: { id: true } })) {
    await approveKnowledgeVersion(admin, v.id);
    await publishKnowledgeVersion(admin, v.id);
  }
  return admin;
}
