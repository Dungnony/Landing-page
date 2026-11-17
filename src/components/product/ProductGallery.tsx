'use client';

import Image from 'next/image';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { ProductImage } from '@/lib/contracts';

/**
 * Carousel ảnh thật của CÙNG sản phẩm (ảnh đã duyệt từ server).
 * Nút trước/sau, chỉ báo (ảnh nhỏ), vuốt, phím mũi tên, xem ảnh lớn (Escape để đóng). Không có hiệu ứng 3D.
 */
export function ProductGallery({ images, productName }: { images: ProductImage[]; productName: string }) {
  const [index, setIndex] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const swipeStart = useRef<number | null>(null);
  const count = images.length;

  if (count === 0) {
    return <div className="flex aspect-square items-center justify-center rounded-none border border-line bg-paper text-muted">Chưa có ảnh được duyệt</div>;
  }

  const go = (delta: number) => setIndex((i) => (i + delta + count) % count);
  const current = images[index]!;
  const altOf = (img: ProductImage, i: number) => img.alt || `${productName}, ảnh ${i + 1}`;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      go(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      go(1);
    }
  };
  const onPointerDown = (e: PointerEvent) => {
    swipeStart.current = e.clientX;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (swipeStart.current === null) return;
    const dx = e.clientX - swipeStart.current;
    swipeStart.current = null;
    if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
  };

  const controls = (size: 'sm' | 'lg') =>
    count > 1 ? (
      <>
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label="Ảnh trước"
          className={`absolute left-2 top-1/2 -translate-y-1/2 rounded-none bg-paper/90 text-charcoal shadow hover:bg-paper ${size === 'lg' ? 'h-12 w-12 text-2xl' : 'h-10 w-10 text-xl'}`}
        >
          ‹
        </button>
        <button
          type="button"
          onClick={() => go(1)}
          aria-label="Ảnh sau"
          className={`absolute right-2 top-1/2 -translate-y-1/2 rounded-none bg-paper/90 text-charcoal shadow hover:bg-paper ${size === 'lg' ? 'h-12 w-12 text-2xl' : 'h-10 w-10 text-xl'}`}
        >
          ›
        </button>
      </>
    ) : null;

  return (
    <div role="region" aria-roledescription="carousel" aria-label={`Ảnh sản phẩm ${productName}`} onKeyDown={onKeyDown}>
      <div
        className="relative aspect-square touch-pan-y select-none overflow-hidden rounded-none border border-line bg-paper"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
      >
        <button type="button" onClick={() => dialogRef.current?.showModal()} className="absolute inset-0 cursor-zoom-in" aria-label={`Xem ảnh lớn: ${altOf(current, index)}`}>
          <Image
            key={current.url}
            src={current.url}
            alt={altOf(current, index)}
            fill
            sizes="(min-width: 768px) 50vw, 100vw"
            className="object-contain p-4 motion-safe:animate-[fade_200ms_ease-out]"
            preload={index === 0}
            draggable={false}
          />
        </button>
        {controls('sm')}
        {count > 1 && (
          <p className="absolute bottom-2 right-3 rounded-none bg-paper/90 px-2 text-xs text-muted" aria-live="polite">
            {index + 1}/{count}
          </p>
        )}
      </div>

      {count > 1 && (
        <ul className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="Chọn ảnh">
          {images.map((img, i) => (
            <li key={img.url} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Ảnh ${i + 1}/${count}`}
                aria-current={i === index ? 'true' : undefined}
                className={`relative block h-16 w-16 overflow-hidden rounded-lg border-2 bg-paper ${i === index ? 'border-copper' : 'border-line'}`}
              >
                <Image src={img.url} alt="" fill sizes="64px" className="object-contain p-1" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <dialog ref={dialogRef} aria-label={`Ảnh lớn: ${productName}`} className="m-auto h-[90vh] w-[min(96vw,1100px)] max-w-none rounded-none bg-paper p-0">
        <div className="relative h-full w-full" onKeyDown={onKeyDown}>
          <Image src={current.url} alt={altOf(current, index)} fill sizes="96vw" className="object-contain p-6" />
          {controls('lg')}
          <form method="dialog">
            <button type="submit" className="absolute right-3 top-3 rounded-none bg-charcoal px-4 py-2 text-sm font-medium text-paper" autoFocus>
              Đóng
            </button>
          </form>
        </div>
      </dialog>
    </div>
  );
}
