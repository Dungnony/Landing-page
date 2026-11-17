'use client';

import { useEffect, useState } from 'react';
import { ProductOfferSchema, type ProductOffer } from '@/lib/contracts';
import { BUY_CTA_LABEL, offerView } from '@/lib/client/offer-view';
import { track } from '@/lib/client/analytics';

type State = { status: 'loading' } | { status: 'loaded'; offer: ProductOffer } | { status: 'error' };

/**
 * Giá và tồn kho HIỆN HÀNH, lấy từ GET /api/products/{key}/offer (commerce adapter).
 * Trước khi tải xong (hoặc không có JavaScript), nút mua vẫn dẫn tới trang sản phẩm HWIN.
 * Hết hạn expiresAt thì tải lại; không bao giờ hiển thị giá đã hết hạn như giá hiện hành.
 */
export function OfferPanel({ productKey, externalProductUrl }: { productKey: string; externalProductUrl: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      try {
        const response = await fetch(`/api/products/${encodeURIComponent(productKey)}/offer`, { signal: controller.signal });
        const parsed = ProductOfferSchema.safeParse(await response.json());
        if (!response.ok || !parsed.success) throw new Error('offer');
        setState({ status: 'loaded', offer: parsed.data });
        if (parsed.data.expiresAt) {
          const ms = new Date(parsed.data.expiresAt).getTime() - Date.now();
          if (ms > 0 && ms < 24 * 60 * 60 * 1000) timer = setTimeout(() => setReloadKey((k) => k + 1), ms + 500);
        }
      } catch {
        if (!controller.signal.aborted) setState({ status: 'error' });
      }
    })();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [productKey, reloadKey]);

  const view = offerView(state.status === 'loaded' ? state.offer : null, externalProductUrl);

  return (
    <section aria-labelledby="offer-heading" className="rounded-none border border-line bg-paper p-5">
      <h2 id="offer-heading" className="sr-only">
        Giá và tình trạng
      </h2>
      <div aria-live="polite" aria-busy={state.status === 'loading'}>
        {state.status === 'loading' ? (
          <p className="text-muted">Đang lấy giá hiện hành…</p>
        ) : view.state === 'available' ? (
          <div className="space-y-1">
            {view.isTestData && <p className="inline-block rounded bg-amber-200 px-2 py-0.5 text-xs font-semibold text-amber-950">Dữ liệu thử, không phải giá thật</p>}
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-3xl font-normal tracking-tight text-charcoal">{view.priceText}</span>
              {view.regularPriceText && (
                <span className="text-muted line-through">
                  <span className="sr-only">Giá gốc </span>
                  {view.regularPriceText}
                </span>
              )}
            </p>
            <p className="text-sm text-ink">{view.stockText}</p>
            <p className="text-xs text-muted">
              {view.updatedText}. {view.note}
            </p>
          </div>
        ) : (
          <p className="text-sm text-ink">{view.note}</p>
        )}
      </div>
      <a
        href={view.ctaHref}
        onClick={() => track('purchase_click', { productKey })}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-4 flex w-full items-center justify-center rounded-none bg-copper-dark min-h-[54px] px-6 py-3 text-sm font-medium tracking-wide text-paper no-underline hover:bg-charcoal"
      >
        {BUY_CTA_LABEL}
        <span className="sr-only"> (mở trang HWIN trong thẻ mới)</span>
      </a>
    </section>
  );
}
