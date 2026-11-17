'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { StaffMeResponse } from '@/lib/contracts';
import { adminFetch, setAdminTokenProvider } from '@/lib/client/admin-api';

type Mode = 'supabase' | 'local_preview' | 'unavailable';
type Status = 'loading' | 'signed_out' | 'forbidden' | 'ready' | 'unavailable' | 'error';

type Session = {
  mode: Mode | null;
  status: Status;
  me: StaffMeResponse | null;
  can: (permission: string) => boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

export function useAdminSession(): Session {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useAdminSession phải nằm trong AdminSessionProvider');
  return value;
}

/** Chỉ biến NEXT_PUBLIC_* (công khai) được đóng gói vào trình duyệt. Khóa publishable, không phải secret. */
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/**
 * Phiên đăng nhập trang quản trị. Vai trò và quyền LUÔN lấy từ GET /api/admin/me (server đọc StaffProfile);
 * giao diện chỉ dùng chúng để ẩn / hiện nút, mọi thao tác vẫn bị server kiểm tra lại.
 */
export function AdminSessionProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [me, setMe] = useState<StaffMeResponse | null>(null);
  const supabase = useRef<SupabaseClient | null>(null);

  const loadMe = useCallback(async () => {
    const result = await adminFetch<StaffMeResponse>('/api/admin/me');
    if (result.ok) {
      setMe(result.data);
      setStatus('ready');
    } else {
      setMe(null);
      setStatus(result.status === 401 ? 'signed_out' : result.status === 403 ? 'forbidden' : result.status === 503 ? 'unavailable' : 'error');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const config = await adminFetch<{ mode: Mode }>('/api/admin/auth/config');
      if (cancelled) return;
      const m = config.ok ? config.data.mode : 'unavailable';
      setMode(m);
      if (m === 'unavailable') return setStatus('unavailable');
      if (m === 'supabase') {
        if (!SUPABASE_URL || !SUPABASE_KEY) return setStatus('unavailable');
        supabase.current = createBrowserClient(SUPABASE_URL, SUPABASE_KEY);
        setAdminTokenProvider(async () => (await supabase.current!.auth.getSession()).data.session?.access_token ?? null);
      }
      await loadMe();
    })();
    return () => {
      cancelled = true;
    };
  }, [loadMe]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<string | null> => {
      if (mode === 'local_preview') {
        const result = await adminFetch('/api/admin/auth/preview-login', { method: 'POST', body: { email } });
        if (!result.ok) return result.status === 403 ? 'Email này không có hồ sơ nhân viên đang hoạt động.' : result.message;
      } else if (mode === 'supabase' && supabase.current) {
        const { error } = await supabase.current.auth.signInWithPassword({ email, password });
        if (error) return 'Email hoặc mật khẩu không đúng.';
      } else {
        return 'Đăng nhập chưa được cấu hình.';
      }
      await loadMe();
      return null;
    },
    [mode, loadMe],
  );

  const signOut = useCallback(async () => {
    if (mode === 'local_preview') await adminFetch('/api/admin/auth/preview-logout', { method: 'POST' });
    if (supabase.current) await supabase.current.auth.signOut();
    setMe(null);
    setStatus('signed_out');
  }, [mode]);

  const value = useMemo<Session>(
    () => ({ mode, status, me, can: (p) => !!me?.permissions.includes(p), signIn, signOut, reload: loadMe }),
    [mode, status, me, signIn, signOut, loadMe],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
