import 'server-only';
import { z } from 'zod';
import { HttpsUrlSchema, type KnowledgeVersionActionResponse } from '@/lib/contracts';
import { recordAudit } from '../audit';
import { authorize, type StaffContext } from '../auth/staff';
import { getDb, type Tx } from '../db/client';
import { AppError, isUniqueViolation } from '../errors';
import { CacheTags, purgePublicCache } from '../public-cache';
import { assertNoBlockingIssues } from '../admin/shared';

/** Quy trình phiên bản tri thức, cùng quy tắc với phiên bản sản phẩm (src/server/catalog/revisions.ts). */

export const KnowledgeContentSchema = z.strictObject({
  title: z.string().trim().min(1).max(300),
  content: z.string().trim().min(1).max(20_000),
  /** Mỗi thông tin thực tế phải có nguồn. */
  sourceUrl: HttpsUrlSchema,
  sourceSection: z.string().trim().max(300).nullable().default(null),
  sourceSnapshotId: z.uuid().nullable().default(null),
  changeNote: z.string().trim().max(500).nullable().default(null),
});
export type KnowledgeContentInput = z.input<typeof KnowledgeContentSchema>;

export type KnowledgeVersionResult = KnowledgeVersionActionResponse;

function parseContent(input: unknown) {
  const result = KnowledgeContentSchema.safeParse(input);
  if (result.success) return result.data;
  throw new AppError('VALIDATION_ERROR', 'Nội dung tri thức không hợp lệ.', {
    details: result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  });
}

async function lockVersion(tx: Tx, versionId: string) {
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM app."KnowledgeVersion" WHERE id = ${versionId}::uuid FOR UPDATE`;
  if (!locked.length) throw new AppError('NOT_FOUND', 'Không tìm thấy phiên bản.');
  return tx.knowledgeVersion.findUniqueOrThrow({
    where: { id: versionId },
    select: { id: true, entryId: true, versionNumber: true, status: true, entry: { select: { entryKey: true, publishedVersionId: true, product: { select: { productKey: true } } } } },
  });
}

/** Tag cache bị ảnh hưởng khi tri thức đổi: chính sách, danh mục và trang sản phẩm liên quan (nếu có). */
const knowledgeCacheTags = (productKey: string | undefined) => [CacheTags.policies, CacheTags.catalog, ...(productKey ? [CacheTags.product(productKey)] : [])];

const result = (v: { id: string; versionNumber: number; status: string }, entryKey: string): KnowledgeVersionResult => ({
  versionId: v.id,
  entryKey,
  versionNumber: v.versionNumber,
  status: v.status.toLowerCase() as KnowledgeVersionActionResponse['status'],
});

export async function createKnowledgeVersion(staff: StaffContext | null, entryKey: string, input: KnowledgeContentInput): Promise<KnowledgeVersionResult> {
  if (staff) authorize(staff, 'content.write');
  const content = parseContent(input);
  const db = getDb();
  const entry = await db.knowledgeEntry.findUnique({ where: { entryKey }, select: { id: true } });
  if (!entry) throw new AppError('NOT_FOUND', 'Không tìm thấy mục tri thức.');
  try {
    return await db.$transaction(async (tx) => {
      const last = await tx.knowledgeVersion.findFirst({ where: { entryId: entry.id }, orderBy: { versionNumber: 'desc' }, select: { versionNumber: true } });
      const created = await tx.knowledgeVersion.create({
        data: { entryId: entry.id, versionNumber: (last?.versionNumber ?? 0) + 1, createdById: staff?.staffId ?? null, ...content },
      });
      await recordAudit(tx, { actor: staff, action: 'knowledge_version.create', entityType: 'KnowledgeVersion', entityId: created.id, metadata: { entryKey } });
      return result(created, entryKey);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('CONFLICT', 'Có phiên bản khác vừa được tạo cùng lúc; hãy thử lại.');
    throw error;
  }
}

/** Sửa bản nháp tri thức. Chỉ được khi phiên bản còn DRAFT (database cũng chặn). */
export async function updateKnowledgeDraft(staff: StaffContext, versionId: string, input: KnowledgeContentInput): Promise<KnowledgeVersionResult> {
  authorize(staff, 'content.write');
  const content = parseContent(input);
  return getDb().$transaction(async (tx) => {
    const version = await lockVersion(tx, versionId);
    if (version.status !== 'DRAFT') throw new AppError('CONFLICT', 'Chỉ sửa được phiên bản nháp; hãy tạo phiên bản mới.');
    const updated = await tx.knowledgeVersion.update({ where: { id: versionId }, data: content });
    await recordAudit(tx, { actor: staff, action: 'knowledge_version.update', entityType: 'KnowledgeVersion', entityId: versionId, metadata: { entryKey: version.entry.entryKey } });
    return result(updated, version.entry.entryKey);
  });
}

export async function approveKnowledgeVersion(staff: StaffContext, versionId: string, now: Date = new Date()): Promise<KnowledgeVersionResult> {
  authorize(staff, 'content.approve');
  return getDb().$transaction(async (tx) => {
    const version = await lockVersion(tx, versionId);
    if (version.status !== 'DRAFT') throw new AppError('CONFLICT', `Phiên bản đang ở trạng thái ${version.status}, không duyệt được.`);
    await assertNoBlockingIssues(tx, { knowledgeEntryId: version.entryId });
    const updated = await tx.knowledgeVersion.update({ where: { id: versionId }, data: { status: 'APPROVED', approvedById: staff.staffId, approvedAt: now } });
    await recordAudit(tx, { actor: staff, action: 'knowledge_version.approve', entityType: 'KnowledgeVersion', entityId: versionId });
    return result(updated, version.entry.entryKey);
  });
}

export async function publishKnowledgeVersion(staff: StaffContext, versionId: string, now: Date = new Date()): Promise<KnowledgeVersionResult> {
  authorize(staff, 'content.publish');
  const published = await getDb().$transaction(async (tx) => {
    const version = await lockVersion(tx, versionId);
    if (version.status !== 'APPROVED') throw new AppError('CONFLICT', `Chỉ xuất bản được phiên bản đã duyệt (hiện tại: ${version.status}).`);
    await assertNoBlockingIssues(tx, { knowledgeEntryId: version.entryId });
    const previousId = version.entry.publishedVersionId;
    if (previousId) await tx.knowledgeVersion.update({ where: { id: previousId }, data: { status: 'ARCHIVED', archivedAt: now } });
    const updated = await tx.knowledgeVersion.update({ where: { id: versionId }, data: { status: 'PUBLISHED', publishedById: staff.staffId, publishedAt: now } });
    await tx.knowledgeEntry.update({ where: { id: version.entryId }, data: { publishedVersionId: versionId } });
    await recordAudit(tx, {
      actor: staff,
      action: 'knowledge_version.publish',
      entityType: 'KnowledgeVersion',
      entityId: versionId,
      metadata: { entryKey: version.entry.entryKey, previousVersionId: previousId },
    });
    return { response: result(updated, version.entry.entryKey), tags: knowledgeCacheTags(version.entry.product?.productKey) };
  });
  await purgePublicCache(published.tags);
  return published.response;
}

/** Thu hồi (lưu trữ) phiên bản. Nếu đang xuất bản: gỡ khỏi website, chatbot và cache ngay. */
export async function archiveKnowledgeVersion(staff: StaffContext, versionId: string, now: Date = new Date()): Promise<KnowledgeVersionResult> {
  authorize(staff, 'content.archive');
  const { response, wasPublished, tags } = await getDb().$transaction(async (tx) => {
    const version = await lockVersion(tx, versionId);
    if (version.status === 'ARCHIVED') throw new AppError('CONFLICT', 'Phiên bản đã được lưu trữ.');
    const wasPublished = version.entry.publishedVersionId === versionId;
    if (wasPublished) await tx.knowledgeEntry.update({ where: { id: version.entryId }, data: { publishedVersionId: null } });
    const updated = await tx.knowledgeVersion.update({ where: { id: versionId }, data: { status: 'ARCHIVED', archivedAt: now } });
    await recordAudit(tx, {
      actor: staff,
      action: 'knowledge_version.archive',
      entityType: 'KnowledgeVersion',
      entityId: versionId,
      metadata: { entryKey: version.entry.entryKey, unpublished: wasPublished },
    });
    return { response: result(updated, version.entry.entryKey), wasPublished, tags: knowledgeCacheTags(version.entry.product?.productKey) };
  });
  // Thu hồi: xóa ngay cache công khai. Retrieval của chatbot đọc thẳng database nên không dùng bản cũ;
  // câu trả lời cũ trích phiên bản này bị findRevokedEvidence loại khỏi lịch sử ở lượt kế tiếp.
  if (wasPublished) await purgePublicCache(tags);
  return response;
}
