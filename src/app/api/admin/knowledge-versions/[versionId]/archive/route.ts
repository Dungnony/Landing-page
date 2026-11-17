import { z } from 'zod';
import { KnowledgeVersionActionResponseSchema } from '@/lib/contracts';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput } from '@/server/http';
import { archiveKnowledgeVersion } from '@/server/knowledge/versions';

export const runtime = 'nodejs';

type Context = { params: Promise<{ versionId: string }> };

export const POST = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.archive');
  assertSameOriginJson(request);
  const versionId = parseInput(z.uuid(), (await params).versionId);
  return ok(KnowledgeVersionActionResponseSchema, await archiveKnowledgeVersion(staff, versionId));
});
