import { z } from 'zod';
import { AdminLeadActionSchema, AdminLeadDetailSchema, AdminLeadSchema } from '@/lib/admin-contracts';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';
import { applyLeadAction, getLead } from '@/server/leads/admin';

export const runtime = 'nodejs';

type Context = { params: Promise<{ leadId: string }> };

export const GET = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'lead.read');
  const leadId = parseInput(z.uuid(), (await params).leadId);
  return ok(AdminLeadDetailSchema, await getLead(staff, leadId));
});

/** Một thao tác mỗi request: assign | mark_contacted | close | reopen. Quyền kiểm tra theo từng thao tác trong service. */
export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'lead.update');
  assertSameOriginJson(request);
  const leadId = parseInput(z.uuid(), (await params).leadId);
  const body = parseInput(AdminLeadActionSchema, await readJson(request));
  return ok(AdminLeadSchema, await applyLeadAction(staff, leadId, body));
});
