import { z } from 'zod';
import { StaffRefSchema } from '@/lib/admin-contracts';
import { listAssignableStaff } from '@/server/admin/staff';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok } from '@/server/http';

export const runtime = 'nodejs';

/** Người nhận phân công lead (Admin, Support đang hoạt động). */
export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'lead.assign');
  return ok(z.object({ items: z.array(StaffRefSchema) }), await listAssignableStaff(staff));
});
