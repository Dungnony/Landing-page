import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { OfferPanel } from '@/components/product/OfferPanel';
import { ProductGallery } from '@/components/product/ProductGallery';
import { AskAssistantButton, BuyLink, ChatPageContext, LeadFormButton, TrackProductView } from '@/components/site/ActionButtons';
import { JsonLd } from '@/components/site/JsonLd';
import { Breadcrumbs, UnavailableNotice } from '@/components/site/SiteChrome';
import { BUY_CTA_LABEL } from '@/lib/client/offer-view';
import { sortAttributes, storefrontOf } from '@/lib/product-display';
import { getProductPage } from '@/server/storefront/pages';
import { absoluteUrl } from '@/server/storefront/urls';

const KNOWLEDGE_TITLE: Record<string, string> = { USAGE: 'Cách dùng', STORAGE: 'Bảo quản', SHELF_LIFE: 'Hạn sử dụng', WARNING: 'Lưu ý' };

async function load(params: Promise<{ slug: string }>) {
  const { slug } = await params;
  const result = await getProductPage(decodeURIComponent(slug));
  if (result.status === 'ok' && result.data?.kind === 'redirect') permanentRedirect(`/san-pham/${result.data.slug}`);
  return result;
}

export async function generateMetadata({ params }: PageProps<'/san-pham/[slug]'>): Promise<Metadata> {
  const result = await load(params);
  if (result.status !== 'ok' || !result.data || result.data.kind !== 'page') return { title: 'Sản phẩm' };
  const { product } = result.data.data;
  const description = (product.shortDescription ?? product.description ?? product.name).replace(/\s+/g, ' ').slice(0, 160);
  const path = `/san-pham/${product.slug}`;
  return {
    title: product.name,
    description,
    alternates: { canonical: path },
    openGraph: { title: product.name, description, url: path, images: product.images.slice(0, 1).map((i) => ({ url: i.url, alt: i.alt ?? product.name })) },
  };
}

export default async function ProductPage({ params }: PageProps<'/san-pham/[slug]'>) {
  const result = await load(params);
  if (result.status === 'unavailable') return <UnavailableNotice title="Sản phẩm" />;
  if (!result.data || result.data.kind !== 'page') notFound();
  const { product, productType, categoryName, knowledge } = result.data.data;
  const storefront = storefrontOf(product.categoryKey);
  const attributes = sortAttributes(productType, product.attributes);
  const pageUrl = absoluteUrl(`/san-pham/${product.slug}`);

  return (
    <>
      <ChatPageContext categoryKey={product.categoryKey} productKey={product.productKey} />
      <TrackProductView productKey={product.productKey} categoryKey={product.categoryKey} />
      {pageUrl && (
        <JsonLd
          data={[
            {
              '@context': 'https://schema.org',
              '@type': 'Product',
              name: product.name,
              url: pageUrl,
              image: product.images.map((i) => i.url),
              ...(product.shortDescription || product.description ? { description: (product.shortDescription ?? product.description)!.slice(0, 500) } : {}),
              ...(product.brand ? { brand: { '@type': 'Brand', name: product.brand } } : {}),
              category: categoryName,
            },
            {
              '@context': 'https://schema.org',
              '@type': 'BreadcrumbList',
              itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: absoluteUrl('/') },
                ...(storefront ? [{ '@type': 'ListItem', position: 2, name: categoryName, item: absoluteUrl(storefront.path) }] : []),
                { '@type': 'ListItem', position: storefront ? 3 : 2, name: product.name, item: pageUrl },
              ],
            },
          ]}
        />
      )}

      <div className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6 md:pb-12">
        <Breadcrumbs items={[{ name: 'Trang chủ', href: '/' }, ...(storefront ? [{ name: categoryName, href: storefront.path }] : []), { name: product.name }]} />

        <div className="mt-5 grid gap-8 md:grid-cols-2 lg:gap-12">
          <div className="min-w-0 md:sticky md:top-6 md:self-start">
            <ProductGallery images={product.images} productName={product.name} />
          </div>

          <div className="min-w-0 space-y-6">
            <div>
              {product.brand && <p className="text-[10px] uppercase tracking-[0.16em] text-muted">{product.brand}</p>}
              <h1 className="mt-2 text-3xl font-normal leading-tight tracking-tight sm:text-4xl">{product.name}</h1>
              {product.shortDescription && <p className="mt-3 line-clamp-4 text-lg text-ink">{product.shortDescription}</p>}
            </div>

            <OfferPanel productKey={product.productKey} externalProductUrl={product.externalProductUrl} />

            <div className="flex flex-wrap gap-3">
              <AskAssistantButton className="rounded-none border border-charcoal px-4 py-2 text-sm font-semibold hover:bg-copper-soft">Hỏi trợ lý về sản phẩm này</AskAssistantButton>
              <LeadFormButton productKey={product.productKey} productName={product.name} className="rounded-none border border-copper-dark px-4 py-2 text-sm font-semibold text-copper-dark hover:bg-copper-soft">
                Yêu cầu tư vấn
              </LeadFormButton>
            </div>

            {attributes.length > 0 && (
              <section aria-labelledby="attrs-heading">
                <h2 id="attrs-heading" className="text-xl font-normal tracking-tight">
                  Thông tin sản phẩm
                </h2>
                <dl className="mt-3 divide-y divide-line border-y border-charcoal/80 bg-paper">
                  {attributes.map((a) => (
                    <div key={a.key} className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
                      <dt className="text-sm font-medium text-muted">{a.label}</dt>
                      <dd className="whitespace-pre-line break-words text-ink">{a.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            {product.description && (
              <section aria-labelledby="desc-heading">
                <h2 id="desc-heading" className="text-xl font-normal tracking-tight">
                  Mô tả
                </h2>
                <p className="mt-2 max-w-prose whitespace-pre-line break-words text-ink">{product.description}</p>
              </section>
            )}

            {knowledge.map((k, i) => (
              <section key={`${k.type}-${i}`} aria-labelledby={`k-${i}`}>
                <h2 id={`k-${i}`} className="text-xl font-normal tracking-tight">
                  {k.title || KNOWLEDGE_TITLE[k.type] || 'Thông tin thêm'}
                </h2>
                <p className="mt-2 max-w-prose whitespace-pre-line break-words text-ink">{k.content}</p>
              </section>
            ))}

            <p className="text-sm text-muted">
              Nguồn thông tin:{' '}
              <a href={product.externalProductUrl} target="_blank" rel="noopener noreferrer" className="underline hover:text-copper-dark">
                trang sản phẩm trên HWIN
              </a>
              . Thông tin có thể đã thay đổi; hãy kiểm tra tại HWIN trước khi mua.
            </p>
          </div>
        </div>
      </div>

      {/* CTA dính đáy trên mobile. Khung chat được nâng lên phía trên thanh này. */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur md:hidden">
        <BuyLink
          href={product.externalProductUrl}
          productKey={product.productKey}
          className="flex w-full items-center justify-center rounded-none bg-copper-dark px-5 py-3 font-semibold text-paper no-underline"
        >
          {BUY_CTA_LABEL}
          <span className="sr-only"> (mở trang HWIN trong thẻ mới)</span>
        </BuyLink>
      </div>
    </>
  );
}
