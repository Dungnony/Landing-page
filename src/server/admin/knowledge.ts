import 'server-only';
import { randomBytes } from 'node:crypto';
import type { Prisma } from '@/generated/prisma/client';
import type { KnowledgeType } from '@/generated/prisma/enums';
import type {
  AdminCompareResponse,
  AdminKnowledgeCreate,
  AdminKnowledgeDetail,
  AdminKnowledgeListItem,
  FieldChange,
  KnowledgeDraftContent,
  KnowledgeScope,
} from '@/lib/admin-contracts';
import type { KnowledgeVersionActionResponse } from '@/lib/contracts';
import { recordAudit } from '../audit';
import { authorize, type StaffContext } from '../auth/staff';
import { getDb, type Tx } from '../db/client';
import { AppError } from '../errors';
import { createKnowledgeVersion } from '../knowledge/versions';
import { issueSelect, toAdminIssue } from './issues';
import { iso, lower, slugify, staffRefSelect, toStaffRef } from './shared';

/**
 * Quản lý tri thức (FAQ, chính sách, cách dùng, bảo quản...). Phạm vi: một sản phẩm, một danh mục, hoặc chung.
 * Vòng đời phiên bản và quyền: src/server/knowledge/versions.ts (cùng service với pipeline nhập và chatbot).
 */

const TYPE_TO_DB: Record<AdminKnowledgeCreate['type'], KnowledgeType> = {
  usage: 'USAGE',
  storage: 'STORAGE',
  shelf_life: 'SHELF_LIFE',
  faq: 'FAQ',
  warning: 'WARNING',
  policy: 'POLICY',
};

type ScopeRow = { product: { productKey: string } | null; category: { categoryKey: string } | null };
const scopeOf = (e: ScopeRow): KnowledgeScope =>
  e.product ? { type: 'product', productKey: e.product.productKey } : e.category ? { type: 'category', categoryKey: e.category.categoryKey } : { type: 'general' };

export async function listKnowledgeAdmin(
  staff: StaffContext,
  query: { type?: AdminKnowledgeCreate['type']; scope?: 'product' | 'category' | 'general'; productKey?: string; categoryKey?: string; view?: 'published' | 'unpublished' | 'pending' | 'issues' },
): Promise<{ items: AdminKnowledgeListItem[] }> {
  authorize(staff, 'content.read');
  const where: Prisma.KnowledgeEntryWhereInput = {
    ...(query.type ? { type: TYPE_TO_DB[query.type] } : {}),
    ...(query.scope === 'product' ? { productId: { not: null } } : {}),
    ...(query.scope === 'category' ? { categoryId: { not: null } } : {}),
    ...(query.scope === 'general' ? { productId: null, categoryId: null } : {}),
    ...(query.productKey ? { product: { productKey: query.productKey } } : {}),
    ...(query.categoryKey ? { category: { categoryKey: query.categoryKey } } : {}),
    ...(query.view === 'published' ? { publishedVersionId: { not: null } } : {}),
    ...(query.view === 'unpublished' ? { publishedVersionId: null } : {}),
    ...(query.view === 'pending' ? { versions: { some: { status: { in: ['DRAFT', 'APPROVED'] } } } } : {}),
    ...(query.view === 'issues' ? { issues: { some: { status: 'OPEN', blocking: true } } } : {}),
  };
  const rows = await getDb().knowledgeEntry.findMany({
    where,
    orderBy: [{ type: 'asc' }, { entryKey: 'asc' }],
    take: 1000,
    select: {
      entryKey: true,
      type: true,
      policyKind: true,
      product: { select: { productKey: true } },
      category: { select: { categoryKey: true } },
      publishedVersion: { select: { versionNumber: true } },
      versions: { orderBy: { versionNumber: 'desc' }, take: 1, select: { id: true, versionNumber: true, status: true, title: true } },
      issues: { where: { status: 'OPEN' }, select: { blocking: true } },
    },
  });
  return {
    items: rows.map((e) => {
      const latest = e.versions[0];
      return {
        entryKey: e.entryKey,
        type: lower(e.type),
        scope: scopeOf(e),
        policyKind: e.policyKind,
        title: latest?.title ?? e.entryKey,
        publishedVersionNumber: e.publishedVersion?.versionNumber ?? null,
        latestVersion: latest ? { versionId: latest.id, versionNumber: latest.versionNumber, status: lower(latest.status) } : null,
        issues: { open: e.issues.length, blocking: e.issues.filter((i) => i.blocking).length },
      };
    }),
  };
}

const versionSelect = {
  id: true,
  versionNumber: true,
  status: true,
  title: true,
  content: true,
  sourceUrl: true,
  sourceSection: true,
  sourceSnapshotId: true,
  changeNote: true,
  createdAt: true,
  approvedAt: true,
  publishedAt: true,
  archivedAt: true,
  createdBy: { select: staffRefSelect },
  approvedBy: { select: staffRefSelect },
  publishedBy: { select: staffRefSelect },
  sourceSnapshot: { select: { id: true, sourceKey: true, url: true, httpStatus: true, fetchedAt: true, contentSha256: true } },
} as const;

export async function getKnowledgeAdmin(staff: StaffContext, entryKey: string): Promise<AdminKnowledgeDetail> {
  authorize(staff, 'content.read');
  const e = await getDb().knowledgeEntry.findUnique({
    where: { entryKey },
    select: {
      entryKey: true,
      type: true,
      policyKind: true,
      publishedVersionId: true,
      product: { select: { productKey: true } },
      category: { select: { categoryKey: true } },
      versions: { orderBy: { versionNumber: 'desc' }, select: versionSelect },
      issues: { orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], select: issueSelect },
      _count: { select: { faqFromTurns: true } },
    },
  });
  if (!e) throw new AppError('NOT_FOUND', 'Không tìm thấy mục tri thức.');
  return {
    entryKey: e.entryKey,
    type: lower(e.type),
    scope: scopeOf(e),
    policyKind: e.policyKind,
    publishedVersionId: e.publishedVersionId,
    versions: e.versions.map((v) => ({
      versionId: v.id,
      versionNumber: v.versionNumber,
      status: lower(v.status),
      title: v.title,
      content: v.content,
      sourceUrl: v.sourceUrl,
      sourceSection: v.sourceSection,
      source: v.sourceSnapshot
        ? { snapshotId: v.sourceSnapshot.id, sourceKey: v.sourceSnapshot.sourceKey, url: v.sourceSnapshot.url, httpStatus: v.sourceSnapshot.httpStatus, fetchedAt: v.sourceSnapshot.fetchedAt.toISOString(), contentSha256: v.sourceSnapshot.contentSha256 }
        : null,
      changeNote: v.changeNote,
      createdBy: toStaffRef(v.createdBy),
      createdAt: v.createdAt.toISOString(),
      approvedBy: toStaffRef(v.approvedBy),
      approvedAt: iso(v.approvedAt),
      publishedBy: toStaffRef(v.publishedBy),
      publishedAt: iso(v.publishedAt),
      archivedAt: iso(v.archivedAt),
    })),
    issues: e.issues.map(toAdminIssue),
    fromChatQuestions: e._count.faqFromTurns,
  };
}

/** Phạm vi -> khóa ngoại. Sản phẩm / danh mục phải tồn tại (có thể chưa xuất bản: tri thức chỉ hiển thị khi cả hai cùng công khai). */
async function resolveScope(tx: Tx, scope: KnowledgeScope): Promise<{ productId: string | null; categoryId: string | null }> {
  if (scope.type === 'product') {
    const p = await tx.product.findUnique({ where: { productKey: scope.productKey }, select: { id: true } });
    if (!p) throw new AppError('VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', { details: [{ path: 'scope.productKey', message: 'Không có sản phẩm này' }] });
    return { productId: p.id, categoryId: null };
  }
  if (scope.type === 'category') {
    const c = await tx.category.findUnique({ where: { categoryKey: scope.categoryKey }, select: { id: true } });
    if (!c) throw new AppError('VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', { details: [{ path: 'scope.categoryKey', message: 'Không có danh mục này' }] });
    return { productId: null, categoryId: c.id };
  }
  return { productId: null, categoryId: null };
}

/**
 * Tạo mục tri thức mới kèm bản nháp #1 (một transaction, có nhật ký).
 * `onCreated` chạy trong cùng transaction (ví dụ gắn câu hỏi chat đã tạo ra FAQ này).
 */
export async function createKnowledgeEntry(
  staff: StaffContext,
  input: AdminKnowledgeCreate,
  onCreated?: (tx: Tx, entry: { id: string; entryKey: string }) => Promise<void>,
): Promise<KnowledgeVersionActionResponse> {
  authorize(staff, 'content.write');
  if (input.policyKind && input.scope.type !== 'general') {
    throw new AppError('VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', { details: [{ path: 'policyKind', message: 'Chỉ dùng cho tri thức chung' }] });
  }
  const entryKey = `${input.type.replace('_', '-')}-${slugify(input.content.title, 60) || 'muc'}-${randomBytes(3).toString('hex')}`;
  return getDb().$transaction(async (tx) => {
    const scope = await resolveScope(tx, input.scope);
    const entry = await tx.knowledgeEntry.create({
      data: { entryKey, type: TYPE_TO_DB[input.type], ...scope, policyKind: input.scope.type === 'general' ? input.policyKind : null },
      select: { id: true, entryKey: true },
    });
    const version = await tx.knowledgeVersion.create({
      data: { entryId: entry.id, versionNumber: 1, createdById: staff.staffId, ...input.content },
      select: { id: true, versionNumber: true, status: true },
    });
    await recordAudit(tx, {
      actor: staff,
      action: 'knowledge_entry.create',
      entityType: 'KnowledgeEntry',
      entityId: entry.id,
      metadata: { entryKey, type: input.type, scope: input.scope, versionId: version.id },
    });
    if (onCreated) await onCreated(tx, entry);
    return { versionId: version.id, entryKey, versionNumber: version.versionNumber, status: 'draft' as const };
  });
}

/** Bản nháp mới cho mục đã có: sao chép từ phiên bản cũ hoặc nội dung mới. Mỗi mục tối đa một bản nháp đang mở. */
export async function createKnowledgeDraft(staff: StaffContext, entryKey: string, body: { fromVersionId: string } | { content: KnowledgeDraftContent }) {
  authorize(staff, 'content.write');
  const db = getDb();
  const entry = await db.knowledgeEntry.findUnique({ where: { entryKey }, select: { id: true, versions: { where: { status: 'DRAFT' }, select: { versionNumber: true } } } });
  if (!entry) throw new AppError('NOT_FOUND', 'Không tìm thấy mục tri thức.');
  if (entry.versions.length) throw new AppError('CONFLICT', `Mục này đã có bản nháp #${entry.versions[0]!.versionNumber}; hãy sửa bản đó.`);
  if ('fromVersionId' in body) {
    const from = await db.knowledgeVersion.findFirst({ where: { id: body.fromVersionId, entryId: entry.id }, select: versionSelect });
    if (!from) throw new AppError('NOT_FOUND', 'Không tìm thấy phiên bản nguồn của mục này.');
    return createKnowledgeVersion(staff, entryKey, {
      title: from.title,
      content: from.content,
      sourceUrl: from.sourceUrl,
      sourceSection: from.sourceSection,
      sourceSnapshotId: from.sourceSnapshotId,
      changeNote: `Sao chép từ phiên bản #${from.versionNumber}`,
    });
  }
  return createKnowledgeVersion(staff, entryKey, body.content);
}

export async function compareKnowledgeVersions(staff: StaffContext, fromId: string, toId: string): Promise<AdminCompareResponse> {
  authorize(staff, 'content.read');
  const rows = await getDb().knowledgeVersion.findMany({ where: { id: { in: [fromId, toId] } }, select: { ...versionSelect, entryId: true } });
  const from = rows.find((r) => r.id === fromId);
  const to = rows.find((r) => r.id === toId);
  if (!from || !to) throw new AppError('NOT_FOUND', 'Không tìm thấy phiên bản.');
  if (from.entryId !== to.entryId) throw new AppError('VALIDATION_ERROR', 'Hai phiên bản phải thuộc cùng một mục tri thức.');
  const changes: FieldChange[] = [];
  const fields: [keyof typeof from & string, string][] = [
    ['title', 'Tiêu đề'],
    ['content', 'Nội dung'],
    ['sourceUrl', 'Nguồn'],
    ['sourceSection', 'Mục trong nguồn'],
  ];
  for (const [field, label] of fields) {
    const a = (from[field] as string | null) || null;
    const b = (to[field] as string | null) || null;
    if (a !== b) changes.push({ field, label, change: a === null ? 'added' : b === null ? 'removed' : 'changed', before: a, after: b });
  }
  return { from: { id: from.id, number: from.versionNumber, status: lower(from.status) }, to: { id: to.id, number: to.versionNumber, status: lower(to.status) }, changes };
}
