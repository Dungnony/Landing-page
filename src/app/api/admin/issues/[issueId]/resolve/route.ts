import { z } from 'zod';
import { AdminIssueResolveSchema, AdminIssueSchema } from '@/lib/admin-contracts';
import { resolveIssue } from '@/server/admin/issues';
import { requireStaff } from '@/server/auth/staff';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';

export const runtime = 'nodejs';

type Context = { params: Promise<{ issueId: string }> };

/** Đóng cờ: chỉ Admin, bắt buộc ghi chú. */
export const POST = apiRoute<Context>(async (request, { params }) => {
  const staff = await requireStaff(request, 'issue.resolve');
  assertSameOriginJson(request);
  const issueId = parseInput(z.uuid(), (await params).issueId);
  const body = parseInput(AdminIssueResolveSchema, await readJson(request));
  return ok(AdminIssueSchema, await resolveIssue(staff, issueId, body.resolution));
});
