import { AdminCompareResponseSchema, CompareQuerySchema } from '@/lib/admin-contracts';
import { compareKnowledgeVersions } from '@/server/admin/knowledge';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok, parseInput, queryObject } from '@/server/http';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'content.read');
  const { from, to } = parseInput(CompareQuerySchema, queryObject(request));
  return ok(AdminCompareResponseSchema, await compareKnowledgeVersions(staff, from, to));
});
