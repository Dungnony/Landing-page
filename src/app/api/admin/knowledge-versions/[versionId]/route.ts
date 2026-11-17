import { z } from 'zod';
import { AdminKnowledgeVersionUpdateSchema } from '@/lib/admin-contracts';
import { KnowledgeVersionActionResponseSchema } from '@/lib/contracts';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';
import { updateKnowledgeDraft } from '@/server/knowledge/versions';

export const runtime = 'nodejs';

type Context = { params: Promise<{ versionId: string }> };

export const PATCH = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.write');
  assertSameOriginJson(request);
  const versionId = parseInput(z.uuid(), (await params).versionId);
  const body = parseInput(AdminKnowledgeVersionUpdateSchema, await readJson(request));
  return ok(KnowledgeVersionActionResponseSchema, await updateKnowledgeDraft(staff, versionId, body.content));
});
