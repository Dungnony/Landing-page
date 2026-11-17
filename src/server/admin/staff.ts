import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import type { StaffRole as DbStaffRole } from '@/generated/prisma/enums';
import type { AdminAuditQuery, AdminStaff } from '@/lib/admin-contracts';
import type { StaffRole } from '@/lib/contracts';
import { recordAudit } from '../audit';
import { authorize, type StaffContext } from '../auth/staff';
import { getDb } from '../db/client';
import { AppError, isUniqueViolation } from '../errors';
import { iso, keysetAfter, lower, pageOf, staffRefSelect, toStaffRef } from './shared';

/**
 * Quản lý nhân viên: chỉ Admin (staff.manage). Vai trò chỉ nằm trong StaffProfile, không đọc từ token.
 * - Không ai tự đổi vai trò hay tự vô hiệu hóa chính mình (tránh tự nâng quyền và tự khóa).
 * - Luôn còn ít nhất một Admin đang hoạt động.
 * Tài khoản đăng nhập do Supabase Auth quản lý; ở đây chỉ cấp / thu hồi quyền vào trang quản trị.
 */

const staffSelect = { id: true, email: true, displayName: true, role: true, isActive: true, createdAt: true, deactivatedAt: true } as const;
const toAdminStaff = (s: Prisma.StaffProfileGetPayload<{ select: typeof staffSelect }>): AdminStaff => ({
  staffId: s.id,
  email: s.email,
  displayName: s.displayName,
  role: lower(s.role),
  isActive: s.isActive,
  createdAt: s.createdAt.toISOString(),
  deactivatedAt: iso(s.deactivatedAt),
});
const ROLE_TO_DB: Record<StaffRole, DbStaffRole> = { admin: 'ADMIN', editor: 'EDITOR', support: 'SUPPORT' };

export async function listStaff(staff: StaffContext): Promise<{ items: AdminStaff[] }> {
  authorize(staff, 'staff.manage');
  const rows = await getDb().staffProfile.findMany({ orderBy: [{ isActive: 'desc' }, { email: 'asc' }], select: staffSelect });
  return { items: rows.map(toAdminStaff) };
}

/** Danh sách người có thể nhận phân công lead (cho Admin khi phân công). */
export async function listAssignableStaff(staff: StaffContext) {
  authorize(staff, 'lead.assign');
  const rows = await getDb().staffProfile.findMany({ where: { isActive: true, role: { in: ['ADMIN', 'SUPPORT'] } }, orderBy: { email: 'asc' }, select: staffRefSelect });
  return { items: rows.map((r) => toStaffRef(r)!) };
}

export async function createStaff(staff: StaffContext, input: { staffId: string; email: string; displayName: string | null; role: StaffRole }): Promise<AdminStaff> {
  authorize(staff, 'staff.manage');
  try {
    return await getDb().$transaction(async (tx) => {
      const created = await tx.staffProfile.create({
        data: { id: input.staffId.toLowerCase(), email: input.email.toLowerCase(), displayName: input.displayName, role: ROLE_TO_DB[input.role] },
        select: staffSelect,
      });
      await recordAudit(tx, { actor: staff, action: 'staff.create', entityType: 'StaffProfile', entityId: created.id, metadata: { role: created.role } });
      return toAdminStaff(created);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('CONFLICT', 'Nhân viên (id hoặc email) đã tồn tại.');
    throw error;
  }
}

export async function updateStaff(
  staff: StaffContext,
  staffId: string,
  input: { role?: StaffRole; isActive?: boolean; displayName?: string | null },
  now: Date = new Date(),
): Promise<AdminStaff> {
  authorize(staff, 'staff.manage');
  if (staffId === staff.staffId && (input.role !== undefined || input.isActive !== undefined)) {
    throw new AppError('FORBIDDEN', 'Không thể tự đổi vai trò hoặc tự vô hiệu hóa tài khoản của mình.');
  }
  return getDb().$transaction(async (tx) => {
    // Khóa các hồ sơ Admin để hai thao tác đồng thời không cùng gỡ Admin cuối cùng.
    await tx.$queryRaw`SELECT id FROM app."StaffProfile" WHERE role = 'ADMIN' FOR UPDATE`;
    const current = await tx.staffProfile.findUnique({ where: { id: staffId }, select: staffSelect });
    if (!current) throw new AppError('NOT_FOUND', 'Không tìm thấy nhân viên.');
    const role = input.role ? ROLE_TO_DB[input.role] : current.role;
    const isActive = input.isActive ?? current.isActive;
    if (current.role === 'ADMIN' && current.isActive && (role !== 'ADMIN' || !isActive)) {
      const admins = await tx.staffProfile.count({ where: { role: 'ADMIN', isActive: true } });
      if (admins <= 1) throw new AppError('CONFLICT', 'Phải còn ít nhất một Admin đang hoạt động.');
    }
    const updated = await tx.staffProfile.update({
      where: { id: staffId },
      data: {
        role,
        isActive,
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.isActive === false && current.isActive ? { deactivatedAt: now } : input.isActive === true ? { deactivatedAt: null } : {}),
      },
      select: staffSelect,
    });
    await recordAudit(tx, {
      actor: staff,
      action: 'staff.update',
      entityType: 'StaffProfile',
      entityId: staffId,
      metadata: { from: { role: current.role, isActive: current.isActive }, to: { role: updated.role, isActive: updated.isActive } },
    });
    return toAdminStaff(updated);
  });
}

export async function listAudit(staff: StaffContext, query: AdminAuditQuery) {
  authorize(staff, 'audit.read');
  const db = getDb();
  const after = await keysetAfter(query.cursor, (id) => db.auditLog.findUnique({ where: { id }, select: { id: true, createdAt: true } }));
  const rows = await db.auditLog.findMany({
    where: {
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.entityId ? { entityId: query.entityId } : {}),
      ...(query.action ? { action: { startsWith: query.action } } : {}),
      ...(after ?? {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    select: { id: true, action: true, entityType: true, entityId: true, actorType: true, metadata: true, requestId: true, createdAt: true, actor: { select: staffRefSelect } },
  });
  return pageOf(rows, query.limit, (a) => ({
    auditId: a.id,
    action: a.action,
    entityType: a.entityType,
    entityId: a.entityId,
    actor: toStaffRef(a.actor),
    actorType: a.actorType === 'STAFF' ? ('staff' as const) : ('system' as const),
    metadata: (a.metadata && typeof a.metadata === 'object' && !Array.isArray(a.metadata) ? a.metadata : {}) as Record<string, unknown>,
    requestId: a.requestId,
    createdAt: a.createdAt.toISOString(),
  }));
}
