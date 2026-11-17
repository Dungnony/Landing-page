import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import type { PrismaClient } from '@/generated/prisma/client';
import type { StaffRole } from '@/generated/prisma/enums';
import type { StaffContext } from '@/server/auth/staff';
import { setDbClientForTests } from '@/server/db/client';

export const PEPPER = 'pepper-thu-nghiem-dai-hon-32-ky-tu-0123456789';

/** Cấu hình môi trường test có database, và trỏ getDb() tới database kiểm thử. */
export function connectTestDb(prisma: PrismaClient): void {
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('DATABASE_URL', 'postgresql://hwin_app@test/test');
  vi.stubEnv('VISITOR_TOKEN_PEPPER', PEPPER);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  vi.stubEnv('COMMERCE_MODE', 'disabled');
  setDbClientForTests(prisma);
}

export async function createStaff(prisma: PrismaClient, role: StaffRole, options: { isActive?: boolean } = {}) {
  const isActive = options.isActive ?? true;
  return prisma.staffProfile.create({
    data: {
      id: randomUUID(),
      email: `${role.toLowerCase()}-${randomUUID().slice(0, 8)}@example.com`,
      role,
      isActive,
      deactivatedAt: isActive ? null : new Date(),
    },
  });
}

/** Ngữ cảnh nhân viên cho test service (bình thường chỉ requireStaff() tạo được). */
export function staffContext(profile: { id: string; email: string; role: StaffRole; displayName?: string | null }): StaffContext {
  return { staffId: profile.id, email: profile.email, displayName: profile.displayName ?? null, role: profile.role } as StaffContext;
}

export async function createCategory(prisma: PrismaClient, key: string, productType: 'FOOD' | 'HOUSEWARE', published = true) {
  return prisma.category.create({
    data: {
      categoryKey: key,
      slug: key,
      name: key,
      productType,
      status: published ? 'PUBLISHED' : 'DRAFT',
      publishedAt: published ? new Date() : null,
    },
  });
}

export async function createProduct(prisma: PrismaClient, categoryId: string, key: string) {
  return prisma.product.create({
    data: { productKey: key, slug: key, categoryId, externalProductUrl: `https://hwingroup.com/san-pham/${key}/` },
  });
}

export const FOOD_CONTENT = {
  name: 'Muối Xuyên Tiêu',
  shortDescription: 'Gia vị chấm',
  attributes: [
    { key: 'flavor', label: 'Hương vị', value: 'Cay thơm', sourceUrl: 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/' },
  ],
  images: [
    { url: 'https://hwingroup.com/wp-content/uploads/muoi.jpg', alt: 'Muối', width: 900, height: 900, sourceUrl: 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/' },
  ],
};

/** Đầu vào tối thiểu để đánh dấu một lượt chat đã hoàn thành trong test. */
export function completeInput(answer: string, citations: unknown[]) {
  return {
    messageId: randomUUID(),
    answer,
    citations,
    response: { test: true },
    usage: { model: 'test-model', inputTokens: 0, outputTokens: 0, latencyMs: 0, modelCalls: 0, toolCalls: 0 },
  };
}
