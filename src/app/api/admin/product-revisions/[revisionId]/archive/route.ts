import { z } from 'zod';
import { RevisionActionResponseSchema } from '@/lib/contracts';
import { requireStaff } from '@/server/auth/staff';
import { archiveProductRevision } from '@/server/catalog/revisions';
import { apiRoute, assertSameOriginJson, ok, parseInput } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ revisionId: string }> };

export const POST = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.archive');
  assertSameOriginJson(request);
  const revisionId = parseInput(z.uuid(), (await params).revisionId);
  return ok(RevisionActionResponseSchema, await archiveProductRevision(staff, revisionId));
});
