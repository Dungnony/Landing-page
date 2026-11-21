'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useId, useState } from 'react';
import type { AdminLeadDetail, StaffRef } from '@/lib/admin-contracts';
import { adminFetch } from '@/lib/client/admin-api';
import { useAdminSession } from '@/components/admin/AdminSession';
import { Badge, Button, Card, ErrorNotice, Field, Loading, PageHeader, fmt, inputClass, useAction, useAdminQuery } from '@/components/admin/ui';

const CLOSE_REASONS: Record<string, string> = {
  resolved: 'Đã tư vấn xong',
  no_response: 'Khách không phản hồi',
  not_interested: 'Khách không còn nhu cầu',
  duplicate: 'Trùng yêu cầu khác',
  spam: 'Spam',
};

export default function LeadPage() {
  const { leadId } = useParams<{ leadId: string }>();
  const { can, me } = useAdminSession();
  const { data, error, loading, reload } = useAdminQuery<AdminLeadDetail>(`/api/admin/leads/${leadId}`);
  const assignable = useAdminQuery<{ items: StaffRef[] }>(can('lead.assign') ? '/api/admin/staff/assignable' : null);
  const action = useAction();
  const id = useId();
  const [assignee, setAssignee] = useState('');
  const [closeReason, setCloseReason] = useState('resolved');
  const [note, setNote] = useState('');
  const noteAction = useAction();

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorNotice error={error} onRetry={reload} />;

  const act = async (body: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    const r = await action.run(() => adminFetch(`/api/admin/leads/${leadId}`, { method: 'PATCH', body }));
    if (r?.ok) reload();
  };
  const anonymize = async () => {
    if (!window.confirm('Ẩn danh hóa tên, số điện thoại, email, nội dung và toàn bộ ghi chú của yêu cầu này? Thao tác không khôi phục được.')) return;
    const r = await action.run(() => adminFetch(`/api/admin/leads/${leadId}/anonymize`, { method: 'POST', body: {} }));
    if (r?.ok) reload();
  };
  const isAnonymized = data.fullName === '[đã ẩn danh]';
  const addNote = async () => {
    const r = await noteAction.run(() => adminFetch(`/api/admin/leads/${leadId}/notes`, { method: 'POST', body: { body: note } }));
    if (r?.ok) {
      setNote('');
      reload();
    }
  };
  const mine = data.assignedTo?.staffId === me?.staffId;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/admin/leads" className="text-copper-dark">
          ← Yêu cầu tư vấn
        </Link>
      </p>
      <PageHeader
        title={data.fullName}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge value={data.status} /> Gửi lúc {fmt(data.createdAt)} qua {data.source === 'chat' ? 'chatbot' : 'form'}
          </span>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-6">
          <Card title="Thông tin khách">
            <dl className="grid gap-2 text-sm sm:grid-cols-[9rem_1fr]">
              <dt className="text-muted">Số điện thoại</dt>
              <dd>
                {isAnonymized ? (
                  <span className="text-muted">[đã ẩn danh]</span>
                ) : (
                  <a href={`tel:${data.phone}`} className="font-semibold text-copper-dark">
                    {data.phone}
                  </a>
                )}
              </dd>
              <dt className="text-muted">Email</dt>
              <dd className="break-words">{data.email ?? '—'}</dd>
              <dt className="text-muted">Sản phẩm</dt>
              <dd>{data.productKey ?? '—'}</dd>
              <dt className="text-muted">Nội dung</dt>
              <dd className="whitespace-pre-line break-words">{data.message ?? '—'}</dd>
              <dt className="text-muted">Đồng ý liên hệ</dt>
              <dd>
                {fmt(data.consentAt)} (chính sách {data.privacyVersion})
              </dd>
            </dl>
            <p className="mt-3 text-xs text-muted">Hệ thống không tự gọi, nhắn tin hay gửi email cho khách. Liên hệ bằng kênh của bạn rồi đánh dấu bên dưới.</p>
          </Card>

          <Card title="Ghi chú nội bộ">
            {data.notes.length === 0 ? (
              <p className="text-sm text-muted">Chưa có ghi chú.</p>
            ) : (
              <ul className="space-y-2">
                {data.notes.map((n) => (
                  <li key={n.noteId} className="rounded-xl border border-line p-3 text-sm">
                    <p className="whitespace-pre-line break-words">{n.body}</p>
                    <p className="mt-1 text-xs text-muted">
                      {n.author.label} · {fmt(n.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {can('lead.update') && (
              <div className="mt-3 space-y-2">
                <Field label="Thêm ghi chú (chỉ nhân viên thấy, không sửa / xóa được)" htmlFor={`${id}-note`}>
                  <textarea id={`${id}-note`} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
                </Field>
                <ErrorNotice error={noteAction.error} />
                <Button variant="primary" pending={noteAction.pending} disabled={!note.trim()} onClick={() => void addNote()}>
                  Lưu ghi chú
                </Button>
              </div>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card title="Xử lý">
            <p className="text-sm">
              Phụ trách: <strong>{data.assignedTo?.label ?? 'chưa phân công'}</strong>
            </p>
            {data.contactedBy && (
              <p className="text-sm">
                Đã liên hệ: {data.contactedBy.label} ({fmt(data.contactedAt)})
              </p>
            )}
            {data.closeReason && (
              <p className="text-sm">
                Đóng: {CLOSE_REASONS[data.closeReason]} ({fmt(data.closedAt)})
              </p>
            )}
            <div className="mt-3 space-y-3">
              {can('lead.assign') && data.status !== 'closed' && (
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Phân công cho" htmlFor={`${id}-assignee`}>
                    <select id={`${id}-assignee`} value={assignee} onChange={(e) => setAssignee(e.target.value)} className={inputClass}>
                      <option value="">Chọn nhân viên</option>
                      {assignable.data?.items.map((s) => (
                        <option key={s.staffId} value={s.staffId}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Button pending={action.pending} disabled={!assignee} onClick={() => void act({ action: 'assign', assignedToId: assignee })}>
                    Phân công
                  </Button>
                  {data.assignedTo && data.status === 'assigned' && (
                    <Button variant="ghost" pending={action.pending} onClick={() => void act({ action: 'assign', assignedToId: null })}>
                      Bỏ phân công
                    </Button>
                  )}
                </div>
              )}
              {data.status === 'assigned' && (mine || can('lead.read_all')) && (
                <Button
                  variant="primary"
                  pending={action.pending}
                  onClick={() => void act({ action: 'mark_contacted' }, 'Xác nhận bạn ĐÃ liên hệ khách (gọi điện / nhắn tin bằng kênh của bạn)?')}
                >
                  Tôi đã liên hệ khách
                </Button>
              )}
              {data.status !== 'closed' && (
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Đóng với lý do" htmlFor={`${id}-reason`}>
                    <select id={`${id}-reason`} value={closeReason} onChange={(e) => setCloseReason(e.target.value)} className={inputClass}>
                      {Object.entries(CLOSE_REASONS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Button variant="danger" pending={action.pending} onClick={() => void act({ action: 'close', closeReason }, 'Đóng yêu cầu này?')}>
                    Đóng yêu cầu
                  </Button>
                </div>
              )}
              {data.status === 'closed' && can('lead.assign') && (
                <Button pending={action.pending} onClick={() => void act({ action: 'reopen' })}>
                  Mở lại
                </Button>
              )}
              {can('lead.anonymize') && !isAnonymized && (
                <div className="border-t border-line pt-3">
                  <Button variant="danger" pending={action.pending} onClick={() => void anonymize()}>
                    Ẩn danh hóa dữ liệu khách
                  </Button>
                  <p className="mt-1 text-xs text-muted">Xóa vĩnh viễn tên, SĐT, email, nội dung và ghi chú khi khách yêu cầu (giữ trạng thái và nhật ký).</p>
                </div>
              )}
              <ErrorNotice error={action.error} />
            </div>
          </Card>
          <Card title="Lịch sử">
            <ol className="space-y-1 text-sm">
              {data.history.map((h, i) => (
                <li key={i}>
                  <span className="text-muted">{fmt(h.at)}</span> · {h.summary}
                  {h.actor && <span className="text-muted"> ({h.actor.label})</span>}
                </li>
              ))}
              {data.history.length === 0 && <li className="text-muted">Chưa có thao tác.</li>}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}
