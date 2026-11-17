/**
 * Nguồn URL được phép xuất hiện trên website.
 * - Ảnh: chỉ từ thư mục upload của HWIN. Dùng cho kiểm tra dữ liệu và cấu hình next/image (next.config.ts).
 * - Link mua: chỉ trang sản phẩm trên HWIN. Lấy từ bản ghi Product, không nhận từ client hay AI.
 * Đổi danh sách link mua thì sửa cả CHECK "Product_externalProductUrl_check" trong migration.
 */
export type UrlSource = { readonly hostname: string; readonly pathPrefix: string };

export const IMAGE_SOURCES: readonly UrlSource[] = [{ hostname: 'hwingroup.com', pathPrefix: '/wp-content/uploads/' }];

export const PURCHASE_URL_SOURCES: readonly UrlSource[] = [{ hostname: 'hwingroup.com', pathPrefix: '/san-pham/' }];

/** https, không có thông tin đăng nhập hay cổng lạ, đúng host và tiền tố đường dẫn, không có ".." trong đường dẫn. */
export function isAllowedUrl(value: string, sources: readonly UrlSource[]): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  if (value.includes('..')) return false;
  return sources.some((s) => url.hostname === s.hostname && url.pathname.startsWith(s.pathPrefix) && url.pathname.length > s.pathPrefix.length);
}

export const isAllowedImageUrl = (value: string) => isAllowedUrl(value, IMAGE_SOURCES);
export const isAllowedPurchaseUrl = (value: string) => isAllowedUrl(value, PURCHASE_URL_SOURCES);
