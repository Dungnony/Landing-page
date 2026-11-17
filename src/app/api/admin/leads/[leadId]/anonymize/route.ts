import { z } from 'zod';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput } from '@/server/http';
import { anonymizeLeadOnRequest } from '@/server/ops/retention';

export const runtime = 'nodejs';

type Context = { params: Promise<{ leadId: string }> };

/** Ẩn danh hóa một yêu cầu theo đề nghị xóa dữ liệu của khách (chỉ Admin). Không khôi phục được; có nhật ký. */
export const POST = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'lead.anonymize');
  assertSameOriginJson(request);
  const leadId = parseInput(z.uuid(), (await params).leadId);
  return ok(z.object({ anonymized: z.boolean() }), await anonymizeLeadOnRequest(staff, leadId));
});
