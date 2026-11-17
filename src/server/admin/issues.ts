import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@/generated/prisma/client';
import type { ContentIssueKind } from '@/generated/prisma/enums';
import type { AdminIssue, AdminIssueCreate, AdminIssueListQuery } from '@/lib/admin-contracts';
import { recordAudit } from '../audit';
import { authorize, type StaffContext } from '../auth/staff';
import { getDb } from '../db/client';
import { AppError } from '../errors';
import { iso, keysetAfter, lower, pageOf, staffRefSelect, toStaffRef } from './shared';

/**
 * Cờ dữ liệu (ContentIssue): thiếu, mâu thuẫn, cần xác minh, chữ đáng ngờ.
 * - Pipeline nhập tạo cờ từ báo cáo kiểm tra; nhân viên (Editor/Admin) gắn thêm cờ thủ công.
 * - Chỉ Admin đóng cờ, bắt buộc ghi chú. Cờ đã đóng không sửa, không mở lại (trigger); phát hiện lại thì tạo cờ mới.
 * - Cờ khác "missing" chặn duyệt và xuất bản (kiểm tra trong service và trigger database).
 */

export const issueSelect = {
  id: true,
  code: true,
  kind: true,
  field: true,
  detail: true,
  evidence: true,
  blocking: true,
  status: true,
  resolution: true,
  resolvedAt: true,
  createdAt: true,
  resolvedBy: { select: staffRefSelect },
  createdBy: { select: staffRefSelect },
  product: { select: { productKey: true } },
  knowledgeEntry: { select: { entryKey: true } },
} as const;

type IssueRow = Prisma.ContentIssueGetPayload<{ select: typeof issueSelect }>;

const evidenceOf = (value: unknown): AdminIssue['evidence'] =>
  Array.isArray(value)
    ? value.flatMap((e) =>
        e && typeof e === 'object'
          ? [
              Object.fromEntries(
                (['section', 'value', 'quote'] as const).flatMap((k) => {
                  const v = (e as Record<string, unknown>)[k];
                  return typeof v === 'string' ? [[k, v.slice(0, 2000)]] : [];
                }),
              ),
            ]
          : [],
      )
    : [];

export function toAdminIssue(row: IssueRow): AdminIssue {
  return {
    issueId: row.id,
    target: row.product ? { type: 'product', productKey: row.product.productKey } : { type: 'knowledge', entryKey: row.knowledgeEntry!.entryKey },
    code: row.code,
    kind: lower(row.kind),
    field: row.field,
    detail: row.detail,
    evidence: evidenceOf(row.evidence),
    blocking: row.blocking,
    status: lower(row.status),
    resolution: row.resolution,
    resolvedBy: toStaffRef(row.resolvedBy),
    resolvedAt: iso(row.resolvedAt),
    createdBy: toStaffRef(row.createdBy),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listIssues(staff: StaffContext, query: AdminIssueListQuery) {
  authorize(staff, 'content.read');
  const db = getDb();
  const after = await keysetAfter(query.cursor, (id) => db.contentIssue.findUnique({ where: { id }, select: { id: true, createdAt: true } }));
  const rows = await db.contentIssue.findMany({
    where: {
      ...(query.productKey ? { product: { productKey: query.productKey } } : {}),
      ...(query.entryKey ? { knowledgeEntry: { entryKey: query.entryKey } } : {}),
      ...(query.status ? { status: query.status === 'open' ? 'OPEN' : 'RESOLVED' } : {}),
      ...(after ?? {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    select: { ...issueSelect, id: true },
  });
  return pageOf(rows, query.limit, toAdminIssue);
}

const KIND_TO_DB: Record<AdminIssueCreate['kind'], ContentIssueKind> = {
  missing: 'MISSING',
  conflict: 'CONFLICT',
  needs_verification: 'NEEDS_VERIFICATION',
  suspicious_text: 'SUSPICIOUS_TEXT',
};

/** Nhân viên gắn cờ thủ công (ví dụ phát hiện mâu thuẫn khi soạn nháp). */
export async function createIssue(staff: StaffContext, input: AdminIssueCreate): Promise<AdminIssue> {
  authorize(staff, 'content.write');
  const db = getDb();
  const target =
    input.target.type === 'product'
      ? { productId: (await db.product.findUnique({ where: { productKey: input.target.productKey }, select: { id: true } }))?.id }
      : { knowledgeEntryId: (await db.knowledgeEntry.findUnique({ where: { entryKey: input.target.entryKey }, select: { id: true } }))?.id };
  if (!Object.values(target)[0]) throw new AppError('NOT_FOUND', 'Không tìm thấy đối tượng cần gắn cờ.');
  const kind = KIND_TO_DB[input.kind];
  return db.$transaction(async (tx) => {
    const created = await tx.contentIssue.create({
      data: {
        ...target,
        code: `manual:${randomUUID()}`,
        kind,
        field: input.field,
        detail: input.detail,
        evidence: input.evidence,
        blocking: kind !== 'MISSING',
        createdById: staff.staffId,
      },
      select: issueSelect,
    });
    await recordAudit(tx, {
      actor: staff,
      action: 'content_issue.create',
      entityType: 'ContentIssue',
      entityId: created.id,
      metadata: { kind: input.kind, field: input.field, target: input.target },
    });
    return toAdminIssue(created);
  });
}

/** Đóng cờ: Admin, bắt buộc ghi chú. Người đóng được lưu là người duyệt quyết định. */
export async function resolveIssue(staff: StaffContext, issueId: string, resolution: string, now: Date = new Date()): Promise<AdminIssue> {
  authorize(staff, 'issue.resolve');
  return getDb().$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM app."ContentIssue" WHERE id = ${issueId}::uuid FOR UPDATE`;
    if (!locked.length) throw new AppError('NOT_FOUND', 'Không tìm thấy cờ dữ liệu.');
    const current = await tx.contentIssue.findUniqueOrThrow({ where: { id: issueId }, select: { status: true, kind: true, field: true } });
    if (current.status !== 'OPEN') throw new AppError('CONFLICT', 'Cờ này đã được đóng.');
    const updated = await tx.contentIssue.update({
      where: { id: issueId },
      data: { status: 'RESOLVED', resolution, resolvedById: staff.staffId, resolvedAt: now },
      select: issueSelect,
    });
    // Ghi chú có thể dài; nhật ký chỉ ghi độ dài, nội dung đầy đủ nằm ở chính cờ.
    await recordAudit(tx, {
      actor: staff,
      action: 'content_issue.resolve',
      entityType: 'ContentIssue',
      entityId: issueId,
      metadata: { kind: current.kind, field: current.field, resolutionLength: resolution.length },
    });
    return toAdminIssue(updated);
  });
}
