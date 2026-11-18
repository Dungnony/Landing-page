'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BRAND } from '@/lib/site';
import { useLauncherAvoidance } from '../chat/launcher-avoid';

/**
 * Thanh liên hệ nhanh bên trái (gọi hotline, Zalo, Messenger), cùng phong cách với web: nền trắng, viền mảnh,
 * nút gọi màu navy HWIN. Rê chuột / focus hiện nhãn bên cạnh.
 * Icon Zalo / Messenger lấy nguyên từ hwingroup.com (public/brand/contact/).
 * Số hiển thị và số quay là MỘT số (trang gốc hiển thị 0968… nhưng quay 0977…; ở đây thống nhất theo số hiển thị).
 * Tự ẩn khi CTA của trang (điện thoại) hoặc footer (mọi màn hình, vì footer đã có đủ liên hệ) đang hiển thị.
 */
export function FloatingContacts() {
  const pathname = usePathname();
  const avoid = useLauncherAvoidance(pathname);
  const atFooter = useLauncherAvoidance(pathname, '[data-float-avoid]');
  const { hotline, zalo, messenger } = BRAND.contact;
  // Điện thoại: gộp thành một nút "Liên hệ", chạm để bung 3 lựa chọn (máy tính luôn hiện đủ, nút gộp bị ẩn bằng CSS).
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <nav
      aria-label="Liên hệ nhanh với HWIN"
      className={`float-contacts${open ? ' is-open' : ''}${avoid && !open ? ' is-avoiding' : ''}${atFooter ? ' is-at-footer' : ''}${pathname.startsWith('/san-pham/') ? ' float-contacts--above-bar' : ''}`}
    >
      <button type="button" className="float-toggle" aria-expanded={open} aria-controls="float-items" aria-label={open ? 'Đóng liên hệ nhanh' : 'Mở liên hệ nhanh: gọi, Zalo, Messenger'} onClick={() => setOpen((v) => !v)}>
        {open ? (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
            <path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
          </svg>
        )}
      </button>
      <div id="float-items" className="float-items">
      <a href={`tel:${hotline.tel}`} className="float-item float-item--call" aria-label={`Gọi hotline HWIN ${hotline.display}`}>
        <span className="float-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
            <path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
          </svg>
        </span>
        <span className="float-label" aria-hidden="true">
          <small>Hotline</small>
          {hotline.display}
        </span>
      </a>
      <a href={zalo} target="_blank" rel="noopener noreferrer" className="float-item" aria-label="Chat Zalo với HWIN (mở thẻ mới)">
        <span className="float-icon" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/contact/zalo.svg" alt="" width={26} height={26} />
        </span>
        <span className="float-label" aria-hidden="true">
          <small>Nhắn tin</small>
          Chat Zalo
        </span>
      </a>
      <a href={messenger} target="_blank" rel="noopener noreferrer" className="float-item" aria-label="Nhắn Messenger cho HWIN (mở thẻ mới)">
        <span className="float-icon" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/contact/messenger.svg" alt="" width={26} height={26} />
        </span>
        <span className="float-label" aria-hidden="true">
          <small>Nhắn tin</small>
          Messenger
        </span>
      </a>
      </div>
    </nav>
  );
}
