'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { AdminProductListItem } from '@/lib/admin-contracts';
import { withQuery } from '@/lib/client/admin-api';
import { Badge, Empty, ErrorNotice, Loading, PageHeader, Table, inputClass, td, th, useAdminQuery } from '@/components/admin/ui';

const VIEWS = [
  { value: '', label: 'Tất cả' },
  { value: 'pending', label: 'Có nháp / chờ xuất bản' },
  { value: 'issues', label: 'Còn cờ chặn' },
  { value: 'published', label: 'Đang hiển thị' },
  { value: 'unpublished', label: 'Không hiển thị' },
];

export default function ProductsPage() {
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const view = search.get('view') ?? '';
  const category = search.get('category') ?? '';
  const { data, error, loading, reload } = useAdminQuery<{ items: AdminProductListItem[] }>(withQuery('/api/admin/products', { view, category }));
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(search);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}?${next.toString()}` as never);
  };

  return (
    <>
      <PageHeader title="Sản phẩm" description="Nội dung, nguồn, cờ dữ liệu và phiên bản. Website chỉ hiển thị phiên bản đang xuất bản." />
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="text-sm">
          <span className="mr-2">Lọc</span>
          <select value={view} onChange={(e) => setParam('view', e.target.value)} className={`${inputClass} w-auto`}>
            {VIEWS.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mr-2">Danh mục</span>
          <select value={category} onChange={(e) => setParam('category', e.target.value)} className={`${inputClass} w-auto`}>
            <option value="">Tất cả</option>
            <option value="gia-dung">Gia dụng</option>
            <option value="food">Food</option>
          </select>
        </label>
      </div>
      <ErrorNotice error={error} onRetry={reload} />
      {loading ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <Empty>Không có sản phẩm phù hợp.</Empty>
      ) : (
        data && (
          <Table>
            <thead>
              <tr>
                <th className={th}>Sản phẩm</th>
                <th className={th}>Danh mục</th>
                <th className={th}>Đang xuất bản</th>
                <th className={th}>Phiên bản mới nhất</th>
                <th className={th}>Cờ</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.productKey}>
                  <td className={td}>
                    <Link href={`/admin/products/${p.productKey}` as never} className="font-semibold text-copper-dark">
                      {p.name}
                    </Link>
                    <p className="text-xs text-muted">{p.productKey}</p>
                  </td>
                  <td className={td}>{p.categoryName}</td>
                  <td className={td}>{p.publishedRevisionNumber ? `#${p.publishedRevisionNumber}` : <span className="text-muted">Không</span>}</td>
                  <td className={td}>{p.latestRevision ? <span className="whitespace-nowrap">#{p.latestRevision.revisionNumber} <Badge value={p.latestRevision.status} /></span> : '—'}</td>
                  <td className={td}>
                    {p.issues.blocking > 0 ? <Badge value="open" label={`${p.issues.blocking} chặn`} /> : null} {p.issues.open - p.issues.blocking > 0 ? <Badge value="draft" label={`${p.issues.open - p.issues.blocking} thiếu`} /> : null}
                    {p.issues.open === 0 && <span className="text-muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      )}
    </>
  );
}
