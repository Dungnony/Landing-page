import { z } from 'zod';
import { AdminKnowledgeVersionCreateSchema } from '@/lib/admin-contracts';
import { KnowledgeVersionActionResponseSchema } from '@/lib/contracts';
import { createKnowledgeDraft } from '@/server/admin/knowledge';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ entryKey: string }> };

export const POST = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.write');
  assertSameOriginJson(request);
  const entryKey = parseInput(z.string().min(1).max(200), (await params).entryKey);
  const body = parseInput(AdminKnowledgeVersionCreateSchema, await readJson(request));
  return ok(KnowledgeVersionActionResponseSchema, await createKnowledgeDraft(staff, entryKey, body), { status: 201 });
});
