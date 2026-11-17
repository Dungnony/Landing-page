import { AdminProductDetailSchema } from '@/lib/admin-contracts';
import { KeySchema } from '@/lib/contracts';
import { getProductAdmin } from '@/server/admin/catalog';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok, parseInput } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ productKey: string }> };

export const GET = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.read');
  const productKey = parseInput(KeySchema, (await params).productKey);
  return ok(AdminProductDetailSchema, await getProductAdmin(staff, productKey));
});
