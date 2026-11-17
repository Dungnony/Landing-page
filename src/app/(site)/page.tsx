import Link from 'next/link';
import type { Metadata } from 'next';
import { Runway } from '@/components/runway/Runway';
import { UnavailableNotice } from '@/components/site/SiteChrome';
import { BRAND_NAME } from '@/lib/site';
import { getRunwayData } from '@/server/storefront/pages';

export const metadata: Metadata = { alternates: { canonical: '/' } };

/**
 * Tóm tắt NGUYÊN Ý từ các trang chính sách chính thức của HWIN (data/snapshots/policy__*.main.txt, thu thập 2026-11-17).
 * Không thêm cam kết. Thời gian giao là dự kiến theo chính sách.
 */
const WHY = [
  {
    title: 'Giao hàng toàn quốc',
    text: 'Qua GHTK, J&T Express, Vietnam Post. Dự kiến 1–2 ngày làm việc nội thành Hà Nội, 3–7 ngày các tỉnh khác.',
    href: 'https://hwingroup.com/chinh-sach-giao-hang/',
    link: 'Chính sách giao hàng',
  },
  {
    title: 'Kiểm tra trước khi nhận',
    text: 'Được kiểm tra số lượng, mẫu mã và bao bì bên ngoài trước khi thanh toán (không mở niêm phong).',
    href: 'https://hwingroup.com/chinh-sach-kiem-tra-hang-hoa/',
    link: 'Chính sách kiểm tra hàng hóa',
  },
  {
    title: 'Thanh toán linh hoạt',
    text: 'Thanh toán khi nhận hàng (COD) hoặc chuyển khoản ngân hàng.',
    href: 'https://hwingroup.com/chinh-sach-thanh-toan/',
    link: 'Chính sách thanh toán',
  },
  {
    title: 'Hoàn tiền khi có lỗi',
    text: 'Khi sản phẩm lỗi do nhà sản xuất, giao sai hoặc hư hỏng khi vận chuyển; 1–3 ngày làm việc sau khi xác nhận.',
    href: 'https://hwingroup.com/chinh-sach-thanh-toan/',
    link: 'Điều kiện hoàn tiền',
  },
] as const;

export default async function HomePage() {
  const runway = await getRunwayData();
  if (runway.status === 'unavailable') return <UnavailableNotice title={BRAND_NAME} />;
  const { categories } = runway.data;

  return (
    <>
      <Runway data={runway.data} />

      <section aria-labelledby="storefronts-heading" className="border-t border-line">
        <div className="mx-auto max-w-6xl px-4 pt-14 sm:px-6">
          <h2 id="storefronts-heading" className="text-3xl font-normal tracking-tight">
            Các gian hàng
          </h2>
          <ul className="mt-6 grid border-t border-line md:grid-cols-2">
            {categories.map((c, i) => (
              <li key={c.categoryKey} className={`border-b border-line ${i % 2 === 0 ? 'md:border-r' : ''}`}>
                <Link href={c.path as never} className="group flex items-end justify-between gap-6 px-1 py-8 no-underline md:px-8">
                  <span>
                    <span className="block text-[10px] uppercase tracking-[0.16em] text-muted">
                      {String(i + 1).padStart(2, '0')} · {c.productCount} sản phẩm
                    </span>
                    <span className="mt-2 block text-2xl text-charcoal">{c.name}</span>
                  </span>
                  <span aria-hidden="true" className="text-sm transition-transform duration-500 group-hover:translate-x-1">
                    Xem gian hàng →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="why-heading" className="mx-auto mt-14 max-w-6xl px-4 sm:px-6">
        <p className="text-[10px] uppercase tracking-[0.16em] text-muted">Mua hàng tại HWIN</p>
        <h2 id="why-heading" className="mt-2 text-3xl font-normal tracking-tight">
          Đặt hàng, kiểm hàng, thanh toán
        </h2>
        <ol className="why-grid">
          {WHY.map((w, i) => (
            <li key={w.title}>
              <span className="why-num">{String(i + 1).padStart(2, '0')}</span>
              <h3>{w.title}</h3>
              <p>{w.text}</p>
              <a href={w.href} target="_blank" rel="noopener noreferrer">
                {w.link} <span className="sr-only">(mở trang HWIN trong thẻ mới)</span>
              </a>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
