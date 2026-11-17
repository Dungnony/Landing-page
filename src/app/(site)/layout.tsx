import type { ReactNode } from 'react';
import { AppProviders } from '@/components/providers/AppProviders';
import { SiteFooter, SiteHeader } from '@/components/site/SiteChrome';

/** Khung trang công khai: header, footer, khung chat và form tư vấn (giữ trạng thái khi chuyển trang). */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders>
      <div className="flex min-h-screen flex-col">
        <SiteHeader />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </div>
    </AppProviders>
  );
}
