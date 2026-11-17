import { z } from 'zod';
import { AdminDismissTurnSchema, AdminUnansweredItemSchema } from '@/lib/admin-contracts';
import { dismissTurn } from '@/server/admin/chat-review';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ turnId: string }> };

export const POST = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'chat.review');
  assertSameOriginJson(request);
  const turnId = parseInput(z.uuid(), (await params).turnId);
  const body = parseInput(AdminDismissTurnSchema, await readJson(request));
  return ok(AdminUnansweredItemSchema, await dismissTurn(staff, turnId, body.note));
});
