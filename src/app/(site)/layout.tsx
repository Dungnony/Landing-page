import type { ReactNode } from 'react';
import { AppProviders } from '@/components/providers/AppProviders';
import { SiteFooter, SiteHeader } from '@/components/site/SiteChrome';
import { Toast } from '@/components/site/Shortlist';
import { FloatingContacts } from '@/components/site/FloatingContacts';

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
        <Toast />
        <FloatingContacts />
      </div>
    </AppProviders>
  );
}
