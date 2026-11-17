'use client';

import { useId, useState } from 'react';
import type { AdminCompareResponse, AdminIssue } from '@/lib/admin-contracts';
import { adminFetch } from '@/lib/client/admin-api';
import { useAdminSession } from './AdminSession';
import { Badge, Button, Card, Empty, ErrorNotice, Field, STATUS_LABEL, fmt, inputClass, useAction } from './ui';

/** Cờ dữ liệu của một sản phẩm / mục kiến thức: xem bằng chứng, gắn cờ (Editor), đóng cờ kèm ghi chú (Admin). */
export function IssuePanel({ issues, target, onChanged }: { issues: AdminIssue[]; target: { type: 'product'; productKey: string } | { type: 'knowledge'; entryKey: string }; onChanged: () => void }) {
  const { can } = useAdminSession();
  const open = issues.filter((i) => i.status === 'open');
  const blocking = open.filter((i) => i.blocking).length;
  return (
    <Card
      title={`Cờ dữ liệu (${open.length} đang mở)`}
      actions={blocking > 0 ? <Badge value="open" label={`${blocking} cờ chặn xuất bản`} /> : open.length === 0 ? <Badge value="resolved" label="Không có cờ mở" /> : null}
    >
      {issues.length === 0 ? (
        <Empty>Chưa có cờ dữ liệu.</Empty>
      ) : (
        <ul className="space-y-3">
          {issues.map((issue) => (
            <IssueItem key={issue.issueId} issue={issue} canResolve={can('issue.resolve')} onChanged={onChanged} />
          ))}
        </ul>
      )}
      {can('content.write') && <NewIssueForm target={target} onCreated={onChanged} />}
    </Card>
  );
}

function IssueItem({ issue, canResolve, onChanged }: { issue: AdminIssue; canResolve: boolean; onChanged: () => void }) {
  const id = useId();
  const [note, setNote] = useState('');
  const action = useAction();
  const resolve = async () => {
    const r = await action.run(() => adminFetch(`/api/admin/issues/${issue.issueId}/resolve`, { method: 'POST', body: { resolution: note } }));
    if (r?.ok) onChanged();
  };
  return (
    <li className={`rounded-xl border p-3 ${issue.status === 'open' && issue.blocking ? 'border-red-200 bg-red-50/40' : 'border-line'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge value={issue.status} />
        <Badge value={issue.kind} label={STATUS_LABEL[issue.kind]} />
        {issue.blocking && issue.status === 'open' && <span className="text-xs font-semibold text-red-800">Chặn duyệt / xuất bản</span>}
        <code className="text-xs text-muted">{issue.field}</code>
        <span className="text-xs text-muted">{issue.createdBy ? `Gắn bởi ${issue.createdBy.label}` : 'Từ pipeline nhập'} · {fmt(issue.createdAt)}</span>
      </div>
      <p className="mt-2 text-sm">{issue.detail}</p>
      {issue.evidence.length > 0 && (
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer text-muted">Bằng chứng từ nguồn ({issue.evidence.length})</summary>
          <ul className="mt-1 space-y-1 pl-4">
            {issue.evidence.map((e, i) => (
              <li key={i} className="break-words">
                {e.section && <span className="text-muted">[{e.section}] </span>}
                {e.value && <strong>{e.value}</strong>}
                {e.quote && <q className="ml-1 text-ink">{e.quote}</q>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {issue.status === 'resolved' && (
        <p className="mt-2 rounded-lg bg-emerald-50 px-2 py-1 text-sm">
          <strong>Đã đóng</strong> bởi {issue.resolvedBy?.label} ({fmt(issue.resolvedAt)}): {issue.resolution}
        </p>
      )}
      {issue.status === 'open' && canResolve && (
        <div className="mt-2 space-y-2">
          <Field label="Ghi chú quyết định (bắt buộc)" htmlFor={`${id}-note`} hint="Đã kiểm tra nguồn nào, chọn giá trị nào, vì sao.">
            <textarea id={`${id}-note`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
          </Field>
          <ErrorNotice error={action.error} />
          <Button variant="primary" pending={action.pending} disabled={note.trim().length < 5} onClick={() => void resolve()}>
            Đóng cờ
          </Button>
        </div>
      )}
    </li>
  );
}

function NewIssueForm({ target, onCreated }: { target: { type: 'product'; productKey: string } | { type: 'knowledge'; entryKey: string }; onCreated: () => void }) {
  const id = useId();
  const [openForm, setOpenForm] = useState(false);
  const [kind, setKind] = useState('conflict');
  const [field, setField] = useState('');
  const [detail, setDetail] = useState('');
  const action = useAction();
  if (!openForm)
    return (
      <Button className="mt-3" onClick={() => setOpenForm(true)}>
        Gắn cờ mới
      </Button>
    );
  const submit = async () => {
    const r = await action.run(() => adminFetch('/api/admin/issues', { method: 'POST', body: { target, kind, field, detail } }));
    if (r?.ok) {
      setField('');
      setDetail('');
      setOpenForm(false);
      onCreated();
    }
  };
  return (
    <div className="mt-4 space-y-3 rounded-xl border border-line p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Loại" htmlFor={`${id}-kind`}>
          <select id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value)} className={inputClass}>
            <option value="conflict">Mâu thuẫn (chặn)</option>
            <option value="needs_verification">Cần xác minh (chặn)</option>
            <option value="suspicious_text">Chữ đáng ngờ (chặn)</option>
            <option value="missing">Thiếu (không chặn)</option>
          </select>
        </Field>
        <Field label="Trường" htmlFor={`${id}-field`} hint="Ví dụ net_weight, description">
          <input id={`${id}-field`} value={field} onChange={(e) => setField(e.target.value)} className={inputClass} />
        </Field>
      </div>
      <Field label="Mô tả" htmlFor={`${id}-detail`}>
        <textarea id={`${id}-detail`} rows={2} value={detail} onChange={(e) => setDetail(e.target.value)} className={inputClass} />
      </Field>
      <ErrorNotice error={action.error} />
      <div className="flex gap-2">
        <Button variant="primary" pending={action.pending} onClick={() => void submit()}>
          Lưu cờ
        </Button>
        <Button variant="ghost" onClick={() => setOpenForm(false)}>
          Hủy
        </Button>
      </div>
    </div>
  );
}

/**
 * Nút duyệt / xuất bản / thu hồi một phiên bản. Chỉ hiện nút người dùng có quyền; server vẫn kiểm tra lại.
 * `basePath`: /api/admin/product-revisions/{id} hoặc /api/admin/knowledge-versions/{id}.
 */
export function VersionActions({ basePath, status, blockingIssues, onDone }: { basePath: string; status: string; blockingIssues: number; onDone: () => void }) {
  const { can } = useAdminSession();
  const action = useAction();
  const run = async (verb: 'approve' | 'publish' | 'archive', confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    const r = await action.run(() => adminFetch(`${basePath}/${verb}`, { method: 'POST' }));
    if (r?.ok) onDone();
  };
  const blocked = blockingIssues > 0;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {status === 'draft' && can('content.approve') && (
          <Button variant="primary" pending={action.pending} disabled={blocked} onClick={() => void run('approve')}>
            Duyệt
          </Button>
        )}
        {status === 'approved' && can('content.publish') && (
          <Button variant="primary" pending={action.pending} disabled={blocked} onClick={() => void run('publish', 'Xuất bản phiên bản này lên website và chatbot? Phiên bản đang xuất bản (nếu có) sẽ được lưu trữ.')}>
            Xuất bản
          </Button>
        )}
        {status !== 'archived' && can('content.archive') && (
          <Button
            variant="danger"
            pending={action.pending}
            onClick={() => void run('archive', status === 'published' ? 'Thu hồi phiên bản đang xuất bản? Nội dung bị gỡ khỏi website, chatbot và cache ngay.' : 'Lưu trữ phiên bản này?')}
          >
            {status === 'published' ? 'Thu hồi' : 'Lưu trữ'}
          </Button>
        )}
      </div>
      {blocked && (status === 'draft' || status === 'approved') && (
        <p className="text-sm text-red-800">Còn {blockingIssues} cờ chặn: đóng cờ (kèm ghi chú) trước khi duyệt hoặc xuất bản.</p>
      )}
      <ErrorNotice error={action.error} />
    </div>
  );
}

/** So sánh hai phiên bản (server tính chênh lệch). */
export function CompareView({ path, versions, defaultFrom, defaultTo }: { path: string; versions: { id: string; label: string }[]; defaultFrom?: string; defaultTo?: string }) {
  const id = useId();
  const [from, setFrom] = useState(defaultFrom ?? versions[1]?.id ?? '');
  const [to, setTo] = useState(defaultTo ?? versions[0]?.id ?? '');
  const [result, setResult] = useState<AdminCompareResponse | null>(null);
  const action = useAction();
  if (versions.length < 2) return null;
  const compare = async () => {
    const r = await action.run(() => adminFetch<AdminCompareResponse>(`${path}?from=${from}&to=${to}`));
    if (r?.ok) setResult(r.data);
  };
  return (
    <Card title="So sánh phiên bản">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Từ" htmlFor={`${id}-from`}>
          <select id={`${id}-from`} value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass}>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Đến" htmlFor={`${id}-to`}>
          <select id={`${id}-to`} value={to} onChange={(e) => setTo(e.target.value)} className={inputClass}>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        <Button pending={action.pending} disabled={from === to} onClick={() => void compare()}>
          So sánh
        </Button>
      </div>
      <ErrorNotice error={action.error} />
      {result &&
        (result.changes.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Hai phiên bản giống nhau.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {result.changes.map((c) => (
              <li key={c.field} className="rounded-xl border border-line p-3 text-sm">
                <p className="font-semibold">
                  {c.label} <span className="font-normal text-muted">({c.change === 'added' ? 'thêm' : c.change === 'removed' ? 'bỏ' : 'đổi'})</span>
                </p>
                <div className="mt-1 grid gap-2 sm:grid-cols-2">
                  <pre className="whitespace-pre-wrap break-words rounded-lg bg-red-50 p-2 font-sans">{c.before ?? '—'}</pre>
                  <pre className="whitespace-pre-wrap break-words rounded-lg bg-emerald-50 p-2 font-sans">{c.after ?? '—'}</pre>
                </div>
              </li>
            ))}
          </ul>
        ))}
    </Card>
  );
}
