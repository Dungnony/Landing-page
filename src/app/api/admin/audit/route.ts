import { AdminAuditListResponseSchema, AdminAuditQuerySchema } from '@/lib/admin-contracts';
import { listAudit } from '@/server/admin/staff';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok, parseInput, queryObject } from '@/server/http';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'audit.read');
  const query = parseInput(AdminAuditQuerySchema, queryObject(request));
  return ok(AdminAuditListResponseSchema, await listAudit(staff, query));
});
