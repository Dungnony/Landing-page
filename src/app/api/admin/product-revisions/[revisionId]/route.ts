import { z } from 'zod';
import { AdminRevisionDetailSchema, AdminRevisionUpdateSchema } from '@/lib/admin-contracts';
import { RevisionActionResponseSchema } from '@/lib/contracts';
import { getRevisionAdmin } from '@/server/admin/catalog';
import { requireStaff } from '@/server/auth/staff';
import { updateDraftRevision } from '@/server/catalog/revisions';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ revisionId: string }> };

export const GET = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.read');
  const revisionId = parseInput(z.uuid(), (await params).revisionId);
  return ok(AdminRevisionDetailSchema, await getRevisionAdmin(staff, revisionId));
});

/** Sửa bản nháp (chỉ khi DRAFT). Nội dung được kiểm tra theo loại sản phẩm ở service. */
export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.write');
  assertSameOriginJson(request);
  const revisionId = parseInput(z.uuid(), (await params).revisionId);
  const body = parseInput(AdminRevisionUpdateSchema, await readJson(request));
  return ok(RevisionActionResponseSchema, await updateDraftRevision(staff, revisionId, body.content));
});
