import { z } from 'zod';
import { getDb } from '@/server/db/client';
import { AppError } from '@/server/errors';
import { isLocalAdminPreview, previewCookie } from '@/server/auth/local-preview';
import { apiRoute, assertSameOriginJson, ok, parseInput, readJson } from '@/server/http';

export const runtime = 'nodejs';

/**
 * Đăng nhập preview cục bộ bằng email của một StaffProfile có sẵn. Ngoài preview cục bộ: 404 (như không tồn tại).
 * Quyền vẫn lấy từ StaffProfile ở mỗi request (requireStaff).
 */
export const POST = apiRoute(async (request) => {
  if (!isLocalAdminPreview()) throw new AppError('NOT_FOUND', 'Không tìm thấy.');
  assertSameOriginJson(request);
  const { email } = parseInput(z.strictObject({ email: z.email() }), await readJson(request));
  const staff = await getDb().staffProfile.findUnique({ where: { email: email.toLowerCase() }, select: { id: true, isActive: true } });
  if (!staff || !staff.isActive) throw new AppError('FORBIDDEN', 'Tài khoản không có quyền thực hiện thao tác này.');
  const response = ok(z.object({ ok: z.literal(true) }), { ok: true });
  response.headers.append('set-cookie', previewCookie(staff.id));
  return response;
});
