import { beforeEach, describe, expect, it, vi } from 'vitest';

const getClaims = vi.fn();
const getSession = vi.fn();
const createServerClient = vi.fn((..._args: unknown[]) => ({ auth: { getClaims, getSession } }));
vi.mock('@supabase/ssr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@supabase/ssr')>()),
  createServerClient: (...args: unknown[]) => createServerClient(...args),
}));

const { identityFromClaims, supabaseIdentityVerifier } = await import('@/server/auth/verify');
const { PERMISSIONS, can, permissionsOf } = await import('@/server/auth/permissions');

const USER = '3f2b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1b';
const validClaims = { sub: USER, role: 'authenticated', aud: 'authenticated', email: 'a@example.com', is_anonymous: false };

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('DATABASE_URL', 'postgresql://x');
  getClaims.mockReset();
  getSession.mockReset();
  createServerClient.mockClear();
});

describe('identityFromClaims', () => {
  it('nhận người dùng đã đăng nhập và bỏ qua metadata', () => {
    const identity = identityFromClaims({ ...validClaims, user_metadata: { role: 'admin' }, app_metadata: { role: 'admin' } });
    expect(identity).toEqual({ userId: USER, email: 'a@example.com' });
    expect(Object.keys(identity!)).toEqual(['userId', 'email']);
  });

  it.each([
    ['role anon (khóa publishable)', { ...validClaims, role: 'anon' }],
    ['service_role', { ...validClaims, role: 'service_role' }],
    ['sai audience', { ...validClaims, aud: 'other' }],
    ['tài khoản ẩn danh', { ...validClaims, is_anonymous: true }],
    ['thiếu sub', { ...validClaims, sub: undefined }],
    ['sub không phải UUID', { ...validClaims, sub: 'admin' }],
  ])('từ chối: %s', (_name, claims) => {
    expect(identityFromClaims(claims as Record<string, unknown>)).toBeNull();
  });

  it('nhận aud dạng mảng', () => {
    expect(identityFromClaims({ ...validClaims, aud: ['authenticated', 'x'] })?.userId).toBe(USER);
  });
});

describe('supabaseIdentityVerifier', () => {
  it('xác minh bằng getClaims với token trong header Authorization, không dùng getSession', async () => {
    getClaims.mockResolvedValue({ data: { claims: validClaims }, error: null });
    const identity = await supabaseIdentityVerifier(new Request('http://x/api/admin/me', { headers: { authorization: 'Bearer token-abc' } }));
    expect(identity?.userId).toBe(USER);
    expect(getClaims).toHaveBeenCalledWith('token-abc');
    expect(getSession).not.toHaveBeenCalled();
    // Chỉ dùng khóa publishable, không có secret.
    expect(createServerClient.mock.calls[0]?.[1]).toBe('sb_publishable_test');
  });

  it('không có header thì xác minh phiên từ cookie (getClaims không tham số)', async () => {
    getClaims.mockResolvedValue({ data: { claims: validClaims }, error: null });
    await supabaseIdentityVerifier(new Request('http://x/', { headers: { cookie: 'sb-test-auth-token=abc' } }));
    expect(getClaims).toHaveBeenCalledWith(undefined);
  });

  it('token sai chữ ký, hết hạn hoặc không có phiên: trả null', async () => {
    getClaims.mockResolvedValue({ data: null, error: new Error('invalid JWT signature') });
    expect(await supabaseIdentityVerifier(new Request('http://x/', { headers: { authorization: 'Bearer forged' } }))).toBeNull();
    getClaims.mockResolvedValue({ data: null, error: null });
    expect(await supabaseIdentityVerifier(new Request('http://x/'))).toBeNull();
  });

  it('chưa cấu hình Supabase: ném lỗi, không coi là đã đăng nhập', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
    await expect(supabaseIdentityVerifier(new Request('http://x/'))).rejects.toMatchObject({ code: 'FEATURE_UNAVAILABLE' });
    expect(getClaims).not.toHaveBeenCalled();
  });
});

describe('ma trận quyền', () => {
  it('đúng như tài liệu docs/ADMIN.md', () => {
    expect(permissionsOf('ADMIN')).toEqual(Object.keys(PERMISSIONS));
    expect(permissionsOf('EDITOR')).toEqual(['admin.access', 'content.read', 'content.write', 'chat.review']);
    // Support: chỉ yêu cầu tư vấn (phạm vi "được phân công cho mình" áp trong service), không đọc nội dung nháp.
    expect(permissionsOf('SUPPORT')).toEqual(['admin.access', 'lead.read', 'lead.update']);
  });

  it('chỉ admin duyệt, xuất bản, quản lý nhân viên', () => {
    for (const p of ['content.approve', 'content.publish', 'content.archive', 'issue.resolve', 'lead.read_all', 'lead.assign', 'chat.usage', 'staff.manage', 'audit.read'] as const) {
      expect([can('ADMIN', p), can('EDITOR', p), can('SUPPORT', p)]).toEqual([true, false, false]);
    }
  });
});
