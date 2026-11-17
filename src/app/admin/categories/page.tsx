'use client';

import { useId, useState } from 'react';
import type { AdminCategory } from '@/lib/admin-contracts';
import { adminFetch } from '@/lib/client/admin-api';
import { useAdminSession } from '@/components/admin/AdminSession';
import { Badge, Button, Card, ErrorNotice, Field, Loading, PageHeader, fmt, inputClass, useAction, useAdminQuery } from '@/components/admin/ui';

export default function CategoriesPage() {
  const { data, error, loading, reload } = useAdminQuery<{ items: AdminCategory[] }>('/api/admin/categories');
  return (
    <>
      <PageHeader
        title="Danh mục"
        description="Danh mục không có phiên bản: sửa danh mục đang hiển thị đổi website ngay, nên chỉ Admin được làm. Thu hồi danh mục gỡ mọi sản phẩm trong đó khỏi website và chatbot."
      />
      <ErrorNotice error={error} onRetry={reload} />
      {loading && !data ? <Loading /> : <div className="space-y-4">{data?.items.map((c) => <CategoryCard key={c.categoryKey} category={c} onChanged={reload} />)}</div>}
    </>
  );
}

function CategoryCard({ category, onChanged }: { category: AdminCategory; onChanged: () => void }) {
  const { can } = useAdminSession();
  const id = useId();
  const [name, setName] = useState(category.name);
  const [description, setDescription] = useState(category.description ?? '');
  const action = useAction();
  const live = category.status === 'published';
  const canEdit = can('content.write') && (!live || can('content.publish'));

  const save = async () => {
    const r = await action.run(() => adminFetch(`/api/admin/categories/${category.categoryKey}`, { method: 'PATCH', body: { name, description: description.trim() || null } }));
    if (r?.ok) onChanged();
  };
  const transition = async (verb: 'publish' | 'archive') => {
    if (!window.confirm(verb === 'archive' ? `Thu hồi danh mục "${category.name}"? Mọi sản phẩm trong danh mục biến khỏi website và chatbot.` : `Xuất bản danh mục "${category.name}"?`)) return;
    const r = await action.run(() => adminFetch(`/api/admin/categories/${category.categoryKey}/${verb}`, { method: 'POST' }));
    if (r?.ok) onChanged();
  };

  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {category.name} <Badge value={category.status} />
        </span>
      }
      actions={
        <div className="flex gap-2">
          {!live && can('content.publish') && (
            <Button variant="primary" pending={action.pending} onClick={() => void transition('publish')}>
              Xuất bản
            </Button>
          )}
          {category.status !== 'archived' && can('content.archive') && (
            <Button variant="danger" pending={action.pending} onClick={() => void transition('archive')}>
              Thu hồi
            </Button>
          )}
        </div>
      }
    >
      <p className="text-sm text-muted">
        <code>{category.categoryKey}</code> · {category.productType === 'food' ? 'Food' : 'Gia dụng'} · {category.productCount} sản phẩm · xuất bản {fmt(category.publishedAt)}
        {category.sourceUrl && (
          <>
            {' · '}
            <a href={category.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">
              Nguồn
            </a>
          </>
        )}
      </p>
      {canEdit ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Tên" htmlFor={`${id}-name`}>
            <input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Mô tả" htmlFor={`${id}-desc`}>
            <input id={`${id}-desc`} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
          </Field>
          <div className="sm:col-span-2">
            <Button pending={action.pending} onClick={() => void save()}>
              Lưu
            </Button>
            {live && <span className="ml-2 text-xs text-muted">Thay đổi hiển thị trên website ngay.</span>}
          </div>
        </div>
      ) : (
        live && can('content.write') && <p className="mt-2 text-xs text-muted">Danh mục đang hiển thị: chỉ Admin sửa được.</p>
      )}
      <div className="mt-2">
        <ErrorNotice error={action.error} />
      </div>
    </Card>
  );
}
