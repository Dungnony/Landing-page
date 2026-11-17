'use client';

import { useEffect } from 'react';
import { track } from '@/lib/client/analytics';
import { pageContextStore } from '../chat/page-context-store';
import { useControls } from '../providers/AppProviders';

/** Đặt ngữ cảnh trang cho khung chat khi trang hiển thị; xóa khi rời trang. */
export function ChatPageContext({ categoryKey, productKey }: { categoryKey: string | null; productKey: string | null }) {
  useEffect(() => {
    const value = { categoryKey, productKey };
    pageContextStore.set(value);
    return () => pageContextStore.clear(value);
  }, [categoryKey, productKey]);
  return null;
}

/** Lần ghi product_view gần nhất: chống đếm trùng khi component gắn lại (React Strict Mode, làm mới layout). */
let lastProductView: { key: string; at: number } | null = null;

/** Một lần mỗi lần xem trang sản phẩm (kể cả chuyển trang phía client). Chỉ gửi khóa sản phẩm và danh mục. */
export function TrackProductView({ productKey, categoryKey }: { productKey: string; categoryKey: string }) {
  useEffect(() => {
    const now = Date.now();
    if (lastProductView && lastProductView.key === productKey && now - lastProductView.at < 2000) return;
    lastProductView = { key: productKey, at: now };
    track('product_view', { productKey, categoryKey });
  }, [productKey, categoryKey]);
  return null;
}

/** Link sang trang mua của HWIN, ghi purchase_click (lượt bấm, không phải doanh thu). */
export function BuyLink({ href, productKey, className, children }: { href: string; productKey: string; className?: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className} onClick={() => track('purchase_click', { productKey })}>
      {children}
    </a>
  );
}

export function AskAssistantButton({ className, children }: { className?: string; children: React.ReactNode }) {
  const { openChat } = useControls();
  return (
    <button type="button" onClick={openChat} className={className}>
      {children}
    </button>
  );
}

export function LeadFormButton({ productKey, productName, className, children }: { productKey?: string; productName?: string; className?: string; children: React.ReactNode }) {
  const { openLeadForm } = useControls();
  return (
    <button type="button" onClick={() => openLeadForm({ productKey: productKey ?? null, productName: productName ?? null, source: 'form' })} className={className}>
      {children}
    </button>
  );
}
