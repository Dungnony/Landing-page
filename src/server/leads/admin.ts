import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import type { LeadCloseReason as DbCloseReason, LeadStatus as DbLeadStatus } from '@/generated/prisma/enums';
import type { AdminLead, AdminLeadAction, AdminLeadDetail, AdminLeadListQuery, AdminLeadListResponse, LeadStatus } from '@/lib/admin-contracts';
import { recordAudit } from '../audit';
import { can } from '../auth/permissions';
import { authorize, type StaffContext } from '../auth/staff';
import { iso, keysetAfter, lower, pageOf, staffRefSelect, toStaffRef } from '../admin/shared';
import { getDb, type Tx } from '../db/client';
import { AppError } from '../errors';

/**
 * Yêu cầu tư vấn trong trang quản trị.
 * - Admin thấy mọi yêu cầu và phân công. Support chỉ thấy, đổi trạng thái, ghi chú yêu cầu ĐƯỢC PHÂN CÔNG CHO MÌNH
 *   (yêu cầu của người khác trả 404 như không tồn tại). Không có endpoint xuất toàn bộ dữ liệu.
 * - CONTACTED chỉ được đặt bằng thao tác "mark_contacted" của nhân viên; phân công, ghi chú hay đóng đều không tự đặt.
 * - Hệ thống không gửi tin nhắn hay email cho khách.
 * - Nhật ký chỉ ghi trạng thái, người phụ trách, độ dài ghi chú; không ghi tên, số điện thoại, email, nội dung.
 */

const leadSelect = {
  id: true,
  fullName: true,
  phone: true,
  email: true,
  message: true,
  source: true,
  status: true,
  closeReason: true,
  contactedAt: true,
  closedAt: true,
  consentAt: true,
  privacyVersion: true,
  createdAt: true,
  updatedAt: true,
  assignedToId: true,
  contactedById: true,
  product: { select: { productKey: true } },
  assignedTo: { select: staffRefSelect },
  contactedBy: { select: staffRefSelect },
} as const;
type LeadRow = Prisma.LeadGetPayload<{ select: typeof leadSelect }>;

const STATUS_TO_DB: Record<LeadStatus, DbLeadStatus> = { new: 'NEW', assigned: 'ASSIGNED', contacted: 'CONTACTED', closed: 'CLOSED' };

const toAdminLead = (row: LeadRow): AdminLead => ({
  leadId: row.id,
  fullName: row.fullName,
  phone: row.phone,
  email: row.email,
  message: row.message,
  productKey: row.product?.productKey ?? null,
  source: row.source === 'CHAT' ? 'chat' : 'form',
  status: lower(row.status),
  assignedTo: toStaffRef(row.assignedTo),
  contactedBy: toStaffRef(row.contactedBy),
  contactedAt: iso(row.contactedAt),
  closeReason: row.closeReason ? lower(row.closeReason) : null,
  closedAt: iso(row.closedAt),
  consentAt: row.consentAt.toISOString(),
  privacyVersion: row.privacyVersion,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const seesAll = (staff: StaffContext) => can(staff.role, 'lead.read_all');

/** Phạm vi dữ liệu: Support chỉ yêu cầu được phân công cho mình. */
const scopeWhere = (staff: StaffContext): Prisma.LeadWhereInput => (seesAll(staff) ? {} : { assignedToId: staff.staffId });

export async function listLeads(staff: StaffContext, query: AdminLeadListQuery): Promise<AdminLeadListResponse> {
  authorize(staff, 'lead.read');
  if (!seesAll(staff) && query.assignee && query.assignee !== 'me') {
    throw new AppError('FORBIDDEN', 'Tài khoản không có quyền thực hiện thao tác này.', { logDetail: 'Support lọc lead của người khác' });
  }
  const db = getDb();
  const after = await keysetAfter(query.cursor, (id) => db.lead.findFirst({ where: { id, ...scopeWhere(staff) }, select: { id: true, createdAt: true } }));
  const assigneeWhere: Prisma.LeadWhereInput =
    query.assignee === 'me' ? { assignedToId: staff.staffId } : query.assignee === 'unassigned' ? { assignedToId: null } : query.assignee ? { assignedToId: query.assignee } : {};
  const rows = await db.lead.findMany({
    where: {
      AND: [
        scopeWhere(staff),
        assigneeWhere,
        query.status ? { status: STATUS_TO_DB[query.status] } : {},
        query.source ? { source: query.source === 'chat' ? 'CHAT' : 'FORM' } : {},
        query.productKey ? { product: { productKey: query.productKey } } : {},
        query.createdFrom ? { createdAt: { gte: new Date(query.createdFrom) } } : {},
        query.createdTo ? { createdAt: { lt: new Date(query.createdTo) } } : {},
        after ?? {},
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    select: leadSelect,
  });
  return pageOf(rows, query.limit, toAdminLead);
}

const ACTION_SUMMARY: Record<string, (m: Record<string, unknown>) => string> = {
  'lead.assign': (m) => (m.toAssignee ? 'Phân công người phụ trách' : 'Bỏ phân công'),
  'lead.mark_contacted': () => 'Nhân viên xác nhận đã liên hệ khách',
  'lead.close': (m) => `Đóng yêu cầu (${String(m.closeReason ?? '').toLowerCase()})`,
  'lead.reopen': () => 'Mở lại yêu cầu',
  'lead.note': () => 'Thêm ghi chú nội bộ',
  'lead.update': () => 'Cập nhật (phiên bản cũ)',
};

/** Một yêu cầu kèm ghi chú và lịch sử. Support xem yêu cầu không thuộc mình: 404. */
export async function getLead(staff: StaffContext, leadId: string): Promise<AdminLeadDetail> {
  authorize(staff, 'lead.read');
  const db = getDb();
  const row = await db.lead.findFirst({
    where: { id: leadId, ...scopeWhere(staff) },
    select: { ...leadSelect, notes: { orderBy: { createdAt: 'asc' }, select: { id: true, body: true, createdAt: true, author: { select: staffRefSelect } } } },
  });
  if (!row) throw new AppError('NOT_FOUND', 'Không tìm thấy yêu cầu tư vấn.');
  const audits = await db.auditLog.findMany({
    where: { entityType: 'Lead', entityId: leadId },
    orderBy: { createdAt: 'asc' },
    take: 200,
    select: { action: true, createdAt: true, metadata: true, actor: { select: staffRefSelect } },
  });
  return {
    ...toAdminLead(row),
    notes: row.notes.map((n) => ({ noteId: n.id, author: toStaffRef(n.author)!, body: n.body, createdAt: n.createdAt.toISOString() })),
    history: audits.map((a) => ({
      action: a.action,
      actor: toStaffRef(a.actor),
      at: a.createdAt.toISOString(),
      summary: (ACTION_SUMMARY[a.action] ?? (() => a.action))((a.metadata ?? {}) as Record<string, unknown>),
    })),
  };
}

async function lockLead(tx: Tx, staff: StaffContext, leadId: string) {
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM app."Lead" WHERE id = ${leadId}::uuid FOR UPDATE`;
  const lead = locked.length ? await tx.lead.findFirst({ where: { id: leadId, ...scopeWhere(staff) }, select: { status: true, assignedToId: true, contactedById: true } }) : null;
  if (!lead) throw new AppError('NOT_FOUND', 'Không tìm thấy yêu cầu tư vấn.');
  return lead;
}

const CLOSE_TO_DB: Record<string, DbCloseReason> = { resolved: 'RESOLVED', no_response: 'NO_RESPONSE', not_interested: 'NOT_INTERESTED', duplicate: 'DUPLICATE', spam: 'SPAM' };

/** Thao tác trên một yêu cầu. Mỗi thao tác kiểm tra quyền riêng và trạng thái hiện tại. */
export async function applyLeadAction(staff: StaffContext, leadId: string, input: AdminLeadAction, now: Date = new Date()): Promise<AdminLead> {
  authorize(staff, input.action === 'assign' || input.action === 'reopen' ? 'lead.assign' : 'lead.update');
  return getDb().$transaction(async (tx) => {
    const current = await lockLead(tx, staff, leadId);
    let data: Prisma.LeadUncheckedUpdateInput;
    let metadata: Prisma.InputJsonObject;

    switch (input.action) {
      case 'assign': {
        if (current.status === 'CLOSED') throw new AppError('CONFLICT', 'Yêu cầu đã đóng; mở lại trước khi phân công.');
        if (input.assignedToId) {
          const assignee = await tx.staffProfile.findUnique({ where: { id: input.assignedToId }, select: { isActive: true, role: true } });
          if (!assignee || !assignee.isActive || !can(assignee.role, 'lead.update')) {
            throw new AppError('VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', { details: [{ path: 'assignedToId', message: 'Người được phân công không hợp lệ' }] });
          }
          data = { assignedToId: input.assignedToId, status: current.status === 'NEW' ? 'ASSIGNED' : current.status };
        } else {
          if (current.status === 'CONTACTED') throw new AppError('CONFLICT', 'Yêu cầu đã được liên hệ; chỉ đổi người phụ trách, không bỏ phân công.');
          data = { assignedToId: null, status: 'NEW' };
        }
        metadata = { fromAssignee: current.assignedToId, toAssignee: input.assignedToId, fromStatus: current.status };
        break;
      }
      case 'mark_contacted': {
        if (current.status !== 'ASSIGNED') {
          throw new AppError('CONFLICT', current.status === 'NEW' ? 'Cần phân công trước khi đánh dấu đã liên hệ.' : `Không đánh dấu được khi yêu cầu đang ở trạng thái ${current.status}.`);
        }
        data = { status: 'CONTACTED', contactedById: staff.staffId, contactedAt: now };
        metadata = { fromStatus: current.status };
        break;
      }
      case 'close': {
        if (current.status === 'CLOSED') throw new AppError('CONFLICT', 'Yêu cầu đã đóng.');
        data = { status: 'CLOSED', closeReason: CLOSE_TO_DB[input.closeReason], closedAt: now };
        metadata = { fromStatus: current.status, closeReason: input.closeReason };
        break;
      }
      case 'reopen': {
        if (current.status !== 'CLOSED') throw new AppError('CONFLICT', 'Chỉ mở lại được yêu cầu đã đóng.');
        // Không suy ra trạng thái mới: đã có người xác nhận liên hệ thì giữ CONTACTED, chưa thì theo việc phân công.
        const status: DbLeadStatus = current.contactedById && current.assignedToId ? 'CONTACTED' : current.assignedToId ? 'ASSIGNED' : 'NEW';
        data = { status, closeReason: null, closedAt: null };
        metadata = { toStatus: status };
        break;
      }
    }

    const updated = await tx.lead.update({ where: { id: leadId }, data, select: leadSelect });
    await recordAudit(tx, { actor: staff, action: `lead.${input.action}`, entityType: 'Lead', entityId: leadId, metadata: { ...metadata, toStatusFinal: updated.status } });
    return toAdminLead(updated);
  });
}

/** Ghi chú nội bộ. Chỉ thêm, không sửa / xóa. Không gửi cho khách. */
export async function addLeadNote(staff: StaffContext, leadId: string, body: string) {
  authorize(staff, 'lead.update');
  return getDb().$transaction(async (tx) => {
    await lockLead(tx, staff, leadId);
    const note = await tx.leadNote.create({ data: { leadId, authorId: staff.staffId, body }, select: { id: true, body: true, createdAt: true, author: { select: staffRefSelect } } });
    await recordAudit(tx, { actor: staff, action: 'lead.note', entityType: 'Lead', entityId: leadId, metadata: { noteId: note.id, length: body.length } });
    return { noteId: note.id, author: toStaffRef(note.author)!, body: note.body, createdAt: note.createdAt.toISOString() };
  });
}
