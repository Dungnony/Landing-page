import type { NextConfig } from 'next';
import { IMAGE_SOURCES } from './src/lib/allowlist';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  typedRoutes: true,
  images: {
    // next/image chỉ tối ưu ảnh từ nguồn trong allowlist (src/lib/allowlist.ts).
    remotePatterns: IMAGE_SOURCES.map((s) => ({ protocol: 'https' as const, hostname: s.hostname, pathname: `${s.pathPrefix}**` })),
  },
  // Header bảo mật cho mọi trang và API. HSTS do Vercel tự thêm trên domain HTTPS.
  async headers() {
    const common = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
    ];
    return [
      { source: '/:path*', headers: common },
      // Trang quản trị: không lập chỉ mục, không cache (nội dung theo người đăng nhập).
      { source: '/admin/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }, { key: 'Cache-Control', value: 'private, no-store' }] },
      { source: '/admin', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }, { key: 'Cache-Control', value: 'private, no-store' }] },
    ];
  },
  // Đường dẫn kiểu HWIN và các biến thể dễ gõ: chuyển 308 về URL chuẩn, không tạo trang trùng nội dung.
  // Sản phẩm truy cập bằng productKey hoặc slug khác được chuyển hướng trong trang /san-pham/[slug].
  async redirects() {
    return [
      { source: '/san-pham', destination: '/', permanent: true },
      { source: '/danh-muc-san-pham/gia-dung-doi-song', destination: '/gia-dung', permanent: true },
      { source: '/danh-muc-san-pham/food', destination: '/food', permanent: true },
      { source: '/gia-dung-doi-song', destination: '/gia-dung', permanent: true },
    ];
  },
};

export default nextConfig;
