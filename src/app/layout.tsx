import type { Metadata, Viewport } from 'next';
import { Be_Vietnam_Pro } from 'next/font/google';
import type { ReactNode } from 'react';
import { EnvBanner } from '@/components/EnvBanner';
import { getEnv } from '@/server/config/env';
import './globals.css';

// Đọc APP_ENV và dữ liệu lúc chạy (không cố định lúc build) để nhãn môi trường và nội dung luôn đúng.
export const dynamic = 'force-dynamic';

const font = Be_Vietnam_Pro({ subsets: ['latin', 'vietnamese'], weight: ['400', '500', '600', '700'], variable: '--font-be-vietnam', display: 'swap' });

export const viewport: Viewport = { themeColor: '#faf7f0', width: 'device-width', initialScale: 1 };

export function generateMetadata(): Metadata {
  const { appEnv, appUrl } = getEnv();
  return {
    metadataBase: appUrl ? new URL(appUrl) : undefined,
    title: { default: 'HWIN: Gia dụng và Food', template: '%s | HWIN' },
    description: 'Giới thiệu sản phẩm Gia dụng và Food của HWIN, kèm trợ lý tư vấn trả lời theo thông tin đã duyệt.',
    // Chỉ production mới cho máy tìm kiếm lập chỉ mục.
    robots: appEnv === 'production' ? undefined : { index: false, follow: false },
    openGraph: { siteName: 'HWIN', locale: 'vi_VN', type: 'website' },
  };
}

export default function RootLayout({ children }: { children: ReactNode }) {
  const { appEnv } = getEnv();
  return (
    <html lang="vi" className={font.variable}>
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
