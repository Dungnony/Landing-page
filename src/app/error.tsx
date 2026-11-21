'use client';

import Link from 'next/link';
import { BRAND } from '@/lib/site';

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
      <h1 className="text-2xl font-semibold">Đã có sự cố tạm thời</h1>
      <p className="mt-3 text-muted">
        Trang hiện chưa tải được. Bạn có thể thử tải lại hoặc liên hệ trực tiếp {BRAND.name} qua hotline{' '}
        <a href={`tel:${BRAND.contact.hotline.tel}`} className="font-semibold text-copper-dark">
          {BRAND.contact.hotline.display}
        </a>
        .
      </p>
      {error.digest && <p className="mt-2 text-xs text-muted">Mã tham chiếu: {error.digest}</p>}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-full bg-copper-dark px-5 py-2 font-medium text-paper hover:bg-charcoal"
        >
          Thử lại
        </button>
        <Link href="/" className="rounded-full border border-charcoal px-5 py-2 font-medium no-underline hover:bg-copper-soft">
          Về trang chủ
        </Link>
      </div>
    </main>
  );
}
