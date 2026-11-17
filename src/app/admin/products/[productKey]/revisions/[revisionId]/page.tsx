'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useId, useState } from 'react';
import type { AdminRevisionDetail, RevisionContentView } from '@/lib/admin-contracts';
import { adminFetch } from '@/lib/client/admin-api';
import { useAdminSession } from '@/components/admin/AdminSession';
import { VersionActions } from '@/components/admin/content';
import { Badge, Button, Card, ErrorNotice, Field, Loading, PageHeader, fmt, inputClass, useAction, useAdminQuery } from '@/components/admin/ui';

type Attr = RevisionContentView['attributes'][number];
type Img = RevisionContentView['images'][number];

const blank = (s: string) => (s.trim() ? s.trim() : null);

/** Nội dung gửi lên server: server kiểm tra lại theo loại sản phẩm (thuộc tính hợp lệ, nguồn https, ảnh trong allowlist). */
function toPayload(c: RevisionContentView) {
  return {
    name: c.name.trim(),
    brand: blank(c.brand ?? ''),
    shortDescription: blank(c.shortDescription ?? ''),
    description: blank(c.description ?? ''),
    attributes: c.attributes.map((a) => ({
      key: a.key,
      label: a.label.trim(),
      value: a.value.trim(),
      sourceUrl: a.sourceUrl.trim(),
      ...(a.sourceSnapshotId ? { sourceSnapshotId: a.sourceSnapshotId } : {}),
      ...(a.quote?.trim() ? { quote: a.quote.trim() } : {}),
    })),
    images: c.images.map((i) => ({ url: i.url.trim(), alt: blank(i.alt ?? ''), width: i.width, height: i.height, sourceUrl: i.sourceUrl.trim() })),
    sourceSnapshotId: c.sourceSnapshotId,
    changeNote: blank(c.changeNote ?? ''),
  };
}

export default function RevisionPage() {
  const { productKey, revisionId } = useParams<{ productKey: string; revisionId: string }>();
  const { can } = useAdminSession();
  const { data, error, loading, reload } = useAdminQuery<AdminRevisionDetail>(`/api/admin/product-revisions/${revisionId}`);
  const product = useAdminQuery<{ issues: { status: string; blocking: boolean }[] }>(`/api/admin/products/${productKey}`);
  const blocking = product.data?.issues.filter((i) => i.status === 'open' && i.blocking).length ?? 0;

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorNotice error={error} onRetry={reload} />;
  const editable = data.status === 'draft' && can('content.write');

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/admin/products/${productKey}` as never} className="text-copper-dark">
          ← {data.name}
        </Link>
      </p>
      <PageHeader
        title={`Phiên bản #${data.revisionNumber}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge value={data.status} /> Tạo bởi {data.createdBy?.label ?? 'pipeline nhập'} lúc {fmt(data.createdAt)}
          </span>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-6">
          {editable ? <DraftEditor key={data.revisionId} detail={data} onSaved={reload} /> : <ContentView content={data.content} />}
        </div>
        <div className="min-w-0 space-y-6">
          <Card title="Thao tác">
            <VersionActions
              basePath={`/api/admin/product-revisions/${revisionId}`}
              status={data.status}
              blockingIssues={blocking}
              onDone={() => {
                reload();
                product.reload();
              }}
            />
            {!editable && data.status !== 'draft' && <p className="mt-2 text-xs text-muted">Nội dung đã khóa. Muốn sửa: tạo bản nháp mới ở trang sản phẩm.</p>}
          </Card>
          <Card title="Nguồn">
            {data.sources.length === 0 ? (
              <p className="text-sm text-muted">Không có snapshot nguồn. Mỗi thuộc tính vẫn có link nguồn riêng.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {data.sources.map((s) => (
                  <li key={s.snapshotId} className="break-words">
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-copper-dark underline">
                      {s.sourceKey}
                    </a>
                    <p className="text-xs text-muted">
                      Chụp lúc {fmt(s.fetchedAt)} · HTTP {s.httpStatus ?? '?'} · sha256 {s.contentSha256.slice(0, 12)}…
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Trường còn thiếu">
            {data.missingFields.length === 0 ? (
              <p className="text-sm text-muted">Đủ các trường thường cần cho loại sản phẩm này.</p>
            ) : (
              <>
                <ul className="flex flex-wrap gap-2">
                  {data.missingFields.map((f) => (
                    <li key={f.key}>
                      <Badge value="draft" label={f.label} />
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted">Không chặn xuất bản. Chỉ thêm khi có nguồn; không suy đoán.</p>
              </>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function ContentView({ content }: { content: RevisionContentView }) {
  return (
    <Card title="Nội dung">
      <dl className="space-y-3 text-sm">
        <Row label="Tên">{content.name}</Row>
        <Row label="Thương hiệu">{content.brand ?? '—'}</Row>
        <Row label="Mô tả ngắn">{content.shortDescription ?? '—'}</Row>
        <Row label="Mô tả">{content.description ?? '—'}</Row>
        <Row label="Ghi chú thay đổi">{content.changeNote ?? '—'}</Row>
      </dl>
      <h3 className="mt-5 font-semibold">Thuộc tính ({content.attributes.length})</h3>
      <ul className="mt-2 space-y-2">
        {content.attributes.map((a) => (
          <li key={a.key} className="rounded-xl border border-line p-3 text-sm">
            <p className="font-semibold">
              {a.label} <code className="text-xs font-normal text-muted">{a.key}</code>
            </p>
            <p className="whitespace-pre-line">{a.value}</p>
            <p className="mt-1 break-words text-xs text-muted">
              Nguồn:{' '}
              <a href={a.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">
                {a.sourceUrl}
              </a>
              {a.quote && <> · Trích: &ldquo;{a.quote}&rdquo;</>}
            </p>
          </li>
        ))}
      </ul>
      <h3 className="mt-5 font-semibold">Ảnh ({content.images.length})</h3>
      <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {content.images.map((i) => (
          <li key={i.url} className="text-xs">
            {/* eslint-disable-next-line @next/next/no-img-element -- ảnh xem trước trong trang quản trị, nguồn đã nằm trong allowlist */}
            <img src={i.url} alt={i.alt ?? ''} className="aspect-square w-full rounded-lg border border-line object-contain" loading="lazy" />
            <p className="mt-1 break-words text-muted">{i.alt ?? 'Không có mô tả ảnh'}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[9rem_1fr]">
      <dt className="font-medium text-muted">{label}</dt>
      <dd className="whitespace-pre-line break-words">{children}</dd>
    </div>
  );
}

function DraftEditor({ detail, onSaved }: { detail: AdminRevisionDetail; onSaved: () => void }) {
  const id = useId();
  const [c, setC] = useState<RevisionContentView>(detail.content);
  const [saved, setSaved] = useState<string | null>(null);
  const action = useAction();

  const setAttr = (i: number, patch: Partial<Attr>) => setC((v) => ({ ...v, attributes: v.attributes.map((a, j) => (j === i ? { ...a, ...patch } : a)) }));
  const setImg = (i: number, patch: Partial<Img>) => setC((v) => ({ ...v, images: v.images.map((a, j) => (j === i ? { ...a, ...patch } : a)) }));
  const used = new Set(c.attributes.map((a) => a.key));
  const nextKey = detail.allowedAttributeKeys.find((k) => !used.has(k));

  const save = async () => {
    setSaved(null);
    const r = await action.run(() => adminFetch(`/api/admin/product-revisions/${detail.revisionId}`, { method: 'PATCH', body: { content: toPayload(c) } }));
    if (r?.ok) {
      setSaved('Đã lưu bản nháp.');
      onSaved();
    }
  };

  return (
    <Card title="Sửa bản nháp">
      <div className="space-y-4">
        <Field label="Tên sản phẩm" htmlFor={`${id}-name`}>
          <input id={`${id}-name`} value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Thương hiệu" htmlFor={`${id}-brand`} hint="Để trống nếu nguồn không ghi rõ.">
          <input id={`${id}-brand`} value={c.brand ?? ''} onChange={(e) => setC({ ...c, brand: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Mô tả ngắn" htmlFor={`${id}-short`}>
          <textarea id={`${id}-short`} rows={3} value={c.shortDescription ?? ''} onChange={(e) => setC({ ...c, shortDescription: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Mô tả" htmlFor={`${id}-desc`}>
          <textarea id={`${id}-desc`} rows={6} value={c.description ?? ''} onChange={(e) => setC({ ...c, description: e.target.value })} className={inputClass} />
        </Field>

        <fieldset className="space-y-3">
          <legend className="font-semibold">Thuộc tính (mỗi thuộc tính cần nguồn)</legend>
          {c.attributes.map((a, i) => (
            <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-2">
              <Field label="Khóa" htmlFor={`${id}-k${i}`}>
                <select id={`${id}-k${i}`} value={a.key} onChange={(e) => setAttr(i, { key: e.target.value })} className={inputClass}>
                  {detail.allowedAttributeKeys.map((k) => (
                    <option key={k} value={k} disabled={k !== a.key && used.has(k)}>
                      {k}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Nhãn hiển thị" htmlFor={`${id}-l${i}`}>
                <input id={`${id}-l${i}`} value={a.label} onChange={(e) => setAttr(i, { label: e.target.value })} className={inputClass} />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Giá trị" htmlFor={`${id}-v${i}`}>
                  <textarea id={`${id}-v${i}`} rows={2} value={a.value} onChange={(e) => setAttr(i, { value: e.target.value })} className={inputClass} />
                </Field>
              </div>
              <Field label="Link nguồn (https)" htmlFor={`${id}-s${i}`}>
                <input id={`${id}-s${i}`} value={a.sourceUrl} onChange={(e) => setAttr(i, { sourceUrl: e.target.value })} className={inputClass} />
              </Field>
              <Field label="Trích dẫn nguồn" htmlFor={`${id}-q${i}`}>
                <input id={`${id}-q${i}`} value={a.quote ?? ''} onChange={(e) => setAttr(i, { quote: e.target.value })} className={inputClass} />
              </Field>
              <div className="sm:col-span-2">
                <Button variant="danger" onClick={() => setC((v) => ({ ...v, attributes: v.attributes.filter((_, j) => j !== i) }))}>
                  Bỏ thuộc tính
                </Button>
              </div>
            </div>
          ))}
          {nextKey && (
            <Button onClick={() => setC((v) => ({ ...v, attributes: [...v.attributes, { key: nextKey, label: '', value: '', sourceUrl: '' }] }))}>Thêm thuộc tính</Button>
          )}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="font-semibold">Ảnh (chỉ ảnh từ hwingroup.com/wp-content/uploads)</legend>
          {c.images.map((img, i) => (
            <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-2">
              <Field label="URL ảnh" htmlFor={`${id}-iu${i}`}>
                <input id={`${id}-iu${i}`} value={img.url} onChange={(e) => setImg(i, { url: e.target.value })} className={inputClass} />
              </Field>
              <Field label="Mô tả ảnh (alt)" htmlFor={`${id}-ia${i}`}>
                <input id={`${id}-ia${i}`} value={img.alt ?? ''} onChange={(e) => setImg(i, { alt: e.target.value })} className={inputClass} />
              </Field>
              <Field label="Trang nguồn của ảnh" htmlFor={`${id}-is${i}`}>
                <input id={`${id}-is${i}`} value={img.sourceUrl} onChange={(e) => setImg(i, { sourceUrl: e.target.value })} className={inputClass} />
              </Field>
              <div className="flex items-end">
                <Button variant="danger" onClick={() => setC((v) => ({ ...v, images: v.images.filter((_, j) => j !== i) }))}>
                  Bỏ ảnh
                </Button>
              </div>
            </div>
          ))}
          <Button onClick={() => setC((v) => ({ ...v, images: [...v.images, { url: '', alt: null, width: null, height: null, sourceUrl: '' }] }))}>Thêm ảnh</Button>
        </fieldset>

        <Field label="Ghi chú thay đổi" htmlFor={`${id}-note`}>
          <input id={`${id}-note`} value={c.changeNote ?? ''} onChange={(e) => setC({ ...c, changeNote: e.target.value })} className={inputClass} />
        </Field>
        <ErrorNotice error={action.error} />
        {saved && (
          <p role="status" className="text-sm text-emerald-800">
            {saved}
          </p>
        )}
        <Button variant="primary" pending={action.pending} onClick={() => void save()}>
          Lưu bản nháp
        </Button>
      </div>
    </Card>
  );
}
