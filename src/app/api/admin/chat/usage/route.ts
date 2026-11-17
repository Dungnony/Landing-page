import { AdminChatUsageQuerySchema, AdminChatUsageSchema } from '@/lib/admin-contracts';
import { chatUsage } from '@/server/admin/chat-review';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok, parseInput, queryObject } from '@/server/http';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'chat.usage');
  const { days } = parseInput(AdminChatUsageQuerySchema, queryObject(request));
  return ok(AdminChatUsageSchema, await chatUsage(staff, days));
});
