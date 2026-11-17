import type { MetadataRoute } from 'next';
import { STOREFRONTS } from '@/lib/product-display';
import { getEnv } from '@/server/config/env';
import { listPublicProductSlugs } from '@/server/storefront/pages';
import { absoluteUrl } from '@/server/storefront/urls';

// Đọc APP_ENV lúc chạy, không cố định lúc build.
export const dynamic = 'force-dynamic';

/** Chỉ production và khi có APP_URL; chỉ các URL chuẩn (canonical). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (getEnv().appEnv !== 'production' || !absoluteUrl('/')) return [];
  const products = await listPublicProductSlugs();
  return [
    { url: absoluteUrl('/')! },
    ...STOREFRONTS.map((s) => ({ url: absoluteUrl(s.path)! })),
    ...(products.status === 'ok' ? products.data.map((p) => ({ url: absoluteUrl(`/san-pham/${p.slug}`)!, lastModified: p.updatedAt })) : []),
  ];
}
