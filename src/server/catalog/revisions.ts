import 'server-only';
import type { RevisionActionResponse } from '@/lib/contracts';
import { normalizeSearchText } from '@/lib/search';
import { CacheTags, purgePublicCache } from '../public-cache';
import { recordAudit } from '../audit';
import { authorize, type StaffContext } from '../auth/staff';
import { getDb, type Tx } from '../db/client';
import { AppError, isUniqueViolation } from '../errors';
import { assertNoBlockingIssues } from '../admin/shared';
import { validateRevisionContent, type RevisionContent, type RevisionContentInput } from './attributes';

/** Cột lưu trữ của nội dung, gồm searchText tính từ tên và thương hiệu. */
export const toRevisionRow = (content: RevisionContent) => ({ ...content, searchText: normalizeSearchText(`${content.name} ${content.brand ?? ''}`) });

/** Xóa cache công khai của sản phẩm sau khi nội dung công khai thay đổi. */
const purgeProduct = (productKey: string) => purgePublicCache([CacheTags.catalog, CacheTags.product(productKey)]);

/**
 * Quy trình nội dung sản phẩm: DRAFT -> APPROVED -> PUBLISHED -> ARCHIVED.
 * - Không ghi đè: sửa nội dung đã duyệt = tạo phiên bản mới. Database cũng chặn (trigger guard_product_revision).
 * - Mỗi thao tác kiểm tra quyền và ghi AuditLog trong cùng transaction.
 */

const revisionSelect = {
  id: true,
  productId: true,
  revisionNumber: true,
  status: true,
  createdById: true,
  approvedAt: true,
  publishedAt: true,
  product: { select: { productKey: true, publishedRevisionId: true } },
} as const;

type RevisionRow = {
  id: string;
  revisionNumber: number;
  status: 'DRAFT' | 'APPROVED' | 'PUBLISHED' | 'ARCHIVED';
  approvedAt: Date | null;
  publishedAt: Date | null;
  product: { productKey: string };
};

function toResponse(row: RevisionRow): RevisionActionResponse {
  return {
    revisionId: row.id,
    productKey: row.product.productKey,
    revisionNumber: row.revisionNumber,
    status: row.status.toLowerCase() as RevisionActionResponse['status'],
    approvedAt: row.approvedAt?.toISOString() ?? null,
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

async function loadRevision(tx: Tx, revisionId: string) {
  // FOR UPDATE: khóa dòng để hai thao tác đồng thời trên cùng phiên bản không chồng nhau.
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM app."ProductRevision" WHERE id = ${revisionId}::uuid FOR UPDATE`;
  if (!locked.length) throw new AppError('NOT_FOUND', 'Không tìm thấy phiên bản.');
  return tx.productRevision.findUniqueOrThrow({ where: { id: revisionId }, select: revisionSelect });
}

function conflict(message: string): AppError {
  return new AppError('CONFLICT', message);
}

/** Tạo bản nháp mới cho sản phẩm. staff = null khi do hệ thống nhập dữ liệu (chỉ dùng trong script nhập). */
export async function createProductRevision(
  staff: StaffContext | null,
  productKey: string,
  /** Dữ liệu chưa kiểm tra (từ form quản trị hoặc script nhập); được kiểm tra theo loại sản phẩm bên dưới. */
  input: RevisionContentInput | unknown,
): Promise<RevisionActionResponse> {
  if (staff) authorize(staff, 'content.write');
  const db = getDb();
  const product = await db.product.findUnique({
    where: { productKey },
    select: { id: true, category: { select: { productType: true } } },
  });
  if (!product) throw new AppError('NOT_FOUND', 'Không tìm thấy sản phẩm.');
  const content = validateRevisionContent(product.category.productType, input);

  try {
    return await db.$transaction(async (tx) => {
      const last = await tx.productRevision.findFirst({
        where: { productId: product.id },
        orderBy: { revisionNumber: 'desc' },
        select: { revisionNumber: true },
      });
      const created = await tx.productRevision.create({
        data: { productId: product.id, revisionNumber: (last?.revisionNumber ?? 0) + 1, createdById: staff?.staffId ?? null, ...toRevisionRow(content) },
        select: revisionSelect,
      });
      await recordAudit(tx, {
        actor: staff,
        action: 'product_revision.create',
        entityType: 'ProductRevision',
        entityId: created.id,
        metadata: { productKey, revisionNumber: created.revisionNumber },
      });
      return toResponse(created);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict('Có phiên bản khác vừa được tạo cùng lúc; hãy thử lại.');
    throw error;
  }
}

/** Sửa bản nháp. Chỉ được khi phiên bản còn DRAFT. */
export async function updateDraftRevision(staff: StaffContext, revisionId: string, input: RevisionContentInput | unknown): Promise<RevisionActionResponse> {
  authorize(staff, 'content.write');
  return getDb().$transaction(async (tx) => {
    const revision = await loadRevision(tx, revisionId);
    if (revision.status !== 'DRAFT') throw conflict('Chỉ sửa được phiên bản nháp; hãy tạo phiên bản mới.');
    const product = await tx.product.findUniqueOrThrow({
      where: { id: revision.productId },
      select: { category: { select: { productType: true } } },
    });
    const content = validateRevisionContent(product.category.productType, input);
    const updated = await tx.productRevision.update({ where: { id: revisionId }, data: toRevisionRow(content), select: revisionSelect });
    await recordAudit(tx, { actor: staff, action: 'product_revision.update', entityType: 'ProductRevision', entityId: revisionId });
    return toResponse(updated);
  });
}

/** Duyệt bản nháp. Người duyệt phải là nhân viên có quyền content.approve. */
export async function approveProductRevision(staff: StaffContext, revisionId: string, now: Date = new Date()): Promise<RevisionActionResponse> {
  authorize(staff, 'content.approve');
  return getDb().$transaction(async (tx) => {
    const revision = await loadRevision(tx, revisionId);
    if (revision.status !== 'DRAFT') throw conflict(`Phiên bản đang ở trạng thái ${revision.status}, không duyệt được.`);
    await assertNoBlockingIssues(tx, { productId: revision.productId });
    const updated = await tx.productRevision.update({
      where: { id: revisionId },
      data: { status: 'APPROVED', approvedById: staff.staffId, approvedAt: now },
      select: revisionSelect,
    });
    await recordAudit(tx, {
      actor: staff,
      action: 'product_revision.approve',
      entityType: 'ProductRevision',
      entityId: revisionId,
      metadata: { productKey: revision.product.productKey, revisionNumber: revision.revisionNumber },
    });
    return toResponse(updated);
  });
}

/** Xuất bản phiên bản đã duyệt; phiên bản đang xuất bản trước đó (nếu có) chuyển sang ARCHIVED. */
export async function publishProductRevision(staff: StaffContext, revisionId: string, now: Date = new Date()): Promise<RevisionActionResponse> {
  authorize(staff, 'content.publish');
  const result = await getDb().$transaction(async (tx) => {
    const revision = await loadRevision(tx, revisionId);
    if (revision.status !== 'APPROVED') throw conflict(`Chỉ xuất bản được phiên bản đã duyệt (hiện tại: ${revision.status}).`);
    await assertNoBlockingIssues(tx, { productId: revision.productId });

    const previousId = revision.product.publishedRevisionId;
    if (previousId) {
      await tx.productRevision.update({ where: { id: previousId }, data: { status: 'ARCHIVED', archivedAt: now } });
    }
    const updated = await tx.productRevision.update({
      where: { id: revisionId },
      data: { status: 'PUBLISHED', publishedById: staff.staffId, publishedAt: now },
      select: revisionSelect,
    });
    await tx.product.update({ where: { id: revision.productId }, data: { publishedRevisionId: revisionId } });
    // Giá đệm không phụ thuộc nội dung, nhưng xóa để lần xem kế tiếp lấy giá mới cùng nội dung mới.
    await tx.offerCache.deleteMany({ where: { productId: revision.productId } });
    await recordAudit(tx, {
      actor: staff,
      action: 'product_revision.publish',
      entityType: 'ProductRevision',
      entityId: revisionId,
      metadata: { productKey: revision.product.productKey, revisionNumber: revision.revisionNumber, previousRevisionId: previousId },
    });
    return toResponse(updated);
  });
  await purgeProduct(result.productKey);
  return result;
}

/** Lưu trữ phiên bản. Nếu đó là phiên bản đang xuất bản, sản phẩm bị gỡ khỏi website. */
export async function archiveProductRevision(staff: StaffContext, revisionId: string, now: Date = new Date()): Promise<RevisionActionResponse> {
  authorize(staff, 'content.archive');
  const { response, wasPublished } = await getDb().$transaction(async (tx) => {
    const revision = await loadRevision(tx, revisionId);
    if (revision.status === 'ARCHIVED') throw conflict('Phiên bản đã được lưu trữ.');
    const wasPublished = revision.product.publishedRevisionId === revisionId;
    if (wasPublished) {
      await tx.product.update({ where: { id: revision.productId }, data: { publishedRevisionId: null } });
      await tx.offerCache.deleteMany({ where: { productId: revision.productId } });
    }
    const updated = await tx.productRevision.update({
      where: { id: revisionId },
      data: { status: 'ARCHIVED', archivedAt: now },
      select: revisionSelect,
    });
    await recordAudit(tx, {
      actor: staff,
      action: 'product_revision.archive',
      entityType: 'ProductRevision',
      entityId: revisionId,
      metadata: { productKey: revision.product.productKey, unpublished: wasPublished },
    });
    return { response: toResponse(updated), wasPublished };
  });
  // Thu hồi nội dung: xóa ngay cache công khai của sản phẩm (sau khi transaction đã commit).
  if (wasPublished) await purgeProduct(response.productKey);
  return response;
}
