/**
 * Xác thực và phân quyền quản trị: chạy requireStaff và các route /api/admin/* với database thật.
 * Bước xác minh chữ ký token của Supabase được thay bằng verifier giả (xem tests/auth-verify.test.ts cho verifier thật).
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerifiedIdentity } from '@/server/auth/verify';

// Verifier giả: đọc danh tính đã "xác minh" từ header x-test-user. Mọi thứ sau bước này là mã thật.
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

const { GET: getMe } = await import('@/app/api/admin/me/route');
const { GET: getLeads } = await import('@/app/api/admin/leads/route');
const { PATCH: patchLead } = await import('@/app/api/admin/leads/[leadId]/route');
const { POST: approveRoute } = await import('@/app/api/admin/product-revisions/[revisionId]/approve/route');
const { POST: publishRoute } = await import('@/app/api/admin/product-revisions/[revisionId]/publish/route');
const { createProductRevision } = await import('@/server/catalog/revisions');
const { requireStaff } = await import('@/server/auth/staff');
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
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const BASE = 'http://localhost:3000';
const as = (user: { id: string; email?: string } | null, init: RequestInit = {}, path = '/api/admin/me') =>
  new Request(`${BASE}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': JSON.stringify({ userId: user.id, email: user.email ?? null }) } : {}) },
  });
const leadParams = (leadId: string) => ({ params: Promise.resolve({ leadId }) });
const revisionParams = (revisionId: string) => ({ params: Promise.resolve({ revisionId }) });

async function errorCode(response: Response): Promise<[number, string]> {
  const body = (await response.json()) as { error?: { code: string } };
  return [response.status, body.error?.code ?? 'OK'];
}

async function createLeadRow() {
  return t.prisma.lead.create({
    data: { fullName: 'Nguyễn Văn A', phone: '0968689785', consentAt: new Date(), privacyVersion: '2026-11-16' },
  });
}

describe('người chưa đăng nhập', () => {
  it('mọi route quản trị trả 401', async () => {
    const lead = await createLeadRow();
    expect(await errorCode(await getMe(as(null), undefined))).toEqual([401, 'UNAUTHORIZED']);
    expect(await errorCode(await getLeads(as(null, {}, '/api/admin/leads'), undefined))).toEqual([401, 'UNAUTHORIZED']);
    expect(await errorCode(await patchLead(as(null, { method: 'PATCH', body: '{"action":"close","closeReason":"spam"}' }), leadParams(lead.id)))).toEqual([401, 'UNAUTHORIZED']);
    expect(await errorCode(await approveRoute(as(null, { method: 'POST' }), revisionParams(randomUUID())))).toEqual([401, 'UNAUTHORIZED']);
    expect((await t.prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe('NEW');
  });

  it('chưa cấu hình Supabase Auth: 503, không cho vào', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const admin = await createStaff(t.prisma, 'ADMIN');
    expect(await errorCode(await getMe(as(admin), undefined))).toEqual([503, 'FEATURE_UNAVAILABLE']);
  });
});

describe('tài khoản đăng nhập được nhưng không có quyền', () => {
  it('tài khoản Supabase không có StaffProfile: 403', async () => {
    expect(await errorCode(await getMe(as({ id: randomUUID(), email: 'khach@example.com' }), undefined))).toEqual([403, 'FORBIDDEN']);
  });

  it('metadata trong token không cấp được quyền: vai trò chỉ lấy từ StaffProfile', async () => {
    // Danh tính đã xác minh chỉ mang userId/email. Dù token có user_metadata.role = "admin",
    // requireStaff không đọc metadata nên người không có hồ sơ vẫn bị chặn.
    const outsider = { id: randomUUID(), email: 'tu-nhan-admin@example.com', user_metadata: { role: 'admin' }, app_metadata: { role: 'admin' } };
    expect(await errorCode(await getMe(as(outsider), undefined))).toEqual([403, 'FORBIDDEN']);
  });

  it('editor không xem/sửa được lead; support không duyệt/xuất bản được nội dung', async () => {
    const editor = await createStaff(t.prisma, 'EDITOR');
    const support = await createStaff(t.prisma, 'SUPPORT');
    const lead = await createLeadRow();
    expect(await errorCode(await getLeads(as(editor, {}, '/api/admin/leads'), undefined))).toEqual([403, 'FORBIDDEN']);
    expect(await errorCode(await patchLead(as(editor, { method: 'PATCH', body: '{"action":"close","closeReason":"spam"}' }), leadParams(lead.id)))).toEqual([403, 'FORBIDDEN']);

    const food = await createCategory(t.prisma, 'food', 'FOOD');
    await createProduct(t.prisma, food.id, 'muoi-xuyen-tieu');
    const draft = await createProductRevision(staffContext(editor), 'muoi-xuyen-tieu', FOOD_CONTENT);
    expect(await errorCode(await approveRoute(as(support, { method: 'POST' }), revisionParams(draft.revisionId)))).toEqual([403, 'FORBIDDEN']);
    expect(await errorCode(await approveRoute(as(editor, { method: 'POST' }), revisionParams(draft.revisionId)))).toEqual([403, 'FORBIDDEN']);
    expect((await t.prisma.productRevision.findUniqueOrThrow({ where: { id: draft.revisionId } })).status).toBe('DRAFT');
  });

  it('403 không tiết lộ lý do (không có hồ sơ / bị vô hiệu hóa / thiếu quyền)', async () => {
    const inactive = await createStaff(t.prisma, 'ADMIN', { isActive: false });
    const editor = await createStaff(t.prisma, 'EDITOR');
    const messages = await Promise.all([
      getMe(as({ id: randomUUID() }), undefined),
      getMe(as(inactive), undefined),
      getLeads(as(editor, {}, '/api/admin/leads'), undefined),
    ].map(async (p) => ((await (await p).json()) as { error: { message: string } }).error.message));
    expect(new Set(messages).size).toBe(1);
  });
});

describe('nhân viên bị vô hiệu hóa', () => {
  it('bị chặn ngay ở request kế tiếp, kể cả khi token vẫn còn hạn', async () => {
    const admin = await createStaff(t.prisma, 'ADMIN');
    expect((await getMe(as(admin), undefined)).status).toBe(200);

    await t.prisma.staffProfile.update({ where: { id: admin.id }, data: { isActive: false, deactivatedAt: new Date() } });
    expect(await errorCode(await getMe(as(admin), undefined))).toEqual([403, 'FORBIDDEN']);
    expect(await errorCode(await getLeads(as(admin, {}, '/api/admin/leads'), undefined))).toEqual([403, 'FORBIDDEN']);
  });

  it('đổi vai trò cũng có hiệu lực ngay', async () => {
    const staff = await createStaff(t.prisma, 'SUPPORT');
    expect((await getLeads(as(staff, {}, '/api/admin/leads'), undefined)).status).toBe(200);
    await t.prisma.staffProfile.update({ where: { id: staff.id }, data: { role: 'EDITOR' } });
    expect(await errorCode(await getLeads(as(staff, {}, '/api/admin/leads'), undefined))).toEqual([403, 'FORBIDDEN']);
  });

  it('không phân công lead cho nhân viên bị vô hiệu hóa hoặc không có quyền xem lead', async () => {
    const admin = await createStaff(t.prisma, 'ADMIN');
    const inactive = await createStaff(t.prisma, 'SUPPORT', { isActive: false });
    const editor = await createStaff(t.prisma, 'EDITOR');
    const lead = await createLeadRow();
    for (const target of [inactive, editor]) {
      const res = await patchLead(as(admin, { method: 'PATCH', body: JSON.stringify({ action: 'assign', assignedToId: target.id }) }), leadParams(lead.id));
      expect(await errorCode(res)).toEqual([400, 'VALIDATION_ERROR']);
    }
  });
});

describe('nhân viên có quyền', () => {
  it('/api/admin/me trả vai trò và quyền từ StaffProfile', async () => {
    const support = await createStaff(t.prisma, 'SUPPORT');
    const body = await (await getMe(as(support), undefined)).json();
    expect(body).toMatchObject({ staffId: support.id, role: 'support' });
    expect(body.permissions).toContain('lead.read');
    expect(body.permissions).not.toContain('content.approve');
  });

  it('support xem và cập nhật lead được phân công; thao tác được ghi AuditLog không chứa thông tin liên hệ', async () => {
    const support = await createStaff(t.prisma, 'SUPPORT');
    const lead = await createLeadRow();
    // Chưa phân công: Support không thấy.
    expect((await (await getLeads(as(support, {}, '/api/admin/leads'), undefined)).json()).items).toEqual([]);
    await t.prisma.lead.update({ where: { id: lead.id }, data: { assignedToId: support.id, status: 'ASSIGNED' } });
    const list = await (await getLeads(as(support, {}, '/api/admin/leads?status=assigned'), undefined)).json();
    expect(list.items.map((l: { leadId: string }) => l.leadId)).toEqual([lead.id]);

    const res = await patchLead(as(support, { method: 'PATCH', body: JSON.stringify({ action: 'close', closeReason: 'resolved' }) }), leadParams(lead.id));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'closed', closeReason: 'resolved', assignedTo: { staffId: support.id } });

    const row = await t.prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(row.closedAt).not.toBeNull();
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { entityId: lead.id } });
    expect(audit).toMatchObject({ actorType: 'STAFF', actorId: support.id, action: 'lead.close' });
    expect(audit.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(audit.metadata)).not.toMatch(/0968689785|Nguyễn/);
  });

  it('admin duyệt và xuất bản qua API', async () => {
    const admin = await createStaff(t.prisma, 'ADMIN');
    const editor = await createStaff(t.prisma, 'EDITOR');
    const food = await createCategory(t.prisma, 'food', 'FOOD');
    await createProduct(t.prisma, food.id, 'muoi-xuyen-tieu');
    const draft = await createProductRevision(staffContext(editor), 'muoi-xuyen-tieu', FOOD_CONTENT);

    expect((await (await approveRoute(as(admin, { method: 'POST' }), revisionParams(draft.revisionId))).json()).status).toBe('approved');
    expect((await (await publishRoute(as(admin, { method: 'POST' }), revisionParams(draft.revisionId))).json()).status).toBe('published');
    expect(await errorCode(await publishRoute(as(admin, { method: 'POST' }), revisionParams(draft.revisionId)))).toEqual([409, 'CONFLICT']);
  });

  it('requireStaff dùng được với verifier tùy chọn và trả ngữ cảnh nhân viên', async () => {
    const editor = await createStaff(t.prisma, 'EDITOR');
    const staff = await requireStaff(new Request(BASE), 'content.write', async () => ({ userId: editor.id, email: null }));
    expect(staff).toMatchObject({ staffId: editor.id, role: 'EDITOR' });
  });
});
