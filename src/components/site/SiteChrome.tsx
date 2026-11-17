import Link from 'next/link';
import { STOREFRONTS } from '@/lib/product-display';
import { AskAssistantButton } from './ActionButtons';

export function SiteHeader() {
  return (
    <header className="border-b border-line bg-paper/90">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="flex shrink-0 items-baseline gap-2 text-charcoal no-underline">
          <span className="text-xl font-bold tracking-wide">HWIN</span>
          <span className="hidden text-sm text-muted sm:inline">Gia dụng &amp; Food</span>
        </Link>
        <nav aria-label="Gian hàng" className="flex items-center gap-1 sm:gap-2">
          {STOREFRONTS.map((s) => (
            <Link key={s.path} href={s.path} className="rounded-full px-3 py-1.5 text-sm font-medium text-ink hover:bg-copper-soft">
              {s.categoryKey === 'food' ? 'Food' : 'Gia dụng'}
            </Link>
          ))}
          <AskAssistantButton className="rounded-full border border-copper px-3 py-1.5 text-sm font-medium text-copper-dark hover:bg-copper-soft">
            Tư vấn
          </AskAssistantButton>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line bg-paper">
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 text-sm text-muted sm:px-6 md:grid-cols-3">
        <div>
          <p className="font-semibold text-charcoal">HWIN: Gia dụng &amp; Food</p>
          <p>Trang giới thiệu sản phẩm. Đặt hàng và thanh toán thực hiện trên trang chính thức của HWIN.</p>
        </div>
        <div>
          <p className="font-semibold text-charcoal">Mua hàng</p>
          <ul className="space-y-1">
            <li>
              <a className="underline hover:text-copper-dark" href="https://hwingroup.com/ho-tro/" target="_blank" rel="noopener noreferrer">
                Hỗ trợ khách hàng tại HWIN
              </a>
            </li>
            <li>
              <a className="underline hover:text-copper-dark" href="https://hwingroup.com/chinh-sach-giao-hang/" target="_blank" rel="noopener noreferrer">
                Chính sách giao hàng
              </a>
            </li>
            <li>
              <a className="underline hover:text-copper-dark" href="https://hwingroup.com/chinh-sach-bao-mat-thong-tin/" target="_blank" rel="noopener noreferrer">
                Chính sách bảo mật
              </a>
            </li>
          </ul>
        </div>
        <div>
          <p className="font-semibold text-charcoal">Trợ lý tư vấn</p>
          <p>Trợ lý AI trả lời dựa trên thông tin đã được duyệt, kèm nguồn. Thông tin có thể chưa đầy đủ; hãy kiểm tra trên trang HWIN trước khi mua.</p>
        </div>
      </div>
    </footer>
  );
}

export function Breadcrumbs({ items }: { items: { name: string; href?: string }[] }) {
  return (
    <nav aria-label="Đường dẫn" className="text-sm text-muted">
      <ol className="flex flex-wrap items-center gap-1">
        {items.map((item, i) => (
          <li key={item.name} className="flex min-w-0 items-center gap-1">
            {i > 0 && <span aria-hidden="true">›</span>}
            {item.href ? (
              <Link href={item.href as never} className="hover:text-copper-dark hover:underline">
                {item.name}
              </Link>
            ) : (
              <span aria-current="page" className="truncate text-ink">
                {item.name}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Trạng thái khi dữ liệu chưa sẵn sàng: nói thật, không dùng dữ liệu giả. */
export function UnavailableNotice({ title }: { title: string }) {
  return (
    <section className="mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="mt-3 text-muted">
        Danh mục đang được cập nhật. Bạn có thể xem sản phẩm trực tiếp tại{' '}
        <a className="text-copper-dark underline" href="https://hwingroup.com/" target="_blank" rel="noopener noreferrer">
          hwingroup.com
        </a>
        .
      </p>
    </section>
  );
}
