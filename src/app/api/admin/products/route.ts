import { AdminProductListQuerySchema, AdminProductListResponseSchema } from '@/lib/admin-contracts';
import { listProductsAdmin } from '@/server/admin/catalog';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok, parseInput, queryObject } from '@/server/http';

export const runtime = 'nodejs';

export const GET = apiRoute(async (request) => {
  const staff = await requireStaff(request, 'content.read');
  const query = parseInput(AdminProductListQuerySchema, queryObject(request));
  return ok(AdminProductListResponseSchema, await listProductsAdmin(staff, query));
});
