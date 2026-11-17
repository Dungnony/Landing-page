'use client';

import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { formatDateTime } from '@/lib/format';
import { adminFetch, type ApiFailure, type ApiResult } from '@/lib/client/admin-api';

/** Thành phần giao diện dùng chung của trang quản trị. */

export const fmt = (iso: string | null | undefined) => (iso ? formatDateTime(iso) : '—');

/** Đọc một endpoint quản trị; `reload()` để tải lại sau thao tác ghi. Dữ liệu cũ được giữ trong lúc tải lại. */
export function useAdminQuery<T>(path: string | null) {
  const [version, setVersion] = useState(0);
  const key = path ? `${path}#${version}` : null;
  const [state, setState] = useState<{ key: string | null; data: T | null; error: ApiFailure | null }>({ key: null, data: null, error: null });
  useEffect(() => {
    if (!path || !key) return;
    let cancelled = false;
    void adminFetch<T>(path).then((r) => {
      if (!cancelled) setState(r.ok ? { key, data: r.data, error: null } : { key, data: null, error: r });
    });
    return () => {
      cancelled = true;
    };
  }, [path, key]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: state.data, error: state.error, loading: !!key && state.key !== key, reload };
}

/**
 * Thao tác ghi: khóa nút trong lúc chạy (không gửi trùng), giữ lỗi để hiển thị.
 * Trả kết quả cho nơi gọi; chỉ coi là thành công khi API trả 2xx.
 */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiFailure | null>(null);
  const busy = useRef(false);
  const run = useCallback(async <T,>(fn: () => Promise<ApiResult<T>>): Promise<ApiResult<T> | null> => {
    if (busy.current) return null;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const result = await fn();
      if (!result.ok) setError(result);
      return result;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, []);
  return { pending, error, setError, run };
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold">{title}</h1>
        {description && <div className="mt-1 text-sm text-muted">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, children, actions, className = '' }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-paper p-4 sm:p-5 ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-charcoal text-paper hover:bg-copper-dark',
  secondary: 'border border-charcoal text-charcoal hover:bg-copper-soft',
  danger: 'border border-red-800 text-red-800 hover:bg-red-50',
  ghost: 'text-ink hover:bg-copper-soft',
};

export function Button({ variant = 'secondary', pending, children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; pending?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || pending}
      aria-busy={pending || undefined}
      className={`inline-flex items-center justify-center rounded-full px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
    >
      {pending ? 'Đang xử lý…' : children}
    </button>
  );
}

const BADGE: Record<string, string> = {
  draft: 'bg-amber-100 text-amber-900',
  approved: 'bg-sky-100 text-sky-900',
  published: 'bg-emerald-100 text-emerald-900',
  archived: 'bg-stone-200 text-stone-700',
  open: 'bg-red-100 text-red-900',
  resolved: 'bg-emerald-100 text-emerald-900',
  new: 'bg-amber-100 text-amber-900',
  assigned: 'bg-sky-100 text-sky-900',
  contacted: 'bg-indigo-100 text-indigo-900',
  closed: 'bg-stone-200 text-stone-700',
  dismissed: 'bg-stone-200 text-stone-700',
  faq_drafted: 'bg-emerald-100 text-emerald-900',
};
export const STATUS_LABEL: Record<string, string> = {
  draft: 'Nháp',
  approved: 'Đã duyệt',
  published: 'Đang xuất bản',
  archived: 'Đã thu hồi',
  open: 'Đang mở',
  resolved: 'Đã đóng',
  new: 'Mới',
  assigned: 'Đã phân công',
  contacted: 'Đã liên hệ',
  closed: 'Đã đóng',
  dismissed: 'Đã bỏ qua',
  faq_drafted: 'Đã tạo FAQ nháp',
  missing: 'Thiếu',
  conflict: 'Mâu thuẫn',
  needs_verification: 'Cần xác minh',
  suspicious_text: 'Chữ đáng ngờ',
  missing_knowledge: 'Thiếu kiến thức',
  ambiguous: 'Câu hỏi mơ hồ',
  tool_error: 'Lỗi công cụ / hệ thống',
};

export function Badge({ value, label }: { value: string; label?: string }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[value] ?? 'bg-copper-soft text-copper-dark'}`}>{label ?? STATUS_LABEL[value] ?? value}</span>;
}

export function ErrorNotice({ error, onRetry }: { error: ApiFailure | null; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
      <p>{error.message}</p>
      {error.details.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {error.details.map((d) => (
            <li key={`${d.path}-${d.message}`}>
              {d.path ? <code>{d.path}</code> : null} {d.message}
            </li>
          ))}
        </ul>
      )}
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-1 font-semibold underline">
          Thử lại
        </button>
      )}
    </div>
  );
}

export function Loading({ label = 'Đang tải…' }: { label?: string }) {
  return (
    <p role="status" className="py-6 text-sm text-muted">
      {label}
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{children}</p>;
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor: string }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <div className="mt-1">{children}</div>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export const inputClass = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm';

/** Bảng có cuộn ngang riêng (không làm trang tràn ngang trên màn hình nhỏ). */
export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-paper">
      <table className="w-full min-w-[640px] text-left text-sm">{children}</table>
    </div>
  );
}
export const th = 'border-b border-line bg-ivory px-3 py-2 font-semibold text-ink';
export const td = 'border-b border-line px-3 py-2 align-top';
