import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { EnvBanner } from '@/components/EnvBanner';
import { getEnv } from '@/server/config/env';
import './globals.css';
import { BRAND_NAME } from '@/lib/site';

// Đọc APP_ENV và dữ liệu lúc chạy (không cố định lúc build) để nhãn môi trường và nội dung luôn đúng.
export const dynamic = 'force-dynamic';

export const viewport: Viewport = { themeColor: '#ffffff', width: 'device-width', initialScale: 1 };

export function generateMetadata(): Metadata {
  const { appEnv, appUrl } = getEnv();
  return {
    metadataBase: appUrl ? new URL(appUrl) : undefined,
    title: { default: `${BRAND_NAME}: Gia dụng & Đời sống, Food`, template: `%s | ${BRAND_NAME}` },
    description: `Giới thiệu sản phẩm Gia dụng & Đời sống và Food của ${BRAND_NAME}, kèm trợ lý tư vấn trả lời theo thông tin đã duyệt.`,
    // Chỉ production mới cho máy tìm kiếm lập chỉ mục.
    robots: appEnv === 'production' ? undefined : { index: false, follow: false },
    openGraph: { siteName: BRAND_NAME, locale: 'vi_VN', type: 'website' },
  };
}

export default function RootLayout({ children }: { children: ReactNode }) {
  const { appEnv } = getEnv();
  return (
    <html lang="vi">
      <body className="min-h-screen bg-ivory text-charcoal antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-paper focus:px-3 focus:py-2">
          Bỏ qua tới nội dung chính
        </a>
        <EnvBanner appEnv={appEnv} />
        {children}
      </body>
    </html>
  );
}
