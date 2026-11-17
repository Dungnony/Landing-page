import { AdminCategorySchema } from '@/lib/admin-contracts';
import { KeySchema } from '@/lib/contracts';
import { publishCategory } from '@/server/admin/catalog';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ categoryKey: string }> };

export const POST = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.publish');
  assertSameOriginJson(request);
  const categoryKey = parseInput(KeySchema, (await params).categoryKey);
  return ok(AdminCategorySchema, await publishCategory(staff, categoryKey));
});
