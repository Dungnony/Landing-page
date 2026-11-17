import { AdminCategorySchema, AdminCategoryUpdateSchema } from '@/lib/admin-contracts';
import { KeySchema } from '@/lib/contracts';
import { updateCategory } from '@/server/admin/catalog';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ categoryKey: string }> };

export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.write');
  assertSameOriginJson(request);
  const categoryKey = parseInput(KeySchema, (await params).categoryKey);
  const body = parseInput(AdminCategoryUpdateSchema, await readJson(request));
  return ok(AdminCategorySchema, await updateCategory(staff, categoryKey, body));
});
