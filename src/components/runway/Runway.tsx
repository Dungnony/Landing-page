'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RunwayData, RunwayItem } from '@/lib/storefront-types';
import { shortlist, useShortlist } from '@/lib/client/shortlist';
import { BUY_CTA_LABEL } from '@/lib/client/offer-view';
import { BuyLink, ChatPageContext } from '../site/ActionButtons';
import { notify } from '../site/Shortlist';
import { useControls } from '../providers/AppProviders';
import { CHAT_AVOID_EVENT } from '../chat/launcher-avoid';
import { createEngine, type Engine } from './engine';
import './runway.css';

const SPEED_MS = 5000;
const pad = (i: number) => String(i + 1).padStart(2, '0');
const href = (p: RunwayItem) => `/san-pham/${p.slug}` as never;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ArrowLeft = () => (
  <svg width="26" height="14" viewBox="0 0 26 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M25 7H1M7 1L1 7l6 6" />
  </svg>
);
const ArrowRight = ({ w = 26, h = 14 }: { w?: number; h?: number }) => (
  <svg width={w} height={h} viewBox="0 0 26 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M1 7h24M19 1l6 6-6 6" />
  </svg>
);

/** Ảnh sản phẩm có trạng thái thay thế khi thiếu ảnh hoặc tải lỗi (không thay bằng ảnh sản phẩm khác). */
function ProductImage({ item, sizes, preload = false, alt = '' }: { item: RunwayItem; sizes: string; preload?: boolean; alt?: string }) {
  const [failed, setFailed] = useState(false);
  if (!item.primaryImage || failed) {
    return (
      <span className="rw__noimg" role={alt ? 'img' : undefined} aria-label={alt || undefined}>
        {item.primaryImage ? 'Không tải được ảnh' : 'Chưa có ảnh'}
      </span>
    );
  }
  return <Image src={item.primaryImage.url} alt={alt} fill sizes={sizes} className="rw__img" draggable={false} preload={preload} onError={() => setFailed(true)} />;
}

/**
 * Trang chủ dạng "runway": vòng trưng bày sản phẩm + bảng "Trong gian này" + xem nhanh.
 * Dữ liệu đã xuất bản do Server Component truyền vào. Không có giá ở đây: giá hiện hành chỉ ở trang chi tiết.
 */
export function Runway({ data }: { data: RunwayData }) {
  const { items } = data;
  const n = items.length;
  const N = n <= 1 ? n : n * Math.ceil(8 / n);
  const many = n > 1;
  const rootRef = useRef<HTMLElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const lbModelRef = useRef<HTMLDivElement>(null);
  const panelHover = useRef(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [cycle, setCycle] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [closing, setClosing] = useState(false);
  const saved = useShortlist();
  const { openChat, chatOpen, lead } = useControls();
  const active = items[index];

  /* Engine: dựng một lần cho mỗi số lượng sản phẩm; dọn listener/observer/timer khi gỡ. */
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !n) return;
    root.classList.add('rw--js');
    const engine = createEngine(root, n, N, {
      onIndex: (i) => {
        setIndex(i);
        setZoom(false);
      },
      onOpen: () => {
        setPlaying(false);
        setZoom(true);
      },
      onFirstVisible: () => {
        const reveal = () => root.classList.add('is-revealed');
        if (reducedMotion()) reveal();
        else requestAnimationFrame(() => requestAnimationFrame(reveal));
        if (!reducedMotion() && n > 1) setPlaying(true);
      },
      onInteract: () => setCycle((c) => c + 1),
    });
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [n, N]);

  /* Đổi sản phẩm: thanh tiến trình, vệt sáng, thông báo cho trình đọc màn hình. */
  const firstIndex = useRef(true);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !n) return;
    root.style.setProperty('--rw-progress', ((index + 1) / n).toFixed(3));
    if (firstIndex.current) {
      firstIndex.current = false;
      return;
    }
    const stage = root.querySelector<HTMLElement>('[data-rw-stage]');
    if (stage && !reducedMotion()) {
      stage.classList.remove('is-sweep');
      void stage.offsetWidth;
      stage.classList.add('is-sweep');
    }
    const live = root.querySelector('[data-rw-live]');
    if (live) live.textContent = `Sản phẩm ${index + 1} trên ${n}: ${items[index]?.name ?? ''}`;
  }, [index, n, items]);

  /*
   * Tự chạy 5 giây/sản phẩm. Tạm ngưng khi: đang kéo, rê chuột trên bảng, mở xem nhanh / chat / form / danh sách,
   * tab bị ẩn hoặc vòng trưng bày ra khỏi màn hình. Bấm nút trong bảng thì dừng hẳn (khách đang xem kỹ).
   */
  const paused = zoom || chatOpen || lead !== null;
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const ticks = root.querySelectorAll<HTMLElement>('[data-rw-tick]');
    ticks.forEach((t) => t.classList.remove('is-run'));
    if (!playing || paused) return;
    void root.offsetWidth;
    ticks[index]?.classList.add('is-run');
    const timer = window.setTimeout(() => {
      const e = engineRef.current;
      const dialogOpen = !!document.querySelector('dialog[open]');
      if (e && !e.isBusy() && !panelHover.current && !dialogOpen) e.next();
      else setCycle((c) => c + 1);
    }, SPEED_MS);
    return () => window.clearTimeout(timer);
  }, [index, playing, paused, cycle]);

  /* Xem nhanh: lớp phủ + phóng từ vị trí thẻ (FLIP). Báo cho nút chat nổi quét lại vùng cần tránh. */
  useLayoutEffect(() => {
    // Bật lớp trước khi đặt focus: phần tử visibility:hidden không nhận focus.
    rootRef.current?.classList.toggle('rw--zoom', zoom && !closing);
    window.dispatchEvent(new Event(CHAT_AVOID_EVENT));
    if (!zoom || closing) return;
    const model = lbModelRef.current;
    const from = engineRef.current?.frontFigure();
    rootRef.current?.querySelector<HTMLButtonElement>('[data-rw-zoom-close]')?.focus({ preventScroll: true });
    if (!model || !from || reducedMotion()) return;
    const a = from.getBoundingClientRect();
    const b = model.getBoundingClientRect();
    if (!b.height) return;
    model.style.transition = 'none';
    model.style.transform = `translate3d(${a.left - b.left}px, ${a.bottom - b.bottom}px, 0) scale(${a.height / b.height})`;
    void model.offsetWidth;
    model.style.transition = '';
    model.style.transform = '';
  }, [zoom, closing]);

  const closeTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  function closeZoom() {
    if (!zoom || closing) return;
    const model = lbModelRef.current;
    const from = engineRef.current?.frontFigure();
    const reduce = reducedMotion();
    if (model && from && !reduce) {
      const a = from.getBoundingClientRect();
      const b = model.getBoundingClientRect();
      if (b.height) model.style.transform = `translate3d(${a.left - b.left}px, ${a.bottom - b.bottom}px, 0) scale(${a.height / b.height})`;
    }
    setClosing(true);
    closeTimer.current = window.setTimeout(
      () => {
        setZoom(false);
        setClosing(false);
        // Trả focus về thẻ sản phẩm đang đứng trước.
        const hit = engineRef.current?.frontFigure()?.querySelector<HTMLElement>('[data-rw-go]');
        (hit ?? rootRef.current?.querySelector<HTMLElement>('[data-rw-stage]'))?.focus({ preventScroll: true });
      },
      reduce ? 0 : 650,
    );
  }

  /* Escape: chỉ đóng xem nhanh khi không có lớp trên cùng khác (chat tự xử lý Escape của nó, dialog gốc tự đóng). */
  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || chatOpen || document.querySelector('dialog[open]')) return;
      closeZoom();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (!n || !active) {
    return (
      <section className="rw-empty">
        <h1>Sản phẩm đang được cập nhật</h1>
        <p>Chưa có sản phẩm được xuất bản. Vui lòng quay lại sau.</p>
      </section>
    );
  }

  const group = items.map((p, i) => ({ p, i })).filter(({ p }) => p.categoryKey === active.categoryKey);
  const groupSaved = group.every(({ p }) => saved.includes(p.productKey));
  const engage = () => setPlaying(false);
  const categoryCount = data.categories.length;

  return (
    <section ref={rootRef} className={`rw${many ? '' : ' rw--single'}`} aria-label="Sản phẩm nổi bật">
      <ChatPageContext categoryKey={active.categoryKey} productKey={active.productKey} />
      <div className="rw__sticky">
        <div className="rw__grid">
          <div className="rw__left">
            <div className="rw__head">
              <div className="rw__intro">
                <p className="rw__eyebrow">HWIN · {data.categories.map((c) => c.name).join(' · ')}</p>
                <h1 className="rw__title">Chọn đồ cho căn bếp.</h1>
                <p className="rw__sub">
                  {n} sản phẩm từ {categoryCount} gian hàng.{many ? ' Kéo hoặc vuốt để xoay, bấm sản phẩm ở giữa để xem nhanh.' : ' Bấm vào sản phẩm để xem nhanh.'}
                </p>
              </div>
              <span className="rw__sr" aria-live="polite" aria-atomic="true" data-rw-live />
            </div>

            <div
              className="rw__stage"
              data-rw-stage
              tabIndex={0}
              role="region"
              aria-roledescription="carousel"
              aria-label={many ? 'Vòng sản phẩm: dùng phím mũi tên trái/phải hoặc vuốt để đổi sản phẩm' : 'Sản phẩm nổi bật'}
            >
              <div className="rw__actors">
                {Array.from({ length: N }, (_, a) => {
                  const p = items[a % n]!;
                  return (
                    <div key={a} className="rw__model" data-rw-model data-body={a} aria-hidden="true">
                      <span className="rw__shadow" />
                      <div className="rw__figure">
                        <ProductImage item={p} sizes="(min-width: 1440px) 440px, (min-width: 750px) 360px, 62vw" preload={a === 0} />
                        <button type="button" className="rw__hit" data-rw-go={a} tabIndex={-1} aria-label={`Sản phẩm ${(a % n) + 1}: ${p.name}`} />
                      </div>
                      <div className="rw__cap">
                        <span>
                          {pad(a % n)} · {p.categoryName}
                        </span>
                        <strong>{p.name}</strong>
                      </div>
                    </div>
                  );
                })}
              </div>
              <span className="rw__sweep" aria-hidden="true" />
              <span className="rw__cursor" data-rw-cursor aria-hidden="true">
                <span className="rw__cursor-in">
                  <span className="rw__cursor-label rw__cursor-drag">Kéo</span>
                  <span className="rw__cursor-label rw__cursor-view">Xem</span>
                </span>
              </span>
            </div>

            {many && (
              <div className="rw__controls">
                <button type="button" className="rw__icon rw__prev" aria-label="Sản phẩm trước" onClick={() => engineRef.current?.prev()}>
                  <ArrowLeft />
                </button>
                <div className="rw__ticks">
                  {items.map((p, i) => (
                    <button
                      key={p.productKey}
                      type="button"
                      className={`rw__tick${i < index ? ' is-past' : ''}`}
                      data-rw-tick={i}
                      aria-current={i === index ? 'true' : 'false'}
                      aria-label={`Sản phẩm ${i + 1}: ${p.name}`}
                      onClick={() => engineRef.current?.go(i)}
                    >
                      <span className="rw__tick-bar" />
                      <span className="rw__tick-label">
                        {pad(i)}
                        <span className="rw__tick-name">
                          {'  '}
                          {p.name}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                <span className="rw__count" aria-hidden="true">
                  {pad(index)} / {String(n).padStart(2, '0')}
                </span>
                <button type="button" className={`rw__icon rw__auto${playing ? ' is-playing' : ''}`} aria-pressed={playing} aria-label={playing ? 'Dừng tự chạy' : 'Bật tự chạy'} onClick={() => setPlaying((v) => !v)}>
                  <svg className="rw__play" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M7 4.5v15l12.5-7.5z" />
                  </svg>
                  <svg className="rw__pause" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M6.5 4.5h3.5v15H6.5zM14 4.5h3.5v15H14z" />
                  </svg>
                </button>
                <button type="button" className="rw__icon rw__next" aria-label="Sản phẩm kế tiếp" onClick={() => engineRef.current?.next()}>
                  <ArrowRight />
                </button>
              </div>
            )}

            <div
              className="rw__lb"
              role="dialog"
              aria-modal="false"
              aria-label="Xem nhanh sản phẩm"
              aria-hidden={!zoom}
              onClick={(e) => {
                if (e.target === e.currentTarget || (e.target as Element).hasAttribute('data-rw-lb-stage')) closeZoom();
              }}
            >
              {zoom && (
                <>
                  <div className="rw__lb-stage" data-rw-lb-stage>
                    <div className="rw__lb-model" ref={lbModelRef}>
                      <div className="rw__lb-figure">
                        <ProductImage item={active} alt={active.primaryImage?.alt ?? active.name} sizes="(min-width: 1024px) 50vw, 90vw" />
                      </div>
                    </div>
                    <div className="rw__lb-info" data-chat-avoid>
                      <p className="rw__lb-kicker">
                        Sản phẩm {pad(index)} · {active.categoryName}
                      </p>
                      <h2 className="rw__lb-name">{active.name}</h2>
                      {active.highlights.length > 0 ? (
                        <ol className="rw__lb-points">
                          {active.highlights.map((h, i) => (
                            <li key={h.label} style={{ ['--pi' as string]: i + 1 }}>
                              <span className="rw__pin-dot">{i + 1}</span>
                              <span>
                                <span className="rw__lb-label">{h.label}</span>
                                {h.value}
                              </span>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        active.shortDescription && <p className="rw__lb-desc">{active.shortDescription}</p>
                      )}
                      <div className="rw__lb-actions">
                        <Link href={href(active)} className="rw__cta">
                          Xem chi tiết sản phẩm <ArrowRight w={22} h={12} />
                        </Link>
                        <BuyLink href={active.externalProductUrl} productKey={active.productKey} className="rw__ghost">
                          {BUY_CTA_LABEL}
                          <span className="rw__sr"> (mở trang HWIN trong thẻ mới)</span>
                        </BuyLink>
                      </div>
                    </div>
                  </div>
                  <button type="button" className="rw__lb-close" data-rw-zoom-close aria-label="Đóng xem nhanh (Esc)" onClick={closeZoom}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                      <path d="M5 5l14 14M19 5L5 19" />
                    </svg>
                  </button>
                </>
              )}
            </div>
          </div>

          <aside
            className="rw__panel"
            data-chat-avoid
            aria-label={`Thông tin sản phẩm và gian ${active.categoryName}`}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') panelHover.current = true;
            }}
            onPointerLeave={() => {
              panelHover.current = false;
            }}
            onClickCapture={(e) => {
              if ((e.target as Element).closest('button, a')) engage();
            }}
          >
            <div className="rw__panel-inner">
              <div className="rw__panel-scroll">
                <div key={index} className="rw__focus is-in">
                  <p className="rw__type">
                    {pad(index)} · {active.categoryName}
                    {active.brand ? ` · ${active.brand}` : ''}
                  </p>
                  <h2 className="rw__focus-name">{active.name}</h2>
                  {active.highlights.length > 0 ? (
                    <dl className="rw__specs">
                      {active.highlights.map((h) => (
                        <div key={h.label}>
                          <dt>{h.label}</dt>
                          <dd>{h.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    active.shortDescription && <p className="rw__focus-desc">{active.shortDescription}</p>
                  )}
                </div>

                <div className="rw__panel-head">
                  <h3 className="rw__panel-title">Cùng gian {active.categoryName}</h3>
                  <span key={active.categoryKey} className="rw__label is-swap">
                    {group.length} sản phẩm
                  </span>
                </div>

                <ul key={active.categoryKey} className="rw__items is-in" role="list">
                  {group.map(({ p, i }, row) => {
                    const on = saved.includes(p.productKey);
                    return (
                      <li key={p.productKey} className={`rw__item${i === index ? ' is-hot' : ''}${on ? ' is-added' : ''}`} style={{ ['--i' as string]: row + 1 }}>
                        <button type="button" className="rw__media" aria-label={`Xem ${p.name} trên vòng trưng bày`} aria-current={i === index ? 'true' : undefined} onClick={() => engineRef.current?.go(i)}>
                          <ProductImage item={p} sizes="96px" />
                          <span className="rw__num">{row + 1}</span>
                        </button>
                        <div className="rw__info">
                          <span className="rw__type">{p.brand ?? p.categoryName}</span>
                          <Link href={href(p)} className="rw__name">
                            {p.name}
                          </Link>
                          {p.highlights[0] && <span className="rw__price">{p.highlights[0].value}</span>}
                        </div>
                        <button
                          type="button"
                          className="rw__add"
                          aria-pressed={on}
                          aria-label={on ? `Bỏ ${p.name} khỏi danh sách quan tâm` : `Lưu ${p.name} vào danh sách quan tâm`}
                          title={on ? 'Bỏ khỏi danh sách quan tâm' : 'Lưu vào danh sách quan tâm'}
                          onClick={() => notify(shortlist.toggle(p.productKey) ? 'Đã lưu vào danh sách quan tâm' : 'Đã bỏ khỏi danh sách quan tâm')}
                        >
                          <svg className="rw__plus" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
                            <path d="M12 4v16M4 12h16" />
                          </svg>
                          <svg className="rw__check" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                            <path d="M4.5 12.5l5 5L19.5 7" />
                          </svg>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {group.length > 1 && (
                  <div className="rw__bundle-row">
                    <span className="rw__bundle-note">Lưu {group.length} sản phẩm của gian này để so sánh và hỏi tư vấn.</span>
                    <button
                      type="button"
                      className="rw__bundle-save"
                      disabled={groupSaved}
                      onClick={() => {
                        group.forEach(({ p }) => shortlist.add(p.productKey));
                        notify(`Đã lưu ${group.length} sản phẩm vào danh sách quan tâm`);
                      }}
                    >
                      {groupSaved ? 'Đã lưu cả gian' : 'Lưu cả gian'}
                    </button>
                  </div>
                )}
              </div>

              <div className="rw__bundle">
                <Link href={href(active)} className="rw__cta">
                  <span>Xem chi tiết sản phẩm</span>
                  <ArrowRight w={22} h={12} />
                </Link>
                <div className="rw__bundle-2">
                  <BuyLink href={active.externalProductUrl} productKey={active.productKey} className="rw__ghost">
                    Mua tại HWIN
                    <span className="rw__sr"> (mở trang sản phẩm HWIN trong thẻ mới)</span>
                  </BuyLink>
                  <button type="button" className="rw__ghost" onClick={openChat}>
                    Hỏi trợ lý
                  </button>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}
