import { AdminLeadListQuerySchema, AdminLeadListResponseSchema } from '@/lib/admin-contracts';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok, parseInput, queryObject } from '@/server/http';
import { listLeads } from '@/server/leads/admin';

export const runtime = 'nodejs';

/** Admin: mọi yêu cầu. Support: chỉ yêu cầu được phân công cho mình. Có phân trang, không có xuất toàn bộ. */
export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'lead.read');
  const query = parseInput(AdminLeadListQuerySchema, queryObject(request));
  return ok(AdminLeadListResponseSchema, await listLeads(staff, query));
});
