import { useSyncExternalStore } from 'react';

/**
 * "Danh sách quan tâm": CHỈ lưu productKey trong localStorage của trình duyệt.
 * Không lưu tên, thông tin khách hay hội thoại; không gửi lên server; không phải giỏ hàng.
 * Thông tin hiển thị (tên, ảnh, link) đọc lại từ API sản phẩm công khai khi mở danh sách.
 */
const KEY = 'hwin-shortlist-v2';
const MAX_ITEMS = 30;
const KEY_RE = /^[a-z0-9][a-z0-9-]{0,119}$/;

export function cleanKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x !== 'string' || !KEY_RE.test(x) || out.includes(x)) continue;
    out.push(x);
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

let keys: string[] | null = null;
const listeners = new Set<() => void>();
const EMPTY: string[] = [];

function load(): string[] {
  if (keys) return keys;
  try {
    keys = cleanKeys(JSON.parse(window.localStorage.getItem(KEY) ?? '[]'));
  } catch {
    keys = [];
  }
  return keys;
}

function save(next: string[]) {
  keys = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* Trình duyệt chặn lưu trữ: vẫn dùng được trong phiên hiện tại. */
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    keys = null;
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export const shortlist = {
  has: (productKey: string) => load().includes(productKey),
  add(productKey: string) {
    if (!load().includes(productKey)) save(cleanKeys([...load(), productKey]));
  },
  remove(productKey: string) {
    save(load().filter((k) => k !== productKey));
  },
  /** Trả true nếu sau thao tác sản phẩm nằm trong danh sách. */
  toggle(productKey: string): boolean {
    if (shortlist.has(productKey)) {
      shortlist.remove(productKey);
      return false;
    }
    shortlist.add(productKey);
    return true;
  },
};

export function useShortlist(): string[] {
  return useSyncExternalStore(subscribe, load, () => EMPTY);
}

/** Nội dung file TXT tải về: chỉ tên sản phẩm và link trang sản phẩm chính thức. */
export function shortlistText(items: { name: string; url: string }[], brand: string, now: Date = new Date()): string {
  const lines = [
    `${brand.toUpperCase()} — DANH SÁCH QUAN TÂM`,
    `Tạo lúc ${now.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}. Đây không phải đơn hàng; giá và đặt hàng xem tại website chính thức.`,
    '',
    ...items.flatMap((i, n) => [`${n + 1}. ${i.name}`, `   ${i.url}`]),
  ];
  return lines.join('\n') + '\n';
}
