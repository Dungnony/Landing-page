import 'server-only';
import { addCacheTag, dangerouslyDeleteByTag } from '@vercel/functions';

/**
 * Cache CDN cho API công khai.
 *
 * - Chỉ endpoint trả dữ liệu công khai (không đọc cookie, header Authorization hay phiên) mới được gắn cache công khai.
 *   Mọi response khác mặc định `private, no-store` (src/server/http.ts).
 * - Trình duyệt luôn hỏi lại (`max-age=0`); chỉ CDN giữ bản sao trong `s-maxage` giây.
 * - Không dùng stale-while-revalidate: nội dung bị thu hồi không được phục vụ thêm lần nào.
 * - Thu hồi nội dung: xóa ngay theo tag (`dangerouslyDeleteByTag`, không phải invalidate vốn vẫn phục vụ bản cũ một lần).
 *   Nếu lệnh xóa lỗi, bản cũ tồn tại tối đa PUBLIC_CACHE_SECONDS giây.
 * - Ngoài Vercel, các hàm của @vercel/functions không làm gì.
 */
export const PUBLIC_CACHE_SECONDS = 60;

export const CacheTags = {
  catalog: 'catalog',
  policies: 'policies',
  product: (productKey: string) => `product:${productKey}`,
} as const;

export function publicCacheControl(seconds: number = PUBLIC_CACHE_SECONDS): string {
  const s = Math.max(0, Math.min(PUBLIC_CACHE_SECONDS, Math.floor(seconds)));
  return s > 0 ? `public, max-age=0, s-maxage=${s}, must-revalidate` : 'private, no-store';
}

/** Gắn tag cho response hiện tại trên CDN để có thể xóa theo tag khi thu hồi nội dung. */
export async function tagPublicResponse(tags: string[]): Promise<void> {
  try {
    await addCacheTag(tags);
  } catch (error) {
    console.warn(`[cache] không gắn được tag ${tags.join(',')}: ${error instanceof Error ? error.message : 'unknown'}`);
  }
}

/**
 * Xóa ngay các response đã cache theo tag. Gọi SAU khi transaction thay đổi nội dung đã commit.
 * Không ném lỗi: thay đổi trong database đã thành công; CDN tự hết hạn sau tối đa PUBLIC_CACHE_SECONDS giây.
 */
export async function purgePublicCache(tags: string[]): Promise<void> {
  try {
    await dangerouslyDeleteByTag(tags);
  } catch (error) {
    console.error(`[cache] xóa cache theo tag ${tags.join(',')} lỗi: ${error instanceof Error ? error.message : 'unknown'}`);
  }
}
