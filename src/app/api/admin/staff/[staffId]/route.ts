import { z } from 'zod';
import { AdminStaffSchema, AdminStaffUpdateSchema } from '@/lib/admin-contracts';
import { updateStaff } from '@/server/admin/staff';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ staffId: string }> };

export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'staff.manage');
  assertSameOriginJson(request);
  const staffId = parseInput(z.uuid(), (await params).staffId).toLowerCase();
  const body = parseInput(AdminStaffUpdateSchema, await readJson(request));
  return ok(AdminStaffSchema, await updateStaff(staff, staffId, body));
});
