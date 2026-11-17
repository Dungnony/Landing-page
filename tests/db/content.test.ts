/**
 * Phiên bản nội dung, quy trình duyệt và truy vấn công khai: chạy service thật qua Prisma bằng role hwin_app.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { approveProductRevision, archiveProductRevision, createProductRevision, publishProductRevision, updateDraftRevision } from '@/server/catalog/revisions';
import { getProduct, listCategories, listProducts } from '@/server/catalog/service';
import { approveKnowledgeVersion, createKnowledgeVersion, publishKnowledgeVersion } from '@/server/knowledge/versions';
import { listPolicies } from '@/server/knowledge/policies';
import { AppError } from '@/server/errors';
import { FOOD_CONTENT, createCategory, createProduct, createStaff, staffContext, connectTestDb } from './fixtures';
import { startTestDatabase, type TestDatabase } from './harness';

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

async function expectAppError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  return error as AppError;
}

async function setup() {
  const food = await createCategory(t.prisma, 'food', 'FOOD');
  const product = await createProduct(t.prisma, food.id, 'muoi-xuyen-tieu');
  const admin = staffContext(await createStaff(t.prisma, 'ADMIN'));
  const editor = staffContext(await createStaff(t.prisma, 'EDITOR'));
  const support = staffContext(await createStaff(t.prisma, 'SUPPORT'));
  return { food, product, admin, editor, support };
}

describe('quy trình duyệt sản phẩm', () => {
  it('editor tạo nháp, admin duyệt và xuất bản; sản phẩm chỉ hiện khi đã xuất bản', async () => {
    const { admin, editor } = await setup();
    const draft = await createProductRevision(editor, 'muoi-xuyen-tieu', FOOD_CONTENT);
    expect(draft).toMatchObject({ status: 'draft', revisionNumber: 1 });

    await expectAppError(getProduct('muoi-xuyen-tieu'), 'NOT_FOUND');
    expect((await listProducts({ limit: 20 })).items).toEqual([]);

    expect((await approveProductRevision(admin, draft.revisionId)).status).toBe('approved');
    await expectAppError(getProduct('muoi-xuyen-tieu'), 'NOT_FOUND'); // đã duyệt nhưng chưa xuất bản

    expect((await publishProductRevision(admin, draft.revisionId)).status).toBe('published');
    const product = await getProduct('muoi-xuyen-tieu');
    expect(product).toMatchObject({ name: 'Muối Xuyên Tiêu', slug: 'muoi-xuyen-tieu', categoryKey: 'food' });
    expect(product.attributes[0]).toEqual({ key: 'flavor', label: 'Hương vị', value: 'Cay thơm', sourceUrl: 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/' });
    expect((await listCategories()).items).toEqual([{ categoryKey: 'food', name: 'food', description: null, productCount: 1 }]);

    const audit = await t.prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' }, select: { action: true, actorId: true } });
    expect(audit.map((a) => a.action)).toEqual(['product_revision.create', 'product_revision.approve', 'product_revision.publish']);
    expect(audit[1]?.actorId).toBe(admin.staffId);
  });

  it('xuất bản phiên bản mới: phiên bản cũ chuyển ARCHIVED, lịch sử còn nguyên', async () => {
    const { admin, editor, product } = await setup();
    const v1 = await createProductRevision(editor, 'muoi-xuyen-tieu', FOOD_CONTENT);
    await approveProductRevision(admin, v1.revisionId);
    await publishProductRevision(admin, v1.revisionId);

    const v2 = await createProductRevision(editor, 'muoi-xuyen-tieu', { ...FOOD_CONTENT, name: 'Muối Xuyên Tiêu (mới)' });
    await approveProductRevision(admin, v2.revisionId);
    await publishProductRevision(admin, v2.revisionId);

    expect((await getProduct('muoi-xuyen-tieu')).name).toBe('Muối Xuyên Tiêu (mới)');
    const revisions = await t.prisma.productRevision.findMany({ where: { productId: product.id }, orderBy: { revisionNumber: 'asc' } });
    expect(revisions.map((r) => [r.revisionNumber, r.status, r.name])).toEqual([
      [1, 'ARCHIVED', 'Muối Xuyên Tiêu'],
      [2, 'PUBLISHED', 'Muối Xuyên Tiêu (mới)'],
    ]);
  });

  it('lưu trữ phiên bản đang xuất bản thì gỡ sản phẩm khỏi website', async () => {
    const { admin, editor } = await setup();
    const v1 = await createProductRevision(editor, 'muoi-xuyen-tieu', FOOD_CONTENT);
    await approveProductRevision(admin, v1.revisionId);
    await publishProductRevision(admin, v1.revisionId);
    await archiveProductRevision(admin, v1.revisionId);
    await expectAppError(getProduct('muoi-xuyen-tieu'), 'NOT_FOUND');
  });

  it('danh mục chưa xuất bản thì sản phẩm trong đó cũng bị ẩn', async () => {
    const { admin, editor } = await setup();
    const draftCategory = await createCategory(t.prisma, 'gia-dung', 'HOUSEWARE', false);
    await createProduct(t.prisma, draftCategory.id, 'chao');
    const v = await createProductRevision(editor, 'chao', { name: 'Chảo' });
    await approveProductRevision(admin, v.revisionId);
    await publishProductRevision(admin, v.revisionId);
    await expectAppError(getProduct('chao'), 'NOT_FOUND');
    expect((await listCategories()).items.map((c) => c.categoryKey)).not.toContain('gia-dung');
  });

  it('phân quyền từng thao tác: support không viết, editor không duyệt/xuất bản', async () => {
    const { admin, editor, support } = await setup();
    await expectAppError(createProductRevision(support, 'muoi-xuyen-tieu', FOOD_CONTENT), 'FORBIDDEN');
    const v = await createProductRevision(editor, 'muoi-xuyen-tieu', FOOD_CONTENT);
    await expectAppError(approveProductRevision(editor, v.revisionId), 'FORBIDDEN');
    await expectAppError(approveProductRevision(support, v.revisionId), 'FORBIDDEN');
    await approveProductRevision(admin, v.revisionId);
    await expectAppError(publishProductRevision(editor, v.revisionId), 'FORBIDDEN');
  });

  it('chuyển trạng thái sai thứ tự bị từ chối', async () => {
    const { admin, editor } = await setup();
    const v = await createProductRevision(editor, 'muoi-xuyen-tieu', FOOD_CONTENT);
    await expectAppError(publishProductRevision(admin, v.revisionId), 'CONFLICT'); // chưa duyệt
    await approveProductRevision(admin, v.revisionId);
    await expectAppError(approveProductRevision(admin, v.revisionId), 'CONFLICT'); // duyệt lại
    await expectAppError(updateDraftRevision(editor, v.revisionId, FOOD_CONTENT), 'CONFLICT'); // sửa bản đã duyệt
  });
});

describe('thuộc tính được kiểm tra theo loại sản phẩm trước khi lưu', () => {
  it('sản phẩm Food không nhận thuộc tính của Gia dụng', async () => {
    const { editor } = await setup();
    const error = await expectAppError(
      createProductRevision(editor, 'muoi-xuyen-tieu', {
        name: 'Muối',
        attributes: [{ key: 'stove_types', label: 'Loại bếp', value: 'Bếp từ', sourceUrl: 'https://hwingroup.com/x/' }],
      }),
      'VALIDATION_ERROR',
    );
    expect(error.details?.[0]?.path).toBe('attributes.0.key');
    expect(await t.prisma.productRevision.count()).toBe(0);
  });

  it('thiếu nguồn, nguồn không phải https, hoặc trùng thuộc tính đều bị từ chối', async () => {
    const { editor } = await setup();
    const attr = { key: 'flavor', label: 'Hương vị', value: 'Cay', sourceUrl: 'https://hwingroup.com/x/' };
    await expectAppError(createProductRevision(editor, 'muoi-xuyen-tieu', { name: 'M', attributes: [{ ...attr, sourceUrl: undefined } as never] }), 'VALIDATION_ERROR');
    await expectAppError(createProductRevision(editor, 'muoi-xuyen-tieu', { name: 'M', attributes: [{ ...attr, sourceUrl: 'http://hwingroup.com/x/' }] }), 'VALIDATION_ERROR');
    await expectAppError(createProductRevision(editor, 'muoi-xuyen-tieu', { name: 'M', attributes: [attr, { ...attr, value: 'Mặn' }] }), 'VALIDATION_ERROR');
  });

  it('sản phẩm Gia dụng nhận thuộc tính loại bếp', async () => {
    const { editor } = await setup();
    const houseware = await createCategory(t.prisma, 'gia-dung', 'HOUSEWARE');
    await createProduct(t.prisma, houseware.id, 'chao');
    const v = await createProductRevision(editor, 'chao', {
      name: 'Chảo',
      attributes: [{ key: 'stove_types', label: 'Loại bếp', value: 'Bếp từ, bếp gas', sourceUrl: 'https://hwingroup.com/chao/' }],
    });
    expect(v.status).toBe('draft');
  });
});

describe('database giữ lịch sử kể cả khi bỏ qua service', () => {
  async function approvedRevision() {
    const { admin, editor } = await setup();
    const v = await createProductRevision(editor, 'muoi-xuyen-tieu', FOOD_CONTENT);
    await approveProductRevision(admin, v.revisionId);
    return { v, admin };
  }

  it('không sửa được nội dung phiên bản đã duyệt', async () => {
    const { v } = await approvedRevision();
    await expect(t.prisma.productRevision.update({ where: { id: v.revisionId }, data: { name: 'Sửa lén' } })).rejects.toThrow(/đã khóa/);
  });

  it('không quay về DRAFT, không xóa được phiên bản, không sửa dấu vết duyệt', async () => {
    const { v, admin } = await approvedRevision();
    await expect(t.prisma.productRevision.update({ where: { id: v.revisionId }, data: { status: 'DRAFT' } })).rejects.toThrow(/không hợp lệ/);
    await expect(t.prisma.productRevision.delete({ where: { id: v.revisionId } })).rejects.toThrow(/permission denied/);
    const other = await createStaff(t.prisma, 'ADMIN');
    await expect(t.prisma.productRevision.update({ where: { id: v.revisionId }, data: { approvedById: other.id } })).rejects.toThrow(/dấu vết/);
    expect(admin).toBeTruthy();
  });

  it('không duyệt được nếu thiếu người duyệt (AI không tự duyệt)', async () => {
    const { editor } = await setup();
    const v = await createProductRevision(editor, 'muoi-xuyen-tieu', FOOD_CONTENT);
    await expect(t.prisma.productRevision.update({ where: { id: v.revisionId }, data: { status: 'APPROVED', approvedAt: new Date() } })).rejects.toThrow(/approval_check/);
  });

  it('không trỏ sản phẩm tới phiên bản chưa xuất bản, hay phiên bản của sản phẩm khác (kiểm tra khi commit)', async () => {
    const { editor, food, product } = await setup();
    const v = await createProductRevision(editor, 'muoi-xuyen-tieu', FOOD_CONTENT);
    await expect(t.prisma.product.update({ where: { id: product.id }, data: { publishedRevisionId: v.revisionId } })).rejects.toThrow(/chưa PUBLISHED/);

    const other = await createProduct(t.prisma, food.id, 'bo-xuyen-tieu');
    await expect(t.prisma.product.update({ where: { id: other.id }, data: { publishedRevisionId: v.revisionId } })).rejects.toThrow();
  });
});

describe('tri thức có phiên bản', () => {
  it('chính sách chỉ hiện khi đã xuất bản; xuất bản bản mới thì bản cũ được lưu trữ', async () => {
    const { admin, editor } = await setup();
    await t.prisma.knowledgeEntry.create({ data: { entryKey: 'chinh-sach-giao-hang-4', type: 'POLICY', policyKind: 'shipping' } });
    const content = { title: 'Thời gian giao hàng', content: 'Nội thành Hà Nội 1–2 ngày', sourceUrl: 'https://hwingroup.com/chinh-sach-giao-hang/' };

    const v1 = await createKnowledgeVersion(editor, 'chinh-sach-giao-hang-4', content);
    expect((await listPolicies()).items).toEqual([]);
    await approveKnowledgeVersion(admin, v1.versionId);
    await publishKnowledgeVersion(admin, v1.versionId);
    expect((await listPolicies()).items.map((p) => p.content)).toEqual(['Nội thành Hà Nội 1–2 ngày']);

    const v2 = await createKnowledgeVersion(editor, 'chinh-sach-giao-hang-4', { ...content, content: 'Nội thành Hà Nội 1–3 ngày' });
    await expectAppError(approveKnowledgeVersion(editor, v2.versionId), 'FORBIDDEN');
    await approveKnowledgeVersion(admin, v2.versionId);
    await publishKnowledgeVersion(admin, v2.versionId);
    expect((await listPolicies()).items.map((p) => p.content)).toEqual(['Nội thành Hà Nội 1–3 ngày']);
    expect((await t.prisma.knowledgeVersion.findMany({ orderBy: { versionNumber: 'asc' } })).map((v) => v.status)).toEqual(['ARCHIVED', 'PUBLISHED']);
  });
});
