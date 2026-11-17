'use client';

import { useId } from 'react';
import type { KnowledgeScope } from '@/lib/admin-contracts';
import type { AdminCategory, AdminProductListItem } from '@/lib/admin-contracts';
import { Field, inputClass, useAdminQuery } from './ui';

export type KnowledgeContentDraft = { title: string; content: string; sourceUrl: string; sourceSection: string; changeNote: string };
export const emptyContent: KnowledgeContentDraft = { title: '', content: '', sourceUrl: '', sourceSection: '', changeNote: '' };

export const contentPayload = (c: KnowledgeContentDraft) => ({
  title: c.title.trim(),
  content: c.content.trim(),
  sourceUrl: c.sourceUrl.trim(),
  sourceSection: c.sourceSection.trim() || null,
  changeNote: c.changeNote.trim() || null,
});

/** Trường nội dung tri thức. Nguồn là bắt buộc: mỗi thông tin thực tế phải có nguồn. */
export function KnowledgeContentFields({ value, onChange }: { value: KnowledgeContentDraft; onChange: (v: KnowledgeContentDraft) => void }) {
  const id = useId();
  return (
    <div className="space-y-3">
      <Field label="Tiêu đề / câu hỏi" htmlFor={`${id}-title`}>
        <input id={`${id}-title`} value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })} className={inputClass} />
      </Field>
      <Field label="Nội dung / câu trả lời" htmlFor={`${id}-content`} hint="Viết từ nguồn. Không chép câu trả lời của trợ lý AI.">
        <textarea id={`${id}-content`} rows={5} value={value.content} onChange={(e) => onChange({ ...value, content: e.target.value })} className={inputClass} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Link nguồn (https, bắt buộc)" htmlFor={`${id}-src`}>
          <input id={`${id}-src`} value={value.sourceUrl} onChange={(e) => onChange({ ...value, sourceUrl: e.target.value })} className={inputClass} placeholder="https://hwingroup.com/..." />
        </Field>
        <Field label="Mục trong nguồn" htmlFor={`${id}-sec`}>
          <input id={`${id}-sec`} value={value.sourceSection} onChange={(e) => onChange({ ...value, sourceSection: e.target.value })} className={inputClass} />
        </Field>
      </div>
      <Field label="Ghi chú thay đổi" htmlFor={`${id}-note`}>
        <input id={`${id}-note`} value={value.changeNote} onChange={(e) => onChange({ ...value, changeNote: e.target.value })} className={inputClass} />
      </Field>
    </div>
  );
}

/**
 * Chọn phạm vi: một sản phẩm, một danh mục, hoặc chung.
 * Đổi loại phạm vi thì giá trị đổi NGAY (kể cả khi danh sách chưa tải xong, khóa để trống):
 * không bao giờ giữ phạm vi cũ một cách âm thầm; khóa trống bị server từ chối.
 */
export function ScopePicker({ value, onChange }: { value: KnowledgeScope; onChange: (v: KnowledgeScope) => void }) {
  const id = useId();
  const products = useAdminQuery<{ items: AdminProductListItem[] }>('/api/admin/products');
  const categories = useAdminQuery<{ items: AdminCategory[] }>('/api/admin/categories');
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Phạm vi" htmlFor={`${id}-type`}>
        <select
          id={`${id}-type`}
          value={value.type}
          onChange={(e) => {
            const t = e.target.value as KnowledgeScope['type'];
            if (t === 'general') onChange({ type: 'general' });
            if (t === 'product') onChange({ type: 'product', productKey: products.data?.items[0]?.productKey ?? '' });
            if (t === 'category') onChange({ type: 'category', categoryKey: categories.data?.items[0]?.categoryKey ?? '' });
          }}
          className={inputClass}
        >
          <option value="general">Chung (mọi sản phẩm)</option>
          <option value="category">Một danh mục</option>
          <option value="product">Một sản phẩm</option>
        </select>
      </Field>
      {value.type === 'product' && (
        <Field label="Sản phẩm" htmlFor={`${id}-p`}>
          <select id={`${id}-p`} value={value.productKey} onChange={(e) => onChange({ type: 'product', productKey: e.target.value })} className={inputClass}>
            <option value="" disabled>
              {products.loading ? 'Đang tải…' : 'Chọn sản phẩm'}
            </option>
            {products.data?.items.map((p) => (
              <option key={p.productKey} value={p.productKey}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {value.type === 'category' && (
        <Field label="Danh mục" htmlFor={`${id}-c`}>
          <select id={`${id}-c`} value={value.categoryKey} onChange={(e) => onChange({ type: 'category', categoryKey: e.target.value })} className={inputClass}>
            <option value="" disabled>
              {categories.loading ? 'Đang tải…' : 'Chọn danh mục'}
            </option>
            {categories.data?.items.map((c) => (
              <option key={c.categoryKey} value={c.categoryKey}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      )}
    </div>
  );
}

export const scopeLabel = (s: KnowledgeScope) => (s.type === 'general' ? 'Chung' : s.type === 'category' ? `Danh mục: ${s.categoryKey}` : `Sản phẩm: ${s.productKey}`);
