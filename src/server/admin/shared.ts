import 'server-only';
import type { StaffRef } from '@/lib/admin-contracts';
import type { Tx } from '../db/client';
import { AppError } from '../errors';
import { decodeCursor, encodeCursor } from '../catalog/cursor';

/** Trường chọn tối thiểu để hiển thị một nhân viên (không lộ vai trò hay trạng thái). */
export const staffRefSelect = { id: true, displayName: true, email: true } as const;
type StaffRow = { id: string; displayName: string | null; email: string } | null | undefined;

export const toStaffRef = (row: StaffRow): StaffRef | null => (row ? { staffId: row.id, label: row.displayName ?? row.email } : null);

export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
export const lower = <T extends string>(v: T) => v.toLowerCase() as Lowercase<T>;

/**
 * Phân trang theo (createdAt giảm, id giảm). Cursor mờ chứa id dòng cuối trang; dòng đó phải còn tồn tại.
 * `find` đọc createdAt của dòng cursor trong đúng bảng đang phân trang.
 */
export async function keysetAfter(cursor: string | undefined, find: (id: string) => Promise<{ createdAt: Date; id: string } | null>) {
  if (!cursor) return null;
  const id = decodeCursor(cursor);
  const row = /^[0-9a-f-]{36}$/i.test(id) ? await find(id) : null;
  if (!row) throw new AppError('VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', { details: [{ path: 'cursor', message: 'Cursor không hợp lệ' }] });
  return { OR: [{ createdAt: { lt: row.createdAt } }, { createdAt: row.createdAt, id: { lt: row.id } }] };
}

export function pageOf<T extends { id: string }, R>(rows: T[], limit: number, map: (row: T) => R): { items: R[]; nextCursor: string | null } {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return { items: page.map(map), nextCursor: rows.length > limit && last ? encodeCursor(last.id) : null };
}

/**
 * Cờ dữ liệu chặn duyệt / xuất bản còn mở. Service kiểm tra trước để trả 409 rõ ràng;
 * trigger trong database (block_publication_with_open_issues) chặn lần nữa nếu có đường ghi khác.
 */
export async function assertNoBlockingIssues(tx: Tx, target: { productId: string } | { knowledgeEntryId: string }): Promise<void> {
  const open = await tx.contentIssue.count({ where: { ...target, status: 'OPEN', blocking: true } });
  if (open > 0) {
    throw new AppError('CONFLICT', `Còn ${open} cờ dữ liệu (mâu thuẫn / cần xác minh) chưa được giải quyết. Đóng cờ kèm ghi chú trước khi duyệt hoặc xuất bản.`);
  }
}

/** Tạo khóa ổn định từ văn bản tiếng Việt: bỏ dấu, chữ thường, gạch ngang. */
export function slugify(text: string, max = 60): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}
