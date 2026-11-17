import Link from 'next/link';
import { STOREFRONTS } from '@/lib/product-display';

export default function NotFound() {
  return (
    <main id="main" className="mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
      <h1 className="text-2xl font-semibold">Không tìm thấy trang</h1>
      <p className="mt-3 text-muted">Sản phẩm có thể đã ngừng hiển thị hoặc đường dẫn chưa đúng.</p>
      <ul className="mt-6 flex flex-wrap justify-center gap-3">
        {STOREFRONTS.map((s) => (
          <li key={s.path}>
            <Link href={s.path} className="rounded-full border border-charcoal px-4 py-2 font-medium no-underline hover:bg-copper-soft">
              Xem {s.categoryKey === 'food' ? 'Food' : 'Gia dụng'}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
