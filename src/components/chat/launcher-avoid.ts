'use client';

import { useEffect, useState } from 'react';

/**
 * Nút mở trợ lý nổi ở góc phải dưới. Vùng nào có CTA quan trọng (mua, xem chi tiết, lưu, hỏi trợ lý ngay trong trang)
 * đánh dấu `data-chat-avoid`; khi vùng đó đang nằm trong màn hình thì ẩn nút nổi để không che CTA.
 * Các vùng này luôn có sẵn nút "Hỏi trợ lý" riêng, nên khách không mất lối mở chat.
 * Trang đổi trạng thái vùng (ví dụ mở xem nhanh) thì phát sự kiện CHAT_AVOID_EVENT để quét lại.
 */
export const CHAT_AVOID_EVENT = 'hwin:chat-avoid';

export function useLauncherAvoidance(pathname: string, selector = '[data-chat-avoid]'): boolean {
  const [avoid, setAvoid] = useState(false);
  useEffect(() => {
    let io: IntersectionObserver | null = null;
    const visible = new Set<Element>();
    const scan = () => {
      io?.disconnect();
      visible.clear();
      const targets = [...document.querySelectorAll(selector)].filter((el) => el.getAttribute('data-chat-avoid') !== 'off');
      if (!targets.length) {
        setAvoid(false);
        return;
      }
      io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target);
          else visible.delete(e.target);
        }
        setAvoid(visible.size > 0);
      });
      targets.forEach((t) => io!.observe(t));
    };
    // Chờ trang mới gắn xong DOM.
    const t = window.setTimeout(scan, 0);
    window.addEventListener(CHAT_AVOID_EVENT, scan);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(CHAT_AVOID_EVENT, scan);
      io?.disconnect();
    };
  }, [pathname, selector]);
  return avoid;
}
