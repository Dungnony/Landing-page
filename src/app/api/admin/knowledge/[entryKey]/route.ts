import { z } from 'zod';
import { AdminKnowledgeDetailSchema } from '@/lib/admin-contracts';
import { getKnowledgeAdmin } from '@/server/admin/knowledge';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, ok, parseInput } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ entryKey: string }> };

export const GET = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'content.read');
  const entryKey = parseInput(z.string().min(1).max(200), (await params).entryKey);
  return ok(AdminKnowledgeDetailSchema, await getKnowledgeAdmin(staff, entryKey));
});
