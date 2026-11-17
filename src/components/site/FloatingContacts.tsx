'use client';

import { usePathname } from 'next/navigation';
import { BRAND } from '@/lib/site';
import { useLauncherAvoidance } from '../chat/launcher-avoid';

/**
 * Nút liên hệ nổi bên trái (Zalo, Messenger, gọi hotline), theo mẫu trên hwingroup.com.
 * Icon Zalo / Messenger lấy nguyên từ hwingroup.com (public/brand/contact/).
 * Số hiển thị và số quay là MỘT số (trang gốc hiển thị 0968… nhưng quay 0977…; ở đây thống nhất theo số hiển thị).
 * Trên điện thoại, ẩn khi vùng có CTA của trang đang hiển thị (cùng cơ chế với nút trợ lý) để không che nút mua / lưu.
 */
export function FloatingContacts() {
  const pathname = usePathname();
  const avoid = useLauncherAvoidance(pathname);
  // Footer đã có hotline, Zalo, Messenger: ẩn cụm nút nổi khi footer hiển thị (mọi kích thước màn hình).
  const atFooter = useLauncherAvoidance(pathname, '[data-float-avoid]');
  const { hotline, zalo, messenger } = BRAND.contact;
  return (
    <nav aria-label="Liên hệ nhanh" className={`float-contacts${avoid ? ' is-avoiding' : ''}${atFooter ? ' is-at-footer' : ''}${pathname.startsWith('/san-pham/') ? ' float-contacts--above-bar' : ''}`}>
      <a href={zalo} target="_blank" rel="noopener noreferrer" className="float-btn float-btn-circle" aria-label="Chat Zalo với HWIN (mở thẻ mới)">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/contact/zalo.svg" alt="" width={34} height={34} />
      </a>
      <a href={messenger} target="_blank" rel="noopener noreferrer" className="float-btn float-btn-circle" aria-label="Nhắn Messenger cho HWIN (mở thẻ mới)">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/contact/messenger.svg" alt="" width={34} height={34} />
      </a>
      <a href={`tel:${hotline.tel}`} className="float-btn float-btn-call" aria-label={`Gọi hotline HWIN ${hotline.display}`}>
        <span className="float-call-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="#fff">
            <path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
          </svg>
        </span>
        <span className="float-call-text" aria-hidden="true">
          <span>Gọi tư vấn</span>
          <strong>{hotline.display}</strong>
        </span>
      </a>
    </nav>
  );
}
