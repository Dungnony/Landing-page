import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AdminRoot } from '@/components/admin/AdminShell';

export const metadata: Metadata = {
  title: { default: 'Quản trị', template: '%s | Quản trị HWIN' },
  robots: { index: false, follow: false },
};

/** Trang quản trị: giao diện client, mọi dữ liệu đọc / ghi qua /api/admin/* (server kiểm tra quyền từng request). */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminRoot>{children}</AdminRoot>;
}
