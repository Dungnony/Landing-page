/**
 * Trang quản trị: kiểm tra phân quyền và quy trình bằng REQUEST TRỰC TIẾP tới route /api/admin/* (không qua giao diện).
 * Route thật + service thật + PostgreSQL thật (PGlite, role hwin_app). Chỉ bước xác minh chữ ký token Supabase được thay
 * bằng verifier giả (header x-test-user), như tests/db/auth.test.ts.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerifiedIdentity } from '@/server/auth/verify';

vi.mock('@/server/auth/verify', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/server/auth/verify')>();
  return {
    ...original,
    supabaseIdentityVerifier: async (request: Request): Promise<VerifiedIdentity | null> => {
      const raw = request.headers.get('x-test-user');
      return raw ? (JSON.parse(raw) as VerifiedIdentity) : null;
    },
  };
});
const cdn = vi.hoisted(() => ({ addCacheTag: vi.fn(async (_tags: string | string[]) => {}), dangerouslyDeleteByTag: vi.fn(async (_tags: string | string[]) => {}) }));
vi.mock('@vercel/functions', async (importOriginal) => ({ ...(await importOriginal<typeof import('@vercel/functions')>()), ...cdn }));

const products = await import('@/app/api/admin/products/route');
const productDetail = await import('@/app/api/admin/products/[productKey]/route');
const productRevisions = await import('@/app/api/admin/products/[productKey]/revisions/route');
const revision = await import('@/app/api/admin/product-revisions/[revisionId]/route');
const revisionCompare = await import('@/app/api/admin/product-revisions/compare/route');
const approveRevision = await import('@/app/api/admin/product-revisions/[revisionId]/approve/route');
const publishRevision = await import('@/app/api/admin/product-revisions/[revisionId]/publish/route');
const archiveRevision = await import('@/app/api/admin/product-revisions/[revisionId]/archive/route');
const categories = await import('@/app/api/admin/categories/route');
const category = await import('@/app/api/admin/categories/[categoryKey]/route');
const archiveCategoryRoute = await import('@/app/api/admin/categories/[categoryKey]/archive/route');
const issues = await import('@/app/api/admin/issues/route');
const resolveIssueRoute = await import('@/app/api/admin/issues/[issueId]/resolve/route');
const knowledge = await import('@/app/api/admin/knowledge/route');
const knowledgeDetail = await import('@/app/api/admin/knowledge/[entryKey]/route');
const knowledgeVersions = await import('@/app/api/admin/knowledge/[entryKey]/versions/route');
const knowledgeVersion = await import('@/app/api/admin/knowledge-versions/[versionId]/route');
const approveKnowledge = await import('@/app/api/admin/knowledge-versions/[versionId]/approve/route');
const publishKnowledge = await import('@/app/api/admin/knowledge-versions/[versionId]/publish/route');
const archiveKnowledge = await import('@/app/api/admin/knowledge-versions/[versionId]/archive/route');
const leads = await import('@/app/api/admin/leads/route');
const lead = await import('@/app/api/admin/leads/[leadId]/route');
const leadNotes = await import('@/app/api/admin/leads/[leadId]/notes/route');
const unanswered = await import('@/app/api/admin/chat/unanswered/route');
const faqFromTurn = await import('@/app/api/admin/chat/unanswered/[turnId]/faq/route');
const dismissTurnRoute = await import('@/app/api/admin/chat/unanswered/[turnId]/dismiss/route');
const usage = await import('@/app/api/admin/chat/usage/route');
const staffRoute = await import('@/app/api/admin/staff/route');
const staffMember = await import('@/app/api/admin/staff/[staffId]/route');
const audit = await import('@/app/api/admin/audit/route');
const previewLogin = await import('@/app/api/admin/auth/preview-login/route');
const authConfig = await import('@/app/api/admin/auth/config/route');
const publicProduct = await import('@/app/api/products/[productKey]/route');
const { searchKnowledge } = await import('@/server/retrieval/service');
const { createProductRevision } = await import('@/server/catalog/revisions');
const { updateStaff } = await import('@/server/admin/staff');
const { FOOD_CONTENT, createCategory, createProduct, createStaff, staffContext, connectTestDb } = await import('./fixtures');
const { startTestDatabase } = await import('./harness');

type TestDatabase = Awaited<ReturnType<typeof startTestDatabase>>;
let t: TestDatabase;
beforeAll(async () => {
  t = await startTestDatabase();
}, 60_000);
afterAll(async () => t?.close());
beforeEach(async () => {
  await t.reset();
  connectTestDb(t.prisma);
  cdn.dangerouslyDeleteByTag.mockClear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

// ---------- Công cụ gọi route ----------

const BASE = 'http://localhost:3000';
type User = { id: string } | null;
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

function req(user: User, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined || method !== 'GET' ? { 'content-type': 'application/json' } : {}),
      ...(user ? { 'x-test-user': JSON.stringify({ userId: user.id, email: null }) } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : method !== 'GET' ? { body: '{}' } : {}),
  });
}
async function call(handler: unknown, user: User, method: string, path: string, params: Record<string, string> = {}, body?: unknown) {
  const response = await (handler as Handler)(req(user, method, path, body), { params: Promise.resolve(params) });
  const json = (await response.json().catch(() => null)) as Record<string, unknown> & { error?: { code: string } };
  return { status: response.status, json, code: json?.error?.code ?? 'OK' };
}

// ---------- Dữ liệu ----------

async function setup() {
  const [admin, editor, support, support2] = await Promise.all([
    createStaff(t.prisma, 'ADMIN'),
    createStaff(t.prisma, 'EDITOR'),
    createStaff(t.prisma, 'SUPPORT'),
    createStaff(t.prisma, 'SUPPORT'),
  ]);
  const food = await createCategory(t.prisma, 'food', 'FOOD');
  const product = await createProduct(t.prisma, food.id, 'muoi-xuyen-tieu');
  return { admin, editor, support, support2, food, product };
}

async function openConflict(productId: string, code = 'auto:AUTO-001') {
  return t.prisma.contentIssue.create({
    data: { productId, code, kind: 'CONFLICT', field: 'net_weight', detail: 'Nguồn ghi 100gr và 200gr', blocking: true, evidence: [{ value: '100gr' }, { value: '200gr' }] },
  });
}

async function createLeadRow(extra: Record<string, unknown> = {}) {
  return t.prisma.lead.create({ data: { fullName: 'Nguyễn Văn A', phone: '0968689785', email: 'khach@example.com', consentAt: new Date(), privacyVersion: '2026-11-16', ...extra } });
}

// ============================================================================

describe('sản phẩm: soạn nháp, nguồn, cờ dữ liệu, so sánh, duyệt / xuất bản / thu hồi', () => {
  it('Editor soạn và sửa nháp; không duyệt, xuất bản, thu hồi hay đóng cờ được', async () => {
    const { editor, product } = await setup();
    const created = await call(productRevisions.POST, editor, 'POST', '/x', { productKey: 'muoi-xuyen-tieu' }, { content: FOOD_CONTENT });
    expect(created.status).toBe(201);
    const revisionId = created.json.revisionId as string;

    const patched = await call(revision.PATCH, editor, 'PATCH', '/x', { revisionId }, { content: { ...FOOD_CONTENT, shortDescription: 'Gia vị chấm hải sản' } });
    expect(patched.status).toBe(200);
    // Sai loại thuộc tính (thông số chảo cho Food) bị từ chối theo loại sản phẩm.
    const wrongType = await call(revision.PATCH, editor, 'PATCH', '/x', { revisionId }, {
      content: { ...FOOD_CONTENT, attributes: [{ key: 'stove_types', label: 'Loại bếp', value: 'Bếp từ', sourceUrl: 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/' }] },
    });
    expect(wrongType.code).toBe('VALIDATION_ERROR');

    for (const handler of [approveRevision.POST, publishRevision.POST, archiveRevision.POST]) {
      expect((await call(handler, editor, 'POST', '/x', { revisionId })).code).toBe('FORBIDDEN');
    }
    const issue = await openConflict(product.id);
    expect((await call(resolveIssueRoute.POST, editor, 'POST', '/x', { issueId: issue.id }, { resolution: 'Tôi tự đóng' })).code).toBe('FORBIDDEN');
    expect((await t.prisma.productRevision.findUniqueOrThrow({ where: { id: revisionId } })).status).toBe('DRAFT');
  });

  it('Support không đọc hay soạn nội dung', async () => {
    const { support } = await setup();
    expect((await call(products.GET, support, 'GET', '/api/admin/products')).code).toBe('FORBIDDEN');
    expect((await call(productRevisions.POST, support, 'POST', '/x', { productKey: 'muoi-xuyen-tieu' }, { content: FOOD_CONTENT })).code).toBe('FORBIDDEN');
    expect((await call(knowledge.GET, support, 'GET', '/api/admin/knowledge')).code).toBe('FORBIDDEN');
    expect((await call(knowledge.POST, support, 'POST', '/x', {}, { type: 'faq', scope: { type: 'general' }, content: { title: 'A', content: 'B', sourceUrl: 'https://hwingroup.com/' } })).code).toBe('FORBIDDEN');
  });

  it('cờ mâu thuẫn chặn duyệt và xuất bản tới khi Admin đóng cờ kèm ghi chú', async () => {
    const { admin, editor, product } = await setup();
    const draft = await createProductRevision(staffContext(editor), 'muoi-xuyen-tieu', FOOD_CONTENT);
    const issue = await openConflict(product.id);

    // Danh sách và chi tiết hiển thị cờ đang chặn.
    const list = await call(products.GET, editor, 'GET', '/api/admin/products?view=issues');
    expect(list.json.items).toMatchObject([{ productKey: 'muoi-xuyen-tieu', issues: { open: 1, blocking: 1 } }]);

    const blocked = await call(approveRevision.POST, admin, 'POST', '/x', { revisionId: draft.revisionId });
    expect(blocked.code).toBe('CONFLICT');

    // Đóng cờ cần ghi chú.
    expect((await call(resolveIssueRoute.POST, admin, 'POST', '/x', { issueId: issue.id }, { resolution: '' })).code).toBe('VALIDATION_ERROR');
    expect((await call(resolveIssueRoute.POST, admin, 'POST', '/x', { issueId: issue.id }, {})).code).toBe('VALIDATION_ERROR');
    const resolved = await call(resolveIssueRoute.POST, admin, 'POST', '/x', { issueId: issue.id }, { resolution: 'Đã hỏi HWIN: lọ 100gr là quy cách đang bán.' });
    expect(resolved.json).toMatchObject({ status: 'resolved', resolvedBy: { staffId: admin.id }, resolution: 'Đã hỏi HWIN: lọ 100gr là quy cách đang bán.' });
    expect((await call(resolveIssueRoute.POST, admin, 'POST', '/x', { issueId: issue.id }, { resolution: 'đóng lần hai' })).code).toBe('CONFLICT');

    expect((await call(approveRevision.POST, admin, 'POST', '/x', { revisionId: draft.revisionId })).json.status).toBe('approved');
    expect((await call(publishRevision.POST, admin, 'POST', '/x', { revisionId: draft.revisionId })).json.status).toBe('published');

    // Nhật ký đóng cờ không chép ghi chú.
    const log = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'content_issue.resolve' } });
    expect(JSON.stringify(log.metadata)).not.toContain('HWIN');
  });

  it('database cũng chặn: ghi thẳng bằng SQL không xuất bản được khi còn cờ; cờ đã đóng không mở lại được', async () => {
    const { admin, editor, product } = await setup();
    const draft = await createProductRevision(staffContext(editor), 'muoi-xuyen-tieu', FOOD_CONTENT);
    await openConflict(product.id);
    const error = await t
      .as('hwin_app', (db) => db.query(`UPDATE app."ProductRevision" SET status = 'APPROVED', "approvedById" = $1, "approvedAt" = now() WHERE id = $2`, [admin.id, draft.revisionId]))
      .then(() => null, (e: Error) => e.message);
    expect(error).toContain('cờ dữ liệu');

    const issue = await t.prisma.contentIssue.findFirstOrThrow();
    // Đóng cờ không ghi chú / không người duyệt: CHECK chặn.
    const noNote = await t.as('hwin_app', (db) => db.query(`UPDATE app."ContentIssue" SET status = 'RESOLVED' WHERE id = $1`, [issue.id])).then(() => null, (e: Error) => e.message);
    expect(noNote).toContain('ContentIssue_resolved_check');
    await call(resolveIssueRoute.POST, admin, 'POST', '/x', { issueId: issue.id }, { resolution: 'Đã xác minh với HWIN' });
    const reopen = await t.as('hwin_app', (db) => db.query(`UPDATE app."ContentIssue" SET status = 'OPEN', resolution = NULL, "resolvedById" = NULL, "resolvedAt" = NULL WHERE id = $1`, [issue.id])).then(() => null, (e: Error) => e.message);
    expect(reopen).toContain('đã đóng');
    const del = await t.as('hwin_app', (db) => db.query(`DELETE FROM app."ContentIssue" WHERE id = $1`, [issue.id])).then(() => null, (e: Error) => e.message);
    expect(del).toBeTruthy();
  });

  it('cờ "thiếu" không chặn; Editor gắn cờ thủ công được', async () => {
    const { admin, editor } = await setup();
    const draft = await createProductRevision(staffContext(editor), 'muoi-xuyen-tieu', FOOD_CONTENT);
    const missing = await call(issues.POST, editor, 'POST', '/x', {}, { target: { type: 'product', productKey: 'muoi-xuyen-tieu' }, kind: 'missing', field: 'allergens', detail: 'Nguồn không ghi chất gây dị ứng' });
    expect(missing.status).toBe(201);
    expect(missing.json).toMatchObject({ blocking: false, createdBy: { staffId: editor.id } });
    expect((await call(approveRevision.POST, admin, 'POST', '/x', { revisionId: draft.revisionId })).json.status).toBe('approved');
    const conflict = await call(issues.POST, editor, 'POST', '/x', {}, { target: { type: 'product', productKey: 'muoi-xuyen-tieu' }, kind: 'conflict', field: 'net_weight', detail: 'Ảnh ghi 200gr, mô tả ghi 100gr' });
    expect(conflict.json.blocking).toBe(true);
    expect((await call(publishRevision.POST, admin, 'POST', '/x', { revisionId: draft.revisionId })).code).toBe('CONFLICT');
  });

  it('xem nguồn, trường còn thiếu, so sánh phiên bản; mỗi sản phẩm một bản nháp', async () => {
    const { admin, editor } = await setup();
    const snapshot = await t.prisma.sourceSnapshot.create({
      data: { sourceKey: 'product:muoi-xuyen-tieu', url: 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/', fetchedAt: new Date('2026-11-16T10:00:00Z'), contentSha256: 'a'.repeat(64) },
    });
    const v1 = await createProductRevision(staffContext(editor), 'muoi-xuyen-tieu', { ...FOOD_CONTENT, sourceSnapshotId: snapshot.id });
    await call(approveRevision.POST, admin, 'POST', '/x', { revisionId: v1.revisionId });
    await call(publishRevision.POST, admin, 'POST', '/x', { revisionId: v1.revisionId });

    const detail = await call(revision.GET, editor, 'GET', '/x', { revisionId: v1.revisionId });
    expect(detail.json.sources).toMatchObject([{ sourceKey: 'product:muoi-xuyen-tieu', contentSha256: 'a'.repeat(64) }]);
    expect((detail.json.missingFields as { key: string }[]).map((f) => f.key)).toEqual(expect.arrayContaining(['net_weight', 'ingredients', 'allergens']));
    expect(detail.json.allowedAttributeKeys).not.toContain('stove_types');

    const v2 = await call(productRevisions.POST, editor, 'POST', '/x', { productKey: 'muoi-xuyen-tieu' }, { fromRevisionId: v1.revisionId });
    expect(v2.json).toMatchObject({ status: 'draft', revisionNumber: 2 });
    expect((await call(productRevisions.POST, editor, 'POST', '/x', { productKey: 'muoi-xuyen-tieu' }, { fromRevisionId: v1.revisionId })).code).toBe('CONFLICT');
    await call(revision.PATCH, editor, 'PATCH', '/x', { revisionId: v2.json.revisionId as string }, {
      content: { ...FOOD_CONTENT, name: 'Muối Xuyên Tiêu 100gr', attributes: [...FOOD_CONTENT.attributes, { key: 'net_weight', label: 'Trọng lượng', value: '100gr', sourceUrl: 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/' }] },
    });
    const diff = await call(revisionCompare.GET, editor, 'GET', `/api/admin/product-revisions/compare?from=${v1.revisionId}&to=${v2.json.revisionId as string}`);
    expect(diff.json.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'name', change: 'changed', before: 'Muối Xuyên Tiêu', after: 'Muối Xuyên Tiêu 100gr' }),
        expect.objectContaining({ field: 'attributes.net_weight', change: 'added' }),
      ]),
    );
    const productView = await call(productDetail.GET, editor, 'GET', '/x', { productKey: 'muoi-xuyen-tieu' });
    expect((productView.json.revisions as { status: string }[]).map((r) => r.status)).toEqual(['draft', 'published']);
  });

  it('thu hồi phiên bản đang xuất bản: gỡ khỏi API công khai và xóa cache theo tag', async () => {
    const { admin, editor } = await setup();
    const v1 = await createProductRevision(staffContext(editor), 'muoi-xuyen-tieu', FOOD_CONTENT);
    await call(approveRevision.POST, admin, 'POST', '/x', { revisionId: v1.revisionId });
    await call(publishRevision.POST, admin, 'POST', '/x', { revisionId: v1.revisionId });
    const pub = (key: string) => (publicProduct.GET as Handler)(new Request(`${BASE}/api/products/${key}`), { params: Promise.resolve({ productKey: key }) });
    expect((await pub('muoi-xuyen-tieu')).status).toBe(200);
    cdn.dangerouslyDeleteByTag.mockClear();
    expect((await call(archiveRevision.POST, admin, 'POST', '/x', { revisionId: v1.revisionId })).json.status).toBe('archived');
    expect((await pub('muoi-xuyen-tieu')).status).toBe(404);
    expect(cdn.dangerouslyDeleteByTag).toHaveBeenCalledWith(expect.arrayContaining(['catalog', 'product:muoi-xuyen-tieu']));
  });

  it('danh mục: Editor chỉ sửa danh mục chưa xuất bản; Admin thu hồi danh mục gỡ sản phẩm khỏi website', async () => {
    const { admin, editor } = await setup();
    const draftCat = await createCategory(t.prisma, 'gia-dung', 'HOUSEWARE', false);
    expect((await call(category.PATCH, editor, 'PATCH', '/x', { categoryKey: 'food' }, { name: 'Đồ ăn' })).code).toBe('FORBIDDEN');
    expect((await call(category.PATCH, editor, 'PATCH', '/x', { categoryKey: draftCat.categoryKey }, { name: 'Gia dụng & Đời sống' })).json.name).toBe('Gia dụng & Đời sống');
    expect((await call(category.PATCH, admin, 'PATCH', '/x', { categoryKey: 'food' }, { description: 'Đặc sản' })).status).toBe(200);
    expect((await call(categories.GET, editor, 'GET', '/api/admin/categories')).json.items).toHaveLength(2);
    expect((await call(archiveCategoryRoute.POST, editor, 'POST', '/x', { categoryKey: 'food' })).code).toBe('FORBIDDEN');

    const v1 = await createProductRevision(staffContext(editor), 'muoi-xuyen-tieu', FOOD_CONTENT);
    await call(approveRevision.POST, admin, 'POST', '/x', { revisionId: v1.revisionId });
    await call(publishRevision.POST, admin, 'POST', '/x', { revisionId: v1.revisionId });
    expect((await call(archiveCategoryRoute.POST, admin, 'POST', '/x', { categoryKey: 'food' })).json.status).toBe('archived');
    const res = await (publicProduct.GET as Handler)(new Request(`${BASE}/api/products/muoi-xuyen-tieu`), { params: Promise.resolve({ productKey: 'muoi-xuyen-tieu' }) });
    expect(res.status).toBe(404);
  });
});

// ============================================================================

describe('tri thức: FAQ / chính sách, phạm vi, phiên bản, thu hồi', () => {
  const faq = (scope: Record<string, string>, title = 'Muối có cay không?') => ({
    type: 'faq',
    scope,
    content: { title, content: 'Vị cay vừa, thơm tiêu.', sourceUrl: 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/' },
  });

  async function publishProduct(admin: { id: string }, editor: { id: string }) {
    const v = await createProductRevision(staffContext(editor as never), 'muoi-xuyen-tieu', FOOD_CONTENT);
    await call(approveRevision.POST, admin, 'POST', '/x', { revisionId: v.revisionId });
    await call(publishRevision.POST, admin, 'POST', '/x', { revisionId: v.revisionId });
  }

  it('phạm vi danh mục: dùng cho sản phẩm trong danh mục, không lẫn vào tri thức chung; thu hồi gỡ khỏi truy xuất và cache', async () => {
    const { admin, editor } = await setup();
    await publishProduct(admin, editor);
    const created = await call(knowledge.POST, editor, 'POST', '/x', {}, faq({ type: 'category', categoryKey: 'food' }, 'Đồ ăn có giao lạnh không?'));
    expect(created.status).toBe(201);
    expect(created.json.status).toBe('draft');
    const versionId = created.json.versionId as string;

    // Bản nháp không dùng cho chatbot.
    expect((await searchKnowledge({ query: 'giao lạnh', productKey: 'muoi-xuyen-tieu', limit: null })).results).toEqual([]);
    await call(approveKnowledge.POST, admin, 'POST', '/x', { versionId });
    await call(publishKnowledge.POST, admin, 'POST', '/x', { versionId });

    const inProduct = await searchKnowledge({ query: 'giao lạnh', productKey: 'muoi-xuyen-tieu', limit: null });
    expect(inProduct.results).toMatchObject([{ scope: { type: 'category', categoryKey: 'food' }, productKey: null }]);
    expect((await searchKnowledge({ query: 'giao lạnh', productKey: null, limit: null })).results).toEqual([]);

    cdn.dangerouslyDeleteByTag.mockClear();
    expect((await call(archiveKnowledge.POST, admin, 'POST', '/x', { versionId })).json.status).toBe('archived');
    expect((await searchKnowledge({ query: 'giao lạnh', productKey: 'muoi-xuyen-tieu', limit: null })).results).toEqual([]);
    expect(cdn.dangerouslyDeleteByTag).toHaveBeenCalled();
  });

  it('phạm vi sản phẩm: thu hồi xóa cả cache trang sản phẩm; phạm vi chung có policyKind; sai phạm vi bị từ chối', async () => {
    const { admin, editor } = await setup();
    await publishProduct(admin, editor);
    const created = await call(knowledge.POST, editor, 'POST', '/x', {}, faq({ type: 'product', productKey: 'muoi-xuyen-tieu' }));
    const versionId = created.json.versionId as string;
    await call(approveKnowledge.POST, admin, 'POST', '/x', { versionId });
    await call(publishKnowledge.POST, admin, 'POST', '/x', { versionId });
    cdn.dangerouslyDeleteByTag.mockClear();
    await call(archiveKnowledge.POST, admin, 'POST', '/x', { versionId });
    expect(cdn.dangerouslyDeleteByTag).toHaveBeenCalledWith(expect.arrayContaining(['product:muoi-xuyen-tieu']));

    const policy = await call(knowledge.POST, editor, 'POST', '/x', {}, { ...faq({ type: 'general' }, 'Phí giao hàng'), type: 'policy', policyKind: 'shipping' });
    expect(policy.status).toBe(201);
    const bad = await call(knowledge.POST, editor, 'POST', '/x', {}, { ...faq({ type: 'product', productKey: 'muoi-xuyen-tieu' }), policyKind: 'shipping' });
    expect(bad.code).toBe('VALIDATION_ERROR');
    const noSource = await call(knowledge.POST, editor, 'POST', '/x', {}, { ...faq({ type: 'general' }), content: { title: 'A', content: 'B' } });
    expect(noSource.code).toBe('VALIDATION_ERROR');
  });

  it('phiên bản: sửa nháp, tạo phiên bản mới, xem nguồn và lịch sử; cờ chặn xuất bản tri thức', async () => {
    const { admin, editor } = await setup();
    const created = await call(knowledge.POST, editor, 'POST', '/x', {}, faq({ type: 'general' }, 'Đổi trả thế nào?'));
    const entryKey = created.json.entryKey as string;
    const v1 = created.json.versionId as string;
    expect((await call(knowledgeVersion.PATCH, editor, 'PATCH', '/x', { versionId: v1 }, { content: { title: 'Đổi trả thế nào?', content: 'Trong 7 ngày.', sourceUrl: 'https://hwingroup.com/ho-tro/' } })).status).toBe(200);
    const entry = await t.prisma.knowledgeEntry.findUniqueOrThrow({ where: { entryKey } });
    await t.prisma.contentIssue.create({ data: { knowledgeEntryId: entry.id, code: 'manual:x', kind: 'NEEDS_VERIFICATION', field: 'content', detail: 'Chưa rõ 7 hay 3 ngày', blocking: true } });
    expect((await call(approveKnowledge.POST, admin, 'POST', '/x', { versionId: v1 })).code).toBe('CONFLICT');
    const issue = await t.prisma.contentIssue.findFirstOrThrow({ where: { knowledgeEntryId: entry.id } });
    await call(resolveIssueRoute.POST, admin, 'POST', '/x', { issueId: issue.id }, { resolution: 'Trang hỗ trợ ghi 7 ngày' });
    await call(approveKnowledge.POST, admin, 'POST', '/x', { versionId: v1 });
    await call(publishKnowledge.POST, admin, 'POST', '/x', { versionId: v1 });
    expect((await call(knowledgeVersion.PATCH, editor, 'PATCH', '/x', { versionId: v1 }, { content: { title: 'x', content: 'y', sourceUrl: 'https://hwingroup.com/' } })).code).toBe('CONFLICT');

    const v2 = await call(knowledgeVersions.POST, editor, 'POST', '/x', { entryKey }, { fromVersionId: v1 });
    expect(v2.json).toMatchObject({ versionNumber: 2, status: 'draft' });
    const detail = await call(knowledgeDetail.GET, editor, 'GET', '/x', { entryKey });
    expect(detail.json).toMatchObject({ scope: { type: 'general' }, publishedVersionId: v1 });
    expect((detail.json.versions as { status: string; sourceUrl: string }[]).map((v) => [v.status, v.sourceUrl])).toEqual([
      ['draft', 'https://hwingroup.com/ho-tro/'],
      ['published', 'https://hwingroup.com/ho-tro/'],
    ]);
  });
});

// ============================================================================

describe('yêu cầu tư vấn: phạm vi Support, phân công, trạng thái, ghi chú', () => {
  it('Support chỉ thấy và thao tác yêu cầu được phân công cho mình; yêu cầu khác: 404', async () => {
    const { admin, support, support2 } = await setup();
    const mine = await createLeadRow({ assignedToId: support.id, status: 'ASSIGNED' });
    const other = await createLeadRow({ assignedToId: support2.id, status: 'ASSIGNED' });
    const unassigned = await createLeadRow();

    const list = await call(leads.GET, support, 'GET', '/api/admin/leads');
    expect((list.json.items as { leadId: string }[]).map((l) => l.leadId)).toEqual([mine.id]);
    expect((await call(leads.GET, support, 'GET', '/api/admin/leads?assignee=unassigned')).code).toBe('FORBIDDEN');
    expect((await call(leads.GET, support, 'GET', `/api/admin/leads?assignee=${support2.id}`)).code).toBe('FORBIDDEN');

    for (const id of [other.id, unassigned.id]) {
      expect((await call(lead.GET, support, 'GET', '/x', { leadId: id })).code).toBe('NOT_FOUND');
      expect((await call(lead.PATCH, support, 'PATCH', '/x', { leadId: id }, { action: 'close', closeReason: 'spam' })).code).toBe('NOT_FOUND');
      expect((await call(leadNotes.POST, support, 'POST', '/x', { leadId: id }, { body: 'ghi chú' })).code).toBe('NOT_FOUND');
    }
    // Support không tự phân công, không mở lại.
    expect((await call(lead.PATCH, support, 'PATCH', '/x', { leadId: unassigned.id }, { action: 'assign', assignedToId: support.id })).code).toBe('FORBIDDEN');
    expect((await call(lead.PATCH, support, 'PATCH', '/x', { leadId: mine.id }, { action: 'reopen' })).code).toBe('FORBIDDEN');
    // Admin thấy tất cả và lọc được.
    expect((await call(leads.GET, admin, 'GET', '/api/admin/leads')).json.items).toHaveLength(3);
    expect((await call(leads.GET, admin, 'GET', '/api/admin/leads?assignee=unassigned')).json.items).toMatchObject([{ leadId: unassigned.id }]);
    expect((await call(leads.GET, admin, 'GET', '/api/admin/leads?status=assigned')).json.items).toHaveLength(2);
  });

  it('phân công và ghi chú KHÔNG tự đặt "đã liên hệ"; chỉ thao tác của nhân viên mới đặt', async () => {
    const { admin, support } = await setup();
    const row = await createLeadRow();
    expect((await call(lead.PATCH, support, 'PATCH', '/x', { leadId: row.id }, { action: 'mark_contacted' })).code).toBe('NOT_FOUND');

    const assigned = await call(lead.PATCH, admin, 'PATCH', '/x', { leadId: row.id }, { action: 'assign', assignedToId: support.id });
    expect(assigned.json).toMatchObject({ status: 'assigned', assignedTo: { staffId: support.id }, contactedAt: null });
    const note = await call(leadNotes.POST, support, 'POST', '/x', { leadId: row.id }, { body: 'Khách hẹn gọi lại 15h' });
    expect(note.status).toBe(201);
    expect((await t.prisma.lead.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('ASSIGNED');

    const contacted = await call(lead.PATCH, support, 'PATCH', '/x', { leadId: row.id }, { action: 'mark_contacted' });
    expect(contacted.json).toMatchObject({ status: 'contacted', contactedBy: { staffId: support.id } });
    expect((await call(lead.PATCH, support, 'PATCH', '/x', { leadId: row.id }, { action: 'mark_contacted' })).code).toBe('CONFLICT');
    expect((await call(lead.PATCH, admin, 'PATCH', '/x', { leadId: row.id }, { action: 'assign', assignedToId: null })).code).toBe('CONFLICT');

    const closed = await call(lead.PATCH, support, 'PATCH', '/x', { leadId: row.id }, { action: 'close', closeReason: 'resolved' });
    expect(closed.json).toMatchObject({ status: 'closed', closeReason: 'resolved' });
    const reopened = await call(lead.PATCH, admin, 'PATCH', '/x', { leadId: row.id }, { action: 'reopen' });
    expect(reopened.json.status).toBe('contacted');

    const detail = await call(lead.GET, support, 'GET', '/x', { leadId: row.id });
    expect(detail.json.notes).toMatchObject([{ body: 'Khách hẹn gọi lại 15h', author: { staffId: support.id } }]);
    expect((detail.json.history as { action: string }[]).map((h) => h.action)).toEqual(['lead.assign', 'lead.note', 'lead.mark_contacted', 'lead.close', 'lead.reopen']);

    // Nhật ký không chứa PII của khách hay nội dung ghi chú.
    const logs = JSON.stringify(await t.prisma.auditLog.findMany({ where: { entityId: row.id }, select: { metadata: true } }));
    expect(logs).not.toMatch(/0968689785|Nguyễn|khach@example|15h/);
  });

  it('database chặn "đã liên hệ" không có người xác nhận; ghi chú chỉ thêm', async () => {
    const { support } = await setup();
    const row = await createLeadRow({ assignedToId: support.id, status: 'ASSIGNED' });
    const err = await t.as('hwin_app', (db) => db.query(`UPDATE app."Lead" SET status = 'CONTACTED' WHERE id = $1`, [row.id])).then(() => null, (e: Error) => e.message);
    expect(err).toContain('Lead_contacted_check');
    await call(leadNotes.POST, support, 'POST', '/x', { leadId: row.id }, { body: 'gọi lần 1' });
    const upd = await t.as('hwin_app', (db) => db.query(`UPDATE app."LeadNote" SET body = 'sửa'`)).then(() => null, (e: Error) => e.message);
    expect(upd).toBeTruthy();
  });

  it('Editor không xem lead; phân trang không trùng, không sót', async () => {
    const { admin, editor } = await setup();
    expect((await call(leads.GET, editor, 'GET', '/api/admin/leads')).code).toBe('FORBIDDEN');
    for (let i = 0; i < 5; i++) await createLeadRow({ createdAt: new Date(Date.UTC(2026, 10, 10 + i)) });
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await call(leads.GET, admin, 'GET', `/api/admin/leads?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...(page.json.items as { leadId: string }[]).map((l) => l.leadId));
      cursor = page.json.nextCursor as string | null;
      pages++;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(5);
    expect((await call(leads.GET, admin, 'GET', '/api/admin/leads?limit=500')).code).toBe('VALIDATION_ERROR');
  });
});

// ============================================================================

describe('chatbot: câu hỏi chưa trả lời được, FAQ nháp, usage', () => {
  async function turn(opts: { status?: 'COMPLETED' | 'FAILED'; kind?: string; toolErrors?: number; question: string; answer?: string; errorCode?: string }) {
    const session = await t.prisma.chatSession.create({ data: { ownerTokenHash: randomUUID().replace(/-/g, '').padEnd(64, '0'), expiresAt: new Date(Date.now() + 3_600_000) } });
    const row = await t.prisma.chatTurn.create({
      data: {
        sessionId: session.id,
        clientMessageId: randomUUID(),
        status: opts.status ?? 'COMPLETED',
        response: opts.status === 'FAILED' ? undefined : { kind: opts.kind ?? 'answer', answer: opts.answer ?? 'Câu trả lời của trợ lý.' },
        errorCode: opts.errorCode ?? null,
        toolErrors: opts.toolErrors ?? 0,
        model: 'test-model',
        promptVersion: 'hwin-chat-2.0.0',
        inputTokens: 100,
        outputTokens: 20,
        latencyMs: 1200,
        completedAt: new Date(),
      },
    });
    await t.prisma.chatMessage.create({ data: { sessionId: session.id, turnId: row.id, role: 'USER', content: opts.question } });
    return row;
  }

  it('nhóm lý do; câu hỏi được che PII khi đọc; lượt đã trả lời không xuất hiện; Support không xem được', async () => {
    const { editor, support } = await setup();
    const missing = await turn({ kind: 'insufficient_data', question: 'Muối có dùng cho trẻ em không? gọi 0912345678' });
    const ambiguous = await turn({ kind: 'clarify', question: 'Món kia giá bao nhiêu?' });
    const toolFail = await turn({ kind: 'insufficient_data', toolErrors: 1, question: 'Còn hàng không?' });
    const failed = await turn({ status: 'FAILED', errorCode: 'timeout', question: 'Chảo dùng bếp từ được không?' });
    await turn({ kind: 'answer', question: 'Muối giá bao nhiêu?' });

    const all = await call(unanswered.GET, editor, 'GET', '/api/admin/chat/unanswered');
    const byId = Object.fromEntries((all.json.items as { turnId: string; reason: string; question: string }[]).map((i) => [i.turnId, i]));
    expect(Object.keys(byId).sort()).toEqual([missing.id, ambiguous.id, toolFail.id, failed.id].sort());
    expect(byId[missing.id]).toMatchObject({ reason: 'missing_knowledge' });
    expect(byId[missing.id]!.question).not.toContain('0912345678');
    expect(byId[ambiguous.id]!.reason).toBe('ambiguous');
    expect(byId[toolFail.id]!.reason).toBe('tool_error');
    expect(byId[failed.id]).toMatchObject({ reason: 'tool_error', errorCode: 'timeout' });
    expect((await call(unanswered.GET, editor, 'GET', '/api/admin/chat/unanswered?reason=ambiguous')).json.items).toMatchObject([{ turnId: ambiguous.id }]);
    expect((await call(unanswered.GET, support, 'GET', '/api/admin/chat/unanswered')).code).toBe('FORBIDDEN');
  });

  it('tạo FAQ NHÁP từ câu hỏi: không tự duyệt/xuất bản, không chép câu trả lời AI; bỏ qua câu hỏi', async () => {
    const { editor } = await setup();
    const q = await turn({ kind: 'insufficient_data', question: 'Muối để được bao lâu?', answer: 'Mình chưa có thông tin này.' });
    const body = (content: string) => ({ scope: { type: 'product', productKey: 'muoi-xuyen-tieu' }, content: { title: 'Muối để được bao lâu?', content, sourceUrl: 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/' } });

    expect((await call(faqFromTurn.POST, editor, 'POST', '/x', { turnId: q.id }, body('Mình chưa có thông tin này.'))).code).toBe('VALIDATION_ERROR');
    const created = await call(faqFromTurn.POST, editor, 'POST', '/x', { turnId: q.id }, body('Hạn sử dụng 12 tháng theo bao bì.'));
    expect(created.status).toBe(201);
    expect(created.json.status).toBe('draft');
    const entry = await t.prisma.knowledgeEntry.findUniqueOrThrow({ where: { entryKey: created.json.entryKey as string }, select: { type: true, publishedVersionId: true, versions: { select: { status: true, createdById: true } } } });
    expect(entry).toMatchObject({ type: 'FAQ', publishedVersionId: null, versions: [{ status: 'DRAFT', createdById: editor.id }] });
    expect((await call(faqFromTurn.POST, editor, 'POST', '/x', { turnId: q.id }, body('Lần hai'))).code).toBe('CONFLICT');
    expect((await call(unanswered.GET, editor, 'GET', '/api/admin/chat/unanswered?review=faq_drafted')).json.items).toMatchObject([{ turnId: q.id, faqEntryKey: created.json.entryKey }]);

    const other = await turn({ kind: 'clarify', question: 'Cái này sao?' });
    expect((await call(dismissTurnRoute.POST, editor, 'POST', '/x', { turnId: other.id }, { note: 'Câu hỏi không rõ' })).json.reviewStatus).toBe('dismissed');
    expect((await call(unanswered.GET, editor, 'GET', '/api/admin/chat/unanswered')).json.items).toEqual([]);
  });

  it('usage và lỗi: chỉ Admin; chỉ số đếm và mã lỗi, không có nội dung hội thoại', async () => {
    const { admin, editor } = await setup();
    await turn({ kind: 'answer', question: 'Câu hỏi bí mật số một' });
    await turn({ status: 'FAILED', errorCode: 'provider_500', question: 'Câu hỏi bí mật số hai' });
    expect((await call(usage.GET, editor, 'GET', '/api/admin/chat/usage')).code).toBe('FORBIDDEN');
    const res = await call(usage.GET, admin, 'GET', '/api/admin/chat/usage?days=7');
    expect(res.json.totals).toMatchObject({ turns: 2, completed: 1, failed: 1, inputTokens: 200, outputTokens: 40, avgLatencyMs: 1200, sessions: 2 });
    expect(res.json.errors).toEqual([{ code: 'provider_500', count: 1 }]);
    expect(res.json.byPromptVersion).toEqual([{ promptVersion: 'hwin-chat-2.0.0', model: 'test-model', turns: 2 }]);
    expect(JSON.stringify(res.json)).not.toContain('bí mật');
  });
});

// ============================================================================

describe('nhân viên, nhật ký, chống CSRF, preview cục bộ', () => {
  it('chỉ Admin quản lý nhân viên; Editor không tự cấp quyền; Admin không tự đổi vai trò / tự khóa', async () => {
    const { admin, editor } = await setup();
    expect((await call(staffRoute.GET, editor, 'GET', '/api/admin/staff')).code).toBe('FORBIDDEN');
    expect((await call(staffMember.PATCH, editor, 'PATCH', '/x', { staffId: editor.id }, { role: 'admin' })).code).toBe('FORBIDDEN');
    expect((await call(staffRoute.POST, editor, 'POST', '/x', {}, { staffId: randomUUID(), email: 'a@b.vn', role: 'admin' })).code).toBe('FORBIDDEN');
    expect((await t.prisma.staffProfile.findUniqueOrThrow({ where: { id: editor.id } })).role).toBe('EDITOR');

    expect((await call(staffMember.PATCH, admin, 'PATCH', '/x', { staffId: admin.id }, { role: 'editor' })).code).toBe('FORBIDDEN');
    expect((await call(staffMember.PATCH, admin, 'PATCH', '/x', { staffId: admin.id }, { isActive: false })).code).toBe('FORBIDDEN');

    const newId = randomUUID();
    expect((await call(staffRoute.POST, admin, 'POST', '/x', {}, { staffId: newId, email: 'Moi@HWIN.vn', role: 'support' })).json).toMatchObject({ email: 'moi@hwin.vn', role: 'support' });
    expect((await call(staffRoute.POST, admin, 'POST', '/x', {}, { staffId: newId, email: 'khac@hwin.vn', role: 'support' })).code).toBe('CONFLICT');
    const deactivated = await call(staffMember.PATCH, admin, 'PATCH', '/x', { staffId: editor.id }, { isActive: false });
    expect(deactivated.json).toMatchObject({ isActive: false });
    // Bị vô hiệu hóa: bị chặn ngay ở request kế tiếp.
    expect((await call(products.GET, editor, 'GET', '/api/admin/products')).code).toBe('FORBIDDEN');
  });

  it('luôn còn ít nhất một Admin hoạt động (kể cả hai Admin gỡ nhau cùng lúc)', async () => {
    const { admin } = await setup();
    const other = await createStaff(t.prisma, 'ADMIN');
    const otherCtx = staffContext(other); // ngữ cảnh lấy TRƯỚC khi bị hạ quyền: mô phỏng request chạy song song
    expect((await call(staffMember.PATCH, admin, 'PATCH', '/x', { staffId: other.id }, { role: 'support' })).status).toBe(200);
    await expect(updateStaff(otherCtx, admin.id, { role: 'support' })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await t.prisma.staffProfile.count({ where: { role: 'ADMIN', isActive: true } })).toBe(1);
  });

  it('nhật ký chỉ Admin xem; mọi thao tác quan trọng có nhật ký', async () => {
    const { admin, editor, support } = await setup();
    const created = await call(productRevisions.POST, editor, 'POST', '/x', { productKey: 'muoi-xuyen-tieu' }, { content: FOOD_CONTENT });
    await call(approveRevision.POST, admin, 'POST', '/x', { revisionId: created.json.revisionId as string });
    expect((await call(audit.GET, editor, 'GET', '/api/admin/audit')).code).toBe('FORBIDDEN');
    expect((await call(audit.GET, support, 'GET', '/api/admin/audit')).code).toBe('FORBIDDEN');
    const log = await call(audit.GET, admin, 'GET', '/api/admin/audit?entityType=ProductRevision');
    expect((log.json.items as { action: string }[]).map((i) => i.action)).toEqual(['product_revision.approve', 'product_revision.create']);
  });

  it('mutation phải là JSON cùng nguồn (chống CSRF khi dùng cookie)', async () => {
    const { admin, editor } = await setup();
    const draft = await createProductRevision(staffContext(editor), 'muoi-xuyen-tieu', FOOD_CONTENT);
    const formPost = await (approveRevision.POST as Handler)(
      new Request(`${BASE}/x`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-test-user': JSON.stringify({ userId: admin.id, email: null }) }, body: 'a=1' }),
      { params: Promise.resolve({ revisionId: draft.revisionId }) },
    );
    expect(formPost.status).toBe(400);
    const foreign = await (approveRevision.POST as Handler)(
      req(admin, 'POST', '/x', {}, { origin: 'https://evil.example' }),
      { params: Promise.resolve({ revisionId: draft.revisionId }) },
    );
    expect(foreign.status).toBe(403);
    expect((await t.prisma.productRevision.findUniqueOrThrow({ where: { id: draft.revisionId } })).status).toBe('DRAFT');
  });

  it('đăng nhập preview cục bộ không tồn tại ngoài `next dev` + APP_ENV=local + cờ bật', async () => {
    const { admin } = await setup();
    vi.stubEnv('ADMIN_LOCAL_PREVIEW', '1');
    const login = await (previewLogin.POST as Handler)(req(null, 'POST', '/x', { email: 'x@example.com' }), { params: Promise.resolve({}) });
    expect(login.status).toBe(404);
    const cookieOnly = await (products.GET as Handler)(
      new Request(`${BASE}/api/admin/products`, { headers: { cookie: `hwin_admin_preview=${admin.id}` } }),
      { params: Promise.resolve({}) },
    );
    expect(cookieOnly.status).toBe(401);
    expect((await (await (authConfig.GET as Handler)(new Request(`${BASE}/x`), { params: Promise.resolve({}) })).json()).mode).toBe('supabase');
  });
});
