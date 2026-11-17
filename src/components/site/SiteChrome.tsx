import Image from 'next/image';
import Link from 'next/link';
import { STOREFRONTS } from '@/lib/product-display';
import { BRAND, SITE_TAGLINE } from '@/lib/site';
import { AskAssistantButton, LeadFormButton } from './ActionButtons';
import { ShortlistButton } from './Shortlist';

function Logo({ height }: { height: number }) {
  const { logo } = BRAND;
  return <Image src={logo.src} alt={logo.alt} width={Math.round((logo.width * height) / logo.height)} height={height} className="site-logo" preload />;
}

export function SiteHeader() {
  return (
    <header className="site-header">
      <Link href="/" className="site-brand" aria-label="HWIN – trang chủ">
        <Logo height={30} />
      </Link>
      <nav aria-label="Điều hướng chính" className="site-nav">
        <Link href="/" className="site-nav-home">
          Trang chủ
        </Link>
        {STOREFRONTS.map((s) => (
          <Link key={s.path} href={s.path}>
            {s.categoryKey === 'food' ? 'Food' : (
              <>
                Gia dụng<span className="site-nav-long"> &amp; Đời sống</span>
              </>
            )}
          </Link>
        ))}
        <AskAssistantButton className="site-nav-btn">Tư vấn</AskAssistantButton>
      </nav>
      <ShortlistButton />
    </header>
  );
}

/** Liên kết chính sách: chỉ các trang đã thu thập và trả HTTP 200 (data/sources.json). */
const POLICY_LINKS = [
  { href: 'https://hwingroup.com/ho-tro/', label: 'Hỗ trợ khách hàng' },
  { href: 'https://hwingroup.com/chinh-sach-giao-hang/', label: 'Chính sách giao hàng' },
  { href: 'https://hwingroup.com/chinh-sach-thanh-toan/', label: 'Chính sách thanh toán' },
  { href: 'https://hwingroup.com/chinh-sach-kiem-tra-hang-hoa/', label: 'Chính sách kiểm tra hàng hóa' },
  { href: 'https://hwingroup.com/chinh-sach-bao-mat-thong-tin/', label: 'Chính sách bảo mật' },
] as const;

const CONTACT = BRAND.contact;

export function SiteFooter() {
  return (
    <footer className="site-footer" data-float-avoid>
      <div className="site-footer-grid">
        <div className="site-footer-brand">
          <Link href="/" aria-label="HWIN – trang chủ">
            <Logo height={28} />
          </Link>
          <p>
            Trang giới thiệu sản phẩm {SITE_TAGLINE} của {BRAND.legalName}. Mua hàng và thanh toán thực hiện trên{' '}
            <a href={BRAND.officialUrl} target="_blank" rel="noopener noreferrer">
              website chính thức hwingroup.com
            </a>
            .
          </p>
        </div>
        <nav aria-label="Gian hàng">
          <p className="site-footer-title">Gian hàng</p>
          <ul>
            {STOREFRONTS.map((s) => (
              <li key={s.path}>
                <Link href={s.path}>{s.categoryKey === 'food' ? 'Food' : 'Gia dụng & Đời sống'}</Link>
              </li>
            ))}
            <li>
              <AskAssistantButton className="site-footer-link">Hỏi trợ lý tư vấn</AskAssistantButton>
            </li>
            <li>
              <LeadFormButton className="site-footer-link">Để lại yêu cầu tư vấn</LeadFormButton>
            </li>
          </ul>
        </nav>
        <nav aria-label="Chính sách">
          <p className="site-footer-title">Chính sách</p>
          <ul>
            {POLICY_LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href} target="_blank" rel="noopener noreferrer">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div>
          <p className="site-footer-title">Liên hệ</p>
          <ul>
            <li>
              Hotline: <a href={`tel:${CONTACT.hotline.tel}`}>{CONTACT.hotline.display}</a>
            </li>
            <li>
              <a href={CONTACT.zalo} target="_blank" rel="noopener noreferrer">
                Chat Zalo
              </a>
              {' · '}
              <a href={CONTACT.messenger} target="_blank" rel="noopener noreferrer">
                Messenger
              </a>
            </li>
            <li>
              Email: <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>
            </li>
            <li>{CONTACT.address}</li>
          </ul>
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
        Danh mục đang được cập nhật. Vui lòng quay lại sau ít phút.
      </p>
    </section>
  );
}
