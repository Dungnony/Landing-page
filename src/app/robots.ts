import type { MetadataRoute } from 'next';
import { getEnv } from '@/server/config/env';
import { absoluteUrl } from '@/server/storefront/urls';

// Đọc APP_ENV lúc chạy, không cố định lúc build.
export const dynamic = 'force-dynamic';

/** Ngoài production: chặn toàn bộ. Production: cho phép trang công khai, chặn API và admin. */
export default function robots(): MetadataRoute.Robots {
  if (getEnv().appEnv !== 'production') return { rules: { userAgent: '*', disallow: '/' } };
  const sitemap = absoluteUrl('/sitemap.xml');
  return { rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/admin'] }, ...(sitemap ? { sitemap } : {}) };
}
