import { AdminKnowledgeCreateSchema, AdminKnowledgeListQuerySchema, AdminKnowledgeListResponseSchema } from '@/lib/admin-contracts';
import { KnowledgeVersionActionResponseSchema } from '@/lib/contracts';
import { createKnowledgeEntry, listKnowledgeAdmin } from '@/server/admin/knowledge';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, queryObject, readJson } from '@/server/http';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'content.read');
  const query = parseInput(AdminKnowledgeListQuerySchema, queryObject(request));
  return ok(AdminKnowledgeListResponseSchema, await listKnowledgeAdmin(staff, query));
});

/** Tạo mục tri thức mới kèm bản nháp #1. */
export const POST = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'content.write');
  assertSameOriginJson(request);
  const body = parseInput(AdminKnowledgeCreateSchema, await readJson(request));
  return ok(KnowledgeVersionActionResponseSchema, await createKnowledgeEntry(staff, body), { status: 201 });
});
