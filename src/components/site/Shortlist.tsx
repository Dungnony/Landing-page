'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ProductSummarySchema, type ProductSummary } from '@/lib/contracts';
import { shortlist, shortlistText, useShortlist } from '@/lib/client/shortlist';
import { BRAND_NAME } from '@/lib/site';
import { useControls } from '../providers/AppProviders';

/* ---------- Thông báo nhỏ (toast) ---------- */
let toastText = '';
let toastSeq = 0;
const toastListeners = new Set<() => void>();
export function notify(text: string) {
  toastText = text;
  toastSeq++;
  toastListeners.forEach((l) => l());
}
const subscribeToast = (l: () => void) => {
  toastListeners.add(l);
  return () => toastListeners.delete(l);
};

export function Toast() {
  const seq = useSyncExternalStore(subscribeToast, () => toastSeq, () => 0);
  const [visibleSeq, setVisibleSeq] = useState(0);
  useEffect(() => {
    if (!seq) return;
    const show = setTimeout(() => setVisibleSeq(seq), 0);
    const hide = setTimeout(() => setVisibleSeq(0), 2500);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [seq]);
  return (
    <div role="status" aria-live="polite" className={`site-toast${visibleSeq ? ' is-on' : ''}`}>
      {visibleSeq ? toastText : ''}
    </div>
  );
}

/* ---------- Đọc thông tin sản phẩm theo khóa (API công khai, đã có cache CDN) ---------- */
type Loaded = { status: 'ok'; product: ProductSummary } | { status: 'missing' } | { status: 'error' };
const cache = new Map<string, Loaded>();

async function loadProduct(key: string): Promise<Loaded> {
  const hit = cache.get(key);
  if (hit && hit.status !== 'error') return hit;
  let result: Loaded;
  try {
    const res = await fetch(`/api/products/${encodeURIComponent(key)}`, { headers: { accept: 'application/json' } });
    if (res.status === 404) result = { status: 'missing' };
    else if (!res.ok) result = { status: 'error' };
    else {
      const parsed = ProductSummarySchema.safeParse(await res.json());
      result = parsed.success ? { status: 'ok', product: parsed.data } : { status: 'error' };
    }
  } catch {
    result = { status: 'error' };
  }
  cache.set(key, result);
  return result;
}

/* ---------- Nút + hộp thoại "Danh sách quan tâm" ---------- */
export function ShortlistButton() {
  const keys = useShortlist();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const { openLeadForm } = useControls();

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void Promise.all(keys.map(async (k) => [k, await loadProduct(k)] as const)).then((rows) => {
      if (alive) setLoaded(Object.fromEntries(rows));
    });
    return () => {
      alive = false;
    };
  }, [open, keys]);

  const close = () => dialogRef.current?.close();
  const products = keys.flatMap((k) => {
    const l = loaded[k];
    return l?.status === 'ok' ? [l.product] : [];
  });

  const download = () => {
    const text = shortlistText(
      products.map((p) => ({ name: p.name, url: p.externalProductUrl })),
      BRAND_NAME,
    );
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hwin-danh-sach-quan-tam.txt';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <button
        type="button"
        className="site-bag"
        aria-label={`Mở danh sách quan tâm (${keys.length} sản phẩm)`}
        onClick={() => {
          dialogRef.current?.showModal();
          setOpen(true);
        }}
      >
        <svg width="22" height="24" viewBox="0 0 24 26" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
          <path d="M4 8h16l1 16H3L4 8zM8 8V6a4 4 0 0 1 8 0v2" />
        </svg>
        <span aria-hidden="true">{keys.length}</span>
      </button>
      <dialog
        ref={dialogRef}
        className="bag-dialog"
        aria-labelledby="bag-title"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          // Bấm vùng nền mờ bên ngoài khung thì đóng.
          const r = e.currentTarget.getBoundingClientRect();
          if (e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) close();
        }}
      >
        <div className="bag-heading">
          <h2 id="bag-title">Danh sách quan tâm</h2>
          <button type="button" aria-label="Đóng danh sách quan tâm" onClick={close}>
            ×
          </button>
        </div>
        <p className="bag-note">Danh sách chỉ lưu mã sản phẩm trên trình duyệt này để bạn so sánh và hỏi tư vấn. Đây không phải giỏ hàng; mua hàng và thanh toán thực hiện trên website chính thức của HWIN.</p>
        {keys.length === 0 ? (
          <p className="bag-note">Danh sách đang trống. Bấm dấu + cạnh một sản phẩm để lưu lại.</p>
        ) : (
          <ul className="bag-items">
            {keys.map((k) => {
              const l = loaded[k];
              const p = l?.status === 'ok' ? l.product : null;
              return (
                <li key={k} className="bag-row">
                  {p?.primaryImage ? (
                    // Ảnh lấy từ API (đã qua allowlist ở server).
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.primaryImage.url} alt="" width={60} height={60} loading="lazy" />
                  ) : (
                    <span className="bag-noimg" />
                  )}
                  <div>
                    {p ? (
                      <>
                        <h3>{p.name}</h3>
                        <Link href={`/san-pham/${p.slug}` as never} onClick={close}>
                          Xem sản phẩm →
                        </Link>
                      </>
                    ) : (
                      <h3 className="bag-muted">
                        {!l ? 'Đang tải…' : l.status === 'missing' ? 'Sản phẩm không còn hiển thị' : 'Chưa tải được thông tin sản phẩm'}
                      </h3>
                    )}
                  </div>
                  <button type="button" aria-label={`Bỏ ${p?.name ?? 'sản phẩm'} khỏi danh sách`} onClick={() => shortlist.remove(k)}>
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="bag-actions">
          <button type="button" className="bag-secondary" disabled={products.length === 0} onClick={download}>
            Tải danh sách (.txt)
          </button>
          <button
            type="button"
            className="bag-cta"
            disabled={products.length === 0}
            onClick={() => {
              close();
              openLeadForm({ productKey: products.length === 1 ? products[0]!.productKey : null, productName: products.map((p) => p.name).join(', ').slice(0, 300), source: 'form' });
            }}
          >
            Nhận tư vấn cho các sản phẩm này
          </button>
        </div>
      </dialog>
    </>
  );
}
