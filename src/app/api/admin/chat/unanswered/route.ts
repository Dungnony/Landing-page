import { AdminUnansweredListResponseSchema, AdminUnansweredQuerySchema } from '@/lib/admin-contracts';
import { listUnanswered } from '@/server/admin/chat-review';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok, parseInput, queryObject } from '@/server/http';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'chat.review');
  const query = parseInput(AdminUnansweredQuerySchema, queryObject(request));
  return ok(AdminUnansweredListResponseSchema, await listUnanswered(staff, query));
});
