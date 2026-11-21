'use client';

import Image from 'next/image';
import Link from 'next/link';
import type { ChatResponse } from '@/lib/contracts';
import { BUY_CTA_LABEL, offerView } from '@/lib/client/offer-view';
import { track } from '@/lib/client/analytics';

/**
 * Một câu trả lời của trợ lý. Văn bản là text thuần (không render HTML/markdown từ model).
 * Thẻ sản phẩm, thẻ giá, nguồn và link đều dựng từ dữ liệu server trả về, không lấy URL từ văn bản AI.
 */
export function ChatAnswer({
  response,
  onOpenLead,
  onNavigate,
}: {
  response: ChatResponse;
  onOpenLead: (productKey: string | null, productName: string | null) => void;
  onNavigate: () => void;
}) {
  const products = new Map(response.productCards.map((p) => [p.productKey, p]));
  const productHref = (productKey: string) => `/san-pham/${products.get(productKey)?.slug ?? productKey}`;

  return (
    <div className="max-w-[92%] space-y-2">
      <p className="whitespace-pre-wrap break-words rounded-xl bg-ivory px-3 py-2 text-sm">{response.answer}</p>

      {response.productCards.length > 0 && (
        <ul className="space-y-2" aria-label="Sản phẩm liên quan">
          {response.productCards.map((p) => (
            <li key={p.productKey} className="rounded-xl border border-line bg-paper p-2.5">
              <div className="flex items-center gap-3">
                <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-ivory">
                  {p.primaryImage && <Image src={p.primaryImage.url} alt="" fill sizes="48px" className="object-contain p-1" />}
                </span>
                <div className="min-w-0 flex-1">
                  <Link href={productHref(p.productKey) as never} onClick={onNavigate} className="block text-sm font-medium text-charcoal no-underline hover:text-copper-dark">
                    {p.name}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                    <Link href={productHref(p.productKey) as never} onClick={onNavigate} className="font-medium text-copper-dark underline">
                      Xem chi tiết
                    </Link>
                    {p.externalProductUrl && (
                      <a
                        href={p.externalProductUrl}
                        onClick={() => track('purchase_click', { productKey: p.productKey })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-copper-dark underline"
                      >
                        {BUY_CTA_LABEL} ↗
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {response.offerCards.map((offer) => {
        const view = offerView(offer, offer.externalProductUrl);
        const name = products.get(offer.productKey)?.name;
        return (
          <div key={offer.productKey} className="rounded-xl border border-line bg-paper p-3 text-sm">
            {name && <p className="font-medium">{name}</p>}
            {view.state === 'available' ? (
              <>
                {view.isTestData && <p className="inline-block rounded bg-amber-200 px-1.5 text-xs font-semibold text-amber-950">Dữ liệu thử</p>}
                <p className="text-base font-bold">{view.priceText}</p>
                <p className="text-xs text-muted">
                  {view.stockText}. {view.updatedText}.
                </p>
              </>
            ) : (
              <p className="text-xs text-muted">{view.note}</p>
            )}
            <a href={view.ctaHref} onClick={() => track('purchase_click', { productKey: offer.productKey })} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block font-semibold text-copper-dark underline">
              {BUY_CTA_LABEL}
            </a>
          </div>
        );
      })}

      {response.sources.length > 0 && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer select-none">Nguồn ({response.sources.length})</summary>
          <ul className="mt-1 space-y-1 pl-3">
            {response.sources.map((s) => (
              <li key={s.evidenceId} className="break-words">
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-copper-dark">
                    {s.label}
                  </a>
                ) : (
                  s.label
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {response.suggestedActions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {response.suggestedActions.map((action, i) =>
            action.type === 'open_lead_form' ? (
              <button
                key={`lead-${i}`}
                type="button"
                onClick={() => onOpenLead(action.productKey, action.productKey ? (products.get(action.productKey)?.name ?? null) : null)}
                className="rounded-full border border-copper px-3 py-1 text-xs font-medium text-copper-dark hover:bg-copper-soft"
              >
                Yêu cầu tư vấn
              </button>
            ) : (
              <Link
                key={`product-${action.productKey}`}
                href={productHref(action.productKey) as never}
                onClick={onNavigate}
                className="rounded-full border border-copper px-3 py-1 text-xs font-medium text-copper-dark no-underline hover:bg-copper-soft"
              >
                Xem {products.get(action.productKey)?.name ?? 'sản phẩm'}
              </Link>
            ),
          )}
        </div>
      )}
    </div>
  );
}
