import Image from 'next/image';
import Link from 'next/link';
import type { ProductCardData } from '@/lib/storefront-types';

/** Thẻ sản phẩm trong lưới danh mục. Không có giá (giá hiện hành chỉ ở trang chi tiết, lấy từ HWIN). */
export function ProductCard({ product, preload = false }: { product: ProductCardData; preload?: boolean }) {
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-none border border-line bg-paper transition-shadow hover:shadow-md">
      <Link href={`/san-pham/${product.slug}` as never} className="flex h-full flex-col no-underline">
        <div className="relative aspect-square bg-ivory">
          {product.primaryImage ? (
            <Image
              src={product.primaryImage.url}
              alt={product.primaryImage.alt ?? product.name}
              fill
              sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
              className="object-contain p-3 transition-transform duration-700 group-hover:scale-[1.04]"
              preload={preload}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted">Chưa có ảnh</div>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-2 p-4">
          {product.brand && <p className="text-[10px] uppercase tracking-[0.16em] text-muted">{product.brand}</p>}
          <h3 className="text-base font-medium leading-snug text-charcoal group-hover:text-copper-dark">{product.name}</h3>
          {product.highlights.length > 0 && (
            <dl className="mt-auto space-y-1 text-sm text-muted">
              {product.highlights.map((h) => (
                <div key={h.label} className="flex flex-wrap gap-x-1">
                  <dt className="shrink-0">{h.label}:</dt>
                  <dd className="line-clamp-2 min-w-0 text-ink">{h.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </Link>
    </article>
  );
}
