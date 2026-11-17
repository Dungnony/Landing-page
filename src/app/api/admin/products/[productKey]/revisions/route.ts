import { AdminRevisionCreateSchema } from '@/lib/admin-contracts';
import { KeySchema, RevisionActionResponseSchema } from '@/lib/contracts';
import { createDraftRevision } from '@/server/admin/catalog';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ productKey: string }> };

/** Tạo bản nháp mới (sao chép từ phiên bản có sẵn hoặc nội dung mới). */
export const POST = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.write');
  assertSameOriginJson(request);
  const productKey = parseInput(KeySchema, (await params).productKey);
  const body = parseInput(AdminRevisionCreateSchema, await readJson(request));
  return ok(RevisionActionResponseSchema, await createDraftRevision(staff, productKey, body), { status: 201 });
});
