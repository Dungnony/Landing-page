import { z } from 'zod';
import { AdminLeadNoteCreateSchema, LeadNoteSchema } from '@/lib/admin-contracts';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';
import { addLeadNote } from '@/server/leads/admin';

export const runtime = 'nodejs';

type Context = { params: Promise<{ leadId: string }> };

/** Ghi chú nội bộ (không gửi cho khách). */
export const POST = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'lead.update');
  assertSameOriginJson(request);
  const leadId = parseInput(z.uuid(), (await params).leadId);
  const body = parseInput(AdminLeadNoteCreateSchema, await readJson(request));
  return ok(LeadNoteSchema, await addLeadNote(staff, leadId, body.body), { status: 201 });
});
