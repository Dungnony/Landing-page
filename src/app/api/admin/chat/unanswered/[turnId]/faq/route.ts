import { z } from 'zod';
import { AdminFaqFromTurnSchema } from '@/lib/admin-contracts';
import { KnowledgeVersionActionResponseSchema } from '@/lib/contracts';
import { createFaqFromTurn } from '@/server/admin/chat-review';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ turnId: string }> };

/** Tạo FAQ NHÁP từ câu hỏi. Không duyệt, không xuất bản. */
export const POST = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'chat.review');
  assertSameOriginJson(request);
  const turnId = parseInput(z.uuid(), (await params).turnId);
  const body = parseInput(AdminFaqFromTurnSchema, await readJson(request));
  return ok(KnowledgeVersionActionResponseSchema, await createFaqFromTurn(staff, turnId, body), { status: 201 });
});
