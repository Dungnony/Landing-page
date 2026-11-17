import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import { AskAssistantButton, ChatPageContext, LeadFormButton } from '@/components/site/ActionButtons';
import { UnavailableNotice } from '@/components/site/SiteChrome';
import { getHomeData } from '@/server/storefront/pages';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default async function HomePage() {
  const home = await getHomeData();
  if (home.status === 'unavailable') return <UnavailableNotice title="HWIN: Gia dụng và Food" />;
  const { storefronts } = home.data;

  return (
    <>
      <ChatPageContext categoryKey={null} productKey={null} />
      <section className="mx-auto max-w-6xl px-4 pb-10 pt-10 sm:px-6 sm:pt-16">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-copper-dark">HWIN</p>
        <h1 className="mt-2 max-w-3xl text-3xl font-bold leading-tight sm:text-5xl">Đồ gia dụng và thực phẩm cho căn bếp mỗi ngày</h1>
        <p className="mt-4 max-w-2xl text-lg text-ink">
          Xem thông tin sản phẩm đã được tổng hợp từ HWIN. Giá hiện hành và đặt hàng ở trang chính thức của HWIN.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <AskAssistantButton className="rounded-full bg-charcoal px-5 py-2.5 font-semibold text-paper hover:bg-copper-dark">Hỏi trợ lý tư vấn</AskAssistantButton>
          <LeadFormButton className="rounded-full border border-charcoal px-5 py-2.5 font-semibold hover:bg-copper-soft">Để lại yêu cầu tư vấn</LeadFormButton>
        </div>
      </section>

      <section aria-labelledby="storefronts-heading" className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 id="storefronts-heading" className="sr-only">
          Hai gian hàng
        </h2>
        {storefronts.length === 0 ? (
          <p className="text-muted">Chưa có danh mục được xuất bản.</p>
        ) : (
          <ul className="grid gap-5 md:grid-cols-2">
            {storefronts.map((s, i) => (
              <li key={s.categoryKey}>
                <Link href={s.path as never} className="group block overflow-hidden rounded-3xl border border-line bg-paper no-underline hover:shadow-lg">
                  <div className="relative aspect-[16/10] bg-copper-soft">
                    {s.cover && <Image src={s.cover.url} alt="" fill sizes="(min-width: 768px) 50vw, 100vw" className="object-contain p-6 transition-transform duration-300 motion-safe:group-hover:scale-[1.03]" preload={i === 0} />}
                  </div>
                  <div className="flex items-end justify-between gap-4 p-5">
                    <div>
                      <h3 className="text-2xl font-bold text-charcoal">{s.name}</h3>
                      <p className="mt-1 text-ink">{s.tagline}</p>
                      <p className="mt-1 text-sm text-muted">{s.productCount} sản phẩm</p>
                    </div>
                    <span aria-hidden="true" className="shrink-0 rounded-full bg-charcoal px-4 py-2 text-sm font-semibold text-paper group-hover:bg-copper-dark">
                      Xem →
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="how-heading" className="mx-auto mt-14 max-w-6xl px-4 sm:px-6">
        <h2 id="how-heading" className="text-xl font-semibold">
          Thông tin ở đây đến từ đâu?
        </h2>
        <ul className="mt-4 grid gap-4 text-ink sm:grid-cols-3">
          <li className="rounded-2xl border border-line bg-paper p-4">Mô tả, thành phần, cách dùng lấy từ trang sản phẩm của HWIN và được duyệt trước khi hiển thị.</li>
          <li className="rounded-2xl border border-line bg-paper p-4">Giá và tình trạng hàng lấy trực tiếp từ hệ thống bán hàng; khi chưa lấy được, trang dẫn bạn sang HWIN.</li>
          <li className="rounded-2xl border border-line bg-paper p-4">Trợ lý tư vấn chỉ trả lời theo thông tin đã duyệt và ghi nguồn cho từng câu trả lời.</li>
        </ul>
      </section>
    </>
  );
}
