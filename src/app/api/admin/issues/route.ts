import { AdminIssueCreateSchema, AdminIssueListQuerySchema, AdminIssueListResponseSchema, AdminIssueSchema } from '@/lib/admin-contracts';
import { createIssue, listIssues } from '@/server/admin/issues';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, queryObject, readJson } from '@/server/http';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'content.read');
  const query = parseInput(AdminIssueListQuerySchema, queryObject(request));
  return ok(AdminIssueListResponseSchema, await listIssues(staff, query));
});

/** Gắn cờ thủ công (Editor / Admin). */
export const POST = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'content.write');
  assertSameOriginJson(request);
  const body = parseInput(AdminIssueCreateSchema, await readJson(request));
  return ok(AdminIssueSchema, await createIssue(staff, body), { status: 201 });
});
