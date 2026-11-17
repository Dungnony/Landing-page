'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { AdminProductDetail } from '@/lib/admin-contracts';
import type { RevisionActionResponse } from '@/lib/contracts';
import { adminFetch } from '@/lib/client/admin-api';
import { useAdminSession } from '@/components/admin/AdminSession';
import { CompareView, IssuePanel, VersionActions } from '@/components/admin/content';
import { Badge, Button, Card, ErrorNotice, Loading, PageHeader, Table, fmt, td, th, useAction, useAdminQuery } from '@/components/admin/ui';

export default function ProductAdminPage() {
  const { productKey } = useParams<{ productKey: string }>();
  const router = useRouter();
  const { can } = useAdminSession();
  const { data, error, loading, reload } = useAdminQuery<AdminProductDetail>(`/api/admin/products/${productKey}`);
  const create = useAction();

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorNotice error={error} onRetry={reload} />;

  const published = data.revisions.find((r) => r.status === 'published');
  const draft = data.revisions.find((r) => r.status === 'draft');
  const blocking = data.issues.filter((i) => i.status === 'open' && i.blocking).length;

  const newDraft = async () => {
    const from = published ?? data.revisions[0];
    const r = await create.run(() => adminFetch<RevisionActionResponse>(`/api/admin/products/${productKey}/revisions`, { method: 'POST', body: { fromRevisionId: from!.revisionId } }));
    if (r?.ok) router.push(`/admin/products/${productKey}/revisions/${r.data.revisionId}` as never);
  };

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/admin/products" className="text-copper-dark">
          ← Sản phẩm
        </Link>
      </p>
      <PageHeader
        title={data.revisions[0]?.name ?? data.productKey}
        description={
          <>
            {data.categoryName} · <code>{data.productKey}</code> ·{' '}
            <a href={data.externalProductUrl} target="_blank" rel="noopener noreferrer" className="underline">
              Trang gốc trên HWIN
            </a>
            {published && (
              <>
                {' · '}
                <a href={`/san-pham/${data.slug}`} target="_blank" rel="noopener noreferrer" className="underline">
                  Xem trên website
                </a>
              </>
            )}
          </>
        }
        actions={
          can('content.write') && !draft && data.revisions.length > 0 ? (
            <Button variant="primary" pending={create.pending} onClick={() => void newDraft()}>
              Tạo bản nháp mới
            </Button>
          ) : draft ? (
            <Link href={`/admin/products/${productKey}/revisions/${draft.revisionId}` as never} className="rounded-full bg-charcoal px-4 py-2 text-sm font-semibold text-paper no-underline">
              Mở bản nháp #{draft.revisionNumber}
            </Link>
          ) : null
        }
      />
      <ErrorNotice error={create.error} />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-6">
          <Card title="Phiên bản">
            <Table>
              <thead>
                <tr>
                  <th className={th}>#</th>
                  <th className={th}>Trạng thái</th>
                  <th className={th}>Tạo</th>
                  <th className={th}>Duyệt / xuất bản</th>
                  <th className={th}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.revisions.map((r) => (
                  <tr key={r.revisionId}>
                    <td className={td}>
                      <Link href={`/admin/products/${productKey}/revisions/${r.revisionId}` as never} className="font-semibold text-copper-dark">
                        #{r.revisionNumber}
                      </Link>
                    </td>
                    <td className={td}>
                      <Badge value={r.status} />
                      {r.changeNote && <p className="mt-1 text-xs text-muted">{r.changeNote}</p>}
                    </td>
                    <td className={td}>
                      {r.createdBy?.label ?? 'Pipeline nhập'}
                      <p className="text-xs text-muted">{fmt(r.createdAt)}</p>
                    </td>
                    <td className={td}>
                      {r.approvedBy ? <p className="text-xs">Duyệt: {r.approvedBy.label} ({fmt(r.approvedAt)})</p> : null}
                      {r.publishedBy ? <p className="text-xs">Xuất bản: {r.publishedBy.label} ({fmt(r.publishedAt)})</p> : null}
                      {r.archivedAt ? <p className="text-xs">Thu hồi: {fmt(r.archivedAt)}</p> : null}
                    </td>
                    <td className={td}>
                      <VersionActions basePath={`/api/admin/product-revisions/${r.revisionId}`} status={r.status} blockingIssues={blocking} onDone={reload} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          <CompareView
            path="/api/admin/product-revisions/compare"
            versions={data.revisions.map((r) => ({ id: r.revisionId, label: `#${r.revisionNumber} (${r.status})` }))}
          />
        </div>
        <div className="min-w-0 space-y-6">
          <IssuePanel issues={data.issues} target={{ type: 'product', productKey: data.productKey }} onChanged={reload} />
          <Card title="Kiến thức của sản phẩm">
            {data.knowledge.length === 0 ? (
              <p className="text-sm text-muted">Chưa có.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {data.knowledge.map((k) => (
                  <li key={k.entryKey}>
                    <Link href={`/admin/knowledge/${k.entryKey}` as never} className="text-copper-dark">
                      {k.title}
                    </Link>{' '}
                    <span className="text-xs text-muted">({k.type}{k.published ? ', đang xuất bản' : ''})</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
