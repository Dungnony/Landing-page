'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import type { AdminKnowledgeListItem, KnowledgeScope } from '@/lib/admin-contracts';
import type { KnowledgeVersionActionResponse } from '@/lib/contracts';
import { adminFetch, withQuery } from '@/lib/client/admin-api';
import { useAdminSession } from '@/components/admin/AdminSession';
import { KnowledgeContentFields, ScopePicker, contentPayload, emptyContent, scopeLabel } from '@/components/admin/knowledge-form';
import { Badge, Button, Card, Empty, ErrorNotice, Field, Loading, PageHeader, Table, inputClass, td, th, useAction, useAdminQuery } from '@/components/admin/ui';

const TYPES: Record<string, string> = { faq: 'FAQ', policy: 'Chính sách', usage: 'Cách dùng', storage: 'Bảo quản', shelf_life: 'Hạn dùng', warning: 'Lưu ý' };

export default function KnowledgePage() {
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { can } = useAdminSession();
  const filters = { type: search.get('type') ?? '', scope: search.get('scope') ?? '', view: search.get('view') ?? '' };
  const { data, error, loading, reload } = useAdminQuery<{ items: AdminKnowledgeListItem[] }>(withQuery('/api/admin/knowledge', filters));
  const [creating, setCreating] = useState(false);
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(search);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}?${next.toString()}` as never);
  };

  return (
    <>
      <PageHeader
        title="Kiến thức"
        description="FAQ, chính sách, cách dùng, bảo quản. Chatbot chỉ dùng phiên bản đang xuất bản; thu hồi gỡ khỏi truy xuất và cache ngay."
        actions={can('content.write') && !creating ? <Button variant="primary" onClick={() => setCreating(true)}>Thêm mục mới</Button> : null}
      />
      {creating && <CreateForm onCancel={() => setCreating(false)} />}
      <div className="mb-4 flex flex-wrap gap-3 text-sm">
        <select aria-label="Lọc theo loại" value={filters.type} onChange={(e) => setParam('type', e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Mọi loại</option>
          {Object.entries(TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select aria-label="Lọc theo phạm vi" value={filters.scope} onChange={(e) => setParam('scope', e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Mọi phạm vi</option>
          <option value="general">Chung</option>
          <option value="category">Danh mục</option>
          <option value="product">Sản phẩm</option>
        </select>
        <select aria-label="Lọc theo trạng thái" value={filters.view} onChange={(e) => setParam('view', e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Mọi trạng thái</option>
          <option value="pending">Có nháp / chờ xuất bản</option>
          <option value="issues">Còn cờ chặn</option>
          <option value="published">Đang xuất bản</option>
          <option value="unpublished">Không xuất bản</option>
        </select>
      </div>
      <ErrorNotice error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <Empty>Không có mục phù hợp.</Empty>
      ) : (
        data && (
          <Table>
            <thead>
              <tr>
                <th className={th}>Tiêu đề</th>
                <th className={th}>Loại</th>
                <th className={th}>Phạm vi</th>
                <th className={th}>Xuất bản</th>
                <th className={th}>Mới nhất</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((k) => (
                <tr key={k.entryKey}>
                  <td className={td}>
                    <Link href={`/admin/knowledge/${k.entryKey}` as never} className="font-semibold text-copper-dark">
                      {k.title}
                    </Link>
                    {k.issues.blocking > 0 && <Badge value="open" label={`${k.issues.blocking} cờ chặn`} />}
                  </td>
                  <td className={td}>{TYPES[k.type]}</td>
                  <td className={td}>
                    {scopeLabel(k.scope)}
                    {k.policyKind && <p className="text-xs text-muted">{k.policyKind}</p>}
                  </td>
                  <td className={td}>{k.publishedVersionNumber ? `#${k.publishedVersionNumber}` : '—'}</td>
                  <td className={td}>{k.latestVersion ? <span className="whitespace-nowrap">#{k.latestVersion.versionNumber} <Badge value={k.latestVersion.status} /></span> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )
      )}
    </>
  );
}

function CreateForm({ onCancel }: { onCancel: () => void }) {
  const id = useId();
  const router = useRouter();
  const [type, setType] = useState('faq');
  const [scope, setScope] = useState<KnowledgeScope>({ type: 'general' });
  const [policyKind, setPolicyKind] = useState('');
  const [content, setContent] = useState(emptyContent);
  const action = useAction();
  const submit = async () => {
    const r = await action.run(() =>
      adminFetch<KnowledgeVersionActionResponse>('/api/admin/knowledge', {
        method: 'POST',
        body: { type, scope, policyKind: scope.type === 'general' && policyKind.trim() ? policyKind.trim() : null, content: contentPayload(content) },
      }),
    );
    if (r?.ok) router.push(`/admin/knowledge/${r.data.entryKey}` as never);
  };
  return (
    <Card title="Mục kiến thức mới (bản nháp)" className="mb-6">
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Loại" htmlFor={`${id}-type`}>
            <select id={`${id}-type`} value={type} onChange={(e) => setType(e.target.value)} className={inputClass}>
              {Object.entries(TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          {scope.type === 'general' && (
            <Field label="Nhóm chính sách (không bắt buộc)" htmlFor={`${id}-kind`} hint="Ví dụ shipping, payment, warranty">
              <input id={`${id}-kind`} value={policyKind} onChange={(e) => setPolicyKind(e.target.value)} className={inputClass} />
            </Field>
          )}
        </div>
        <ScopePicker value={scope} onChange={setScope} />
        <KnowledgeContentFields value={content} onChange={setContent} />
        <ErrorNotice error={action.error} />
        <div className="flex gap-2">
          <Button variant="primary" pending={action.pending} onClick={() => void submit()}>
            Lưu bản nháp
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Hủy
          </Button>
        </div>
      </div>
    </Card>
  );
}
