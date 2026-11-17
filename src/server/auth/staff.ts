import 'server-only';
import type { StaffRole } from '@/generated/prisma/enums';
import { assertFeature } from '../config/features';
import { getDb } from '../db/client';
import { AppError } from '../errors';
import { can, type Permission } from './permissions';
import { isLocalAdminPreview, localPreviewVerifier } from './local-preview';
import { supabaseIdentityVerifier, type IdentityVerifier } from './verify';

declare const staffBrand: unique symbol;

/** Nhân viên đã được xác thực và kiểm tra quyền trong request hiện tại. Chỉ tạo được qua requireStaff(). */
export type StaffContext = {
  readonly staffId: string;
  readonly email: string;
  readonly displayName: string | null;
  readonly role: StaffRole;
  readonly [staffBrand]: true;
};

const FORBIDDEN_MESSAGE = 'Tài khoản không có quyền thực hiện thao tác này.';

/**
 * Xác thực nhân viên cho MỘT thao tác:
 * 1. Xác minh token Supabase (chữ ký + hạn). Không có hoặc sai: 401.
 * 2. Đọc StaffProfile theo user id trong token. Không có hồ sơ hoặc isActive = false: 403.
 * 3. Kiểm tra vai trò trong hồ sơ có quyền `permission`. Không có: 403.
 * Gọi lại ở mỗi request, nên vô hiệu hóa hoặc đổi vai trò có hiệu lực ngay ở request kế tiếp.
 */
export async function requireStaff(
  request: Request,
  permission: Permission,
  verify: IdentityVerifier = supabaseIdentityVerifier,
): Promise<StaffContext> {
  // Preview cục bộ (chỉ `next dev` + APP_ENV=local + cờ bật, xem local-preview.ts): danh tính từ cookie preview,
  // vai trò và quyền vẫn kiểm tra như dưới đây.
  const preview = verify === supabaseIdentityVerifier && isLocalAdminPreview();
  assertFeature(preview ? 'database' : 'auth');
  const identity = await (preview ? localPreviewVerifier : verify)(request);
  if (!identity) throw new AppError('UNAUTHORIZED', 'Cần đăng nhập.');

  const profile = await getDb().staffProfile.findUnique({
    where: { id: identity.userId },
    select: { id: true, email: true, displayName: true, role: true, isActive: true },
  });
  // Không phân biệt "không có hồ sơ" và "bị vô hiệu hóa" trong phản hồi; chi tiết chỉ ghi log.
  if (!profile) throw new AppError('FORBIDDEN', FORBIDDEN_MESSAGE, { logDetail: 'không có StaffProfile' });
  if (!profile.isActive) throw new AppError('FORBIDDEN', FORBIDDEN_MESSAGE, { logDetail: 'StaffProfile bị vô hiệu hóa' });
  if (!can(profile.role, permission)) {
    throw new AppError('FORBIDDEN', FORBIDDEN_MESSAGE, { logDetail: `vai trò ${profile.role} thiếu quyền ${permission}` });
  }

  return {
    staffId: profile.id,
    email: profile.email,
    displayName: profile.displayName,
    role: profile.role,
  } as StaffContext;
}

/** Kiểm tra lại quyền bên trong service (phòng khi service bị gọi với ngữ cảnh của thao tác khác). */
export function authorize(staff: StaffContext, permission: Permission): void {
  if (!can(staff.role, permission)) {
    throw new AppError('FORBIDDEN', FORBIDDEN_MESSAGE, { logDetail: `vai trò ${staff.role} thiếu quyền ${permission}` });
  }
}
