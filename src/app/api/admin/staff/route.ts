import { AdminStaffCreateSchema, AdminStaffListResponseSchema, AdminStaffSchema } from '@/lib/admin-contracts';
import { createStaff, listStaff } from '@/server/admin/staff';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'staff.manage');
  return ok(AdminStaffListResponseSchema, await listStaff(staff));
});

export const POST = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'staff.manage');
  assertSameOriginJson(request);
  const body = parseInput(AdminStaffCreateSchema, await readJson(request));
  return ok(AdminStaffSchema, await createStaff(staff, body), { status: 201 });
});
