'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { AdminSessionProvider, useAdminSession } from './AdminSession';
import { Button, inputClass, Loading } from './ui';

const NAV: { href: string; label: string; permission: string }[] = [
  { href: '/admin', label: 'Tổng quan', permission: 'admin.access' },
  { href: '/admin/products', label: 'Sản phẩm', permission: 'content.read' },
  { href: '/admin/categories', label: 'Danh mục', permission: 'content.read' },
  { href: '/admin/knowledge', label: 'Kiến thức', permission: 'content.read' },
  { href: '/admin/leads', label: 'Yêu cầu tư vấn', permission: 'lead.read' },
  { href: '/admin/chat', label: 'Chatbot', permission: 'chat.review' },
  { href: '/admin/staff', label: 'Nhân viên', permission: 'staff.manage' },
  { href: '/admin/audit', label: 'Nhật ký', permission: 'audit.read' },
];

const ROLE_LABEL: Record<string, string> = { admin: 'Admin', editor: 'Editor', support: 'Support' };

export function AdminRoot({ children }: { children: ReactNode }) {
  return (
    <AdminSessionProvider>
      <Gate>{children}</Gate>
    </AdminSessionProvider>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const { status, mode } = useAdminSession();
  if (status === 'loading') return <Centered><Loading label="Đang kiểm tra đăng nhập…" /></Centered>;
  if (status === 'unavailable')
    return (
      <Centered>
        <h1 className="text-xl font-semibold">Trang quản trị chưa sẵn sàng</h1>
        <p className="mt-2 text-sm text-muted">Đăng nhập nhân viên (Supabase Auth) hoặc database chưa được cấu hình. Xem docs/ADMIN.md.</p>
      </Centered>
    );
  if (status === 'error')
    return (
      <Centered>
        <h1 className="text-xl font-semibold">Không tải được trang quản trị</h1>
        <p className="mt-2 text-sm text-muted">Máy chủ đang lỗi. Vui lòng thử lại sau.</p>
      </Centered>
    );
  if (status === 'signed_out') return <LoginForm preview={mode === 'local_preview'} />;
  if (status === 'forbidden') return <Forbidden />;
  return <Shell>{children}</Shell>;
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <main id="main" className="mx-auto max-w-md px-4 py-16">
      <div className="rounded-2xl border border-line bg-paper p-6">{children}</div>
    </main>
  );
}

function PreviewLabel() {
  return (
    <p role="status" className="rounded-lg bg-amber-200 px-3 py-1.5 text-xs font-semibold text-amber-950">
      PREVIEW CỤC BỘ: đăng nhập không qua Supabase, chỉ dùng trên máy phát triển. Quyền vẫn kiểm tra theo StaffProfile.
    </p>
  );
}

function LoginForm({ preview }: { preview: boolean }) {
  const { signIn } = useAdminSession();
  const id = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setError(await signIn(email.trim(), password));
    setPending(false);
  };
  return (
    <Centered>
      <h1 className="text-xl font-semibold">Đăng nhập quản trị HWIN</h1>
      {preview && <div className="mt-3"><PreviewLabel /></div>}
      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
        <div>
          <label htmlFor={`${id}-email`} className="block text-sm font-medium">
            Email
          </label>
          <input id={`${id}-email`} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={`mt-1 ${inputClass}`} />
        </div>
        {!preview && (
          <div>
            <label htmlFor={`${id}-password`} className="block text-sm font-medium">
              Mật khẩu
            </label>
            <input id={`${id}-password`} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={`mt-1 ${inputClass}`} />
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-800">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" pending={pending} className="w-full">
          Đăng nhập
        </Button>
      </form>
    </Centered>
  );
}

function Forbidden() {
  const { signOut } = useAdminSession();
  return (
    <Centered>
      <h1 className="text-xl font-semibold">Tài khoản không có quyền vào trang quản trị</h1>
      <p className="mt-2 text-sm text-muted">Tài khoản chưa được cấp hồ sơ nhân viên hoặc đã bị vô hiệu hóa. Liên hệ Admin.</p>
      <Button className="mt-4" onClick={() => void signOut()}>
        Đăng xuất
      </Button>
    </Centered>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { me, can, signOut, mode } = useAdminSession();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const items = NAV.filter((n) => can(n.permission));
  const active = (href: string) => (href === '/admin' ? pathname === '/admin' : pathname.startsWith(href));

  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-line bg-paper md:sticky md:top-0 md:h-screen md:w-56 md:shrink-0 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-4 py-3">
          <Link href="/admin" className="font-bold text-charcoal no-underline">
            HWIN <span className="font-normal text-muted">Quản trị</span>
          </Link>
          <button type="button" className="rounded-lg px-2 py-1 text-sm md:hidden" aria-expanded={menuOpen} aria-controls="admin-nav" onClick={() => setMenuOpen((o) => !o)}>
            Menu
          </button>
        </div>
        <nav id="admin-nav" aria-label="Quản trị" className={`${menuOpen ? 'block' : 'hidden'} px-2 pb-3 md:block`}>
          <ul className="space-y-0.5">
            {items.map((n) => (
              <li key={n.href}>
                <Link
                  href={n.href as never}
                  onClick={() => setMenuOpen(false)}
                  aria-current={active(n.href) ? 'page' : undefined}
                  className={`block rounded-lg px-3 py-2 text-sm no-underline ${active(n.href) ? 'bg-copper-soft font-semibold text-copper-dark' : 'text-ink hover:bg-ivory'}`}
                >
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-line px-3 pt-3 text-xs text-muted">
            <p className="truncate font-medium text-ink">{me?.displayName ?? me?.email}</p>
            <p>Vai trò: {ROLE_LABEL[me?.role ?? ''] ?? me?.role}</p>
            <button type="button" onClick={() => void signOut()} className="mt-2 font-semibold text-copper-dark underline">
              Đăng xuất
            </button>
          </div>
        </nav>
      </aside>
      <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {mode === 'local_preview' && <div className="mb-4"><PreviewLabel /></div>}
        {children}
      </main>
    </div>
  );
}
