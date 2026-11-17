import { AdminCategoryListResponseSchema } from '@/lib/admin-contracts';
import { listCategoriesAdmin } from '@/server/admin/catalog';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok } from '@/server/http';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'content.read');
  return ok(AdminCategoryListResponseSchema, await listCategoriesAdmin(staff));
});
