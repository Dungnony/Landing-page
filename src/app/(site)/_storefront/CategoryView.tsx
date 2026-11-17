import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProductCard } from '@/components/product/ProductCard';
import { STOREFRONTS, storefrontOf } from '@/lib/product-display';
import { getCategoryPage } from '@/server/storefront/pages';
import { absoluteUrl } from '@/server/storefront/urls';
import { AskAssistantButton, ChatPageContext } from '@/components/site/ActionButtons';
import { Breadcrumbs, UnavailableNotice } from '@/components/site/SiteChrome';
import { JsonLd } from '@/components/site/JsonLd';
import { BRAND_NAME } from '@/lib/site';

type StorefrontKey = (typeof STOREFRONTS)[number]['categoryKey'];

export async function categoryMetadata(categoryKey: StorefrontKey): Promise<Metadata> {
  const storefront = storefrontOf(categoryKey)!;
  const page = await getCategoryPage(categoryKey);
  const name = page.status === 'ok' && page.data ? page.data.name : categoryKey === 'food' ? 'Food' : 'Gia dụng';
  const description = (page.status === 'ok' && page.data?.description) || `${name} tại ${BRAND_NAME}: ${storefront.tagline.toLowerCase()}.`;
  return { title: name, description, alternates: { canonical: storefront.path }, openGraph: { title: name, description, url: storefront.path } };
}

/** Trang danh mục: banner + lưới sản phẩm. Nội dung render ở server. */
export async function CategoryView({ categoryKey }: { categoryKey: StorefrontKey }) {
  const storefront = storefrontOf(categoryKey)!;
  const page = await getCategoryPage(categoryKey);
  if (page.status === 'unavailable') return <UnavailableNotice title={categoryKey === 'food' ? 'Food' : 'Gia dụng'} />;
  if (!page.data) notFound();
  const category = page.data;

  return (
    <>
      <ChatPageContext categoryKey={category.categoryKey} productKey={null} />
      {absoluteUrl('/') && (
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: absoluteUrl('/') },
              { '@type': 'ListItem', position: 2, name: category.name, item: absoluteUrl(storefront.path) },
            ],
          }}
        />
      )}
      <section className="border-b border-line bg-paper">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
          <Breadcrumbs items={[{ name: 'Trang chủ', href: '/' }, { name: category.name }]} />
          <h1 className="mt-3 text-4xl font-normal tracking-tight sm:text-5xl">{category.name}</h1>
          <p className="mt-2 max-w-2xl text-lg text-ink">{category.description ?? storefront.tagline}</p>
          <div className="mt-5 flex flex-wrap items-center gap-3 text-sm">
            <span className="text-muted">{category.products.length} sản phẩm</span>
            <AskAssistantButton className="rounded-none border border-copper-dark px-4 py-2 font-medium text-copper-dark hover:bg-paper">
              Chưa biết chọn gì? Hỏi trợ lý
            </AskAssistantButton>
          </div>
        </div>
      </section>

      <section aria-labelledby="grid-heading" className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <h2 id="grid-heading" className="sr-only">
          Danh sách sản phẩm {category.name}
        </h2>
        {category.products.length === 0 ? (
          <p className="text-muted">Danh mục này chưa có sản phẩm được xuất bản.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {category.products.map((p, i) => (
              <li key={p.productKey}>
                <ProductCard product={p} preload={i < 2} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
