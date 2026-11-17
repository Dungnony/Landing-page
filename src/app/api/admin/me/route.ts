import { StaffMeResponseSchema } from '@/lib/contracts';
import { permissionsOf } from '@/server/auth/permissions';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok } from '@/server/http';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'admin.access');
  return ok(StaffMeResponseSchema, {
    staffId: staff.staffId,
    email: staff.email,
    displayName: staff.displayName,
    role: staff.role.toLowerCase() as 'admin' | 'editor' | 'support',
    permissions: permissionsOf(staff.role),
  });
});
