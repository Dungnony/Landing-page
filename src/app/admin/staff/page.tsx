'use client';

import { useId, useState } from 'react';
import type { AdminStaff } from '@/lib/admin-contracts';
import { adminFetch } from '@/lib/client/admin-api';
import { useAdminSession } from '@/components/admin/AdminSession';
import { Badge, Button, Card, ErrorNotice, Field, Loading, PageHeader, Table, fmt, inputClass, td, th, useAction, useAdminQuery } from '@/components/admin/ui';

const ROLES: Record<string, string> = { admin: 'Admin: phân quyền, duyệt, xuất bản', editor: 'Editor: soạn nội dung nháp', support: 'Support: yêu cầu được phân công' };

export default function StaffPage() {
  const { data, error, loading, reload } = useAdminQuery<{ items: AdminStaff[] }>('/api/admin/staff');
  return (
    <>
      <PageHeader
        title="Nhân viên"
        description="Tài khoản đăng nhập tạo ở Supabase Auth; ở đây cấp vai trò cho tài khoản đó. Không ai tự đổi vai trò hay tự khóa mình; luôn còn ít nhất một Admin."
      />
      <CreateStaff onCreated={reload} />
      <ErrorNotice error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : (
        data && (
          <Table>
            <thead>
              <tr>
                <th className={th}>Nhân viên</th>
                <th className={th}>Vai trò</th>
                <th className={th}>Trạng thái</th>
                <th className={th}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <StaffRow key={s.staffId} staff={s} onChanged={reload} />
              ))}
            </tbody>
          </Table>
        )
      )}
    </>
  );
}

function StaffRow({ staff, onChanged }: { staff: AdminStaff; onChanged: () => void }) {
  const { me } = useAdminSession();
  const self = me?.staffId === staff.staffId;
  const [role, setRole] = useState(staff.role);
  const action = useAction();
  const update = async (body: Record<string, unknown>, confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    const r = await action.run(() => adminFetch(`/api/admin/staff/${staff.staffId}`, { method: 'PATCH', body }));
    if (r?.ok) onChanged();
  };
  return (
    <tr>
      <td className={td}>
        <p className="font-semibold">{staff.displayName ?? staff.email}</p>
        <p className="text-xs text-muted">{staff.email}</p>
        <p className="text-xs text-muted">Thêm lúc {fmt(staff.createdAt)}</p>
      </td>
      <td className={td}>
        {self ? (
          <span>{staff.role} (bạn)</span>
        ) : (
          <div className="flex flex-wrap gap-2">
            <select aria-label={`Vai trò của ${staff.email}`} value={role} onChange={(e) => setRole(e.target.value as AdminStaff['role'])} className={`${inputClass} w-auto`}>
              {Object.keys(ROLES).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            {role !== staff.role && (
              <Button pending={action.pending} onClick={() => void update({ role }, `Đổi vai trò ${staff.email} thành ${role}?`)}>
                Lưu
              </Button>
            )}
          </div>
        )}
      </td>
      <td className={td}>{staff.isActive ? <Badge value="published" label="Đang hoạt động" /> : <Badge value="archived" label={`Đã khóa ${fmt(staff.deactivatedAt)}`} />}</td>
      <td className={td}>
        {!self &&
          (staff.isActive ? (
            <Button variant="danger" pending={action.pending} onClick={() => void update({ isActive: false }, `Khóa ${staff.email}? Có hiệu lực ngay ở request kế tiếp.`)}>
              Khóa
            </Button>
          ) : (
            <Button pending={action.pending} onClick={() => void update({ isActive: true }, `Mở khóa ${staff.email}?`)}>
              Mở khóa
            </Button>
          ))}
        <ErrorNotice error={action.error} />
      </td>
    </tr>
  );
}

function CreateStaff({ onCreated }: { onCreated: () => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ staffId: '', email: '', displayName: '', role: 'editor' });
  const action = useAction();
  if (!open)
    return (
      <Button className="mb-4" variant="primary" onClick={() => setOpen(true)}>
        Thêm nhân viên
      </Button>
    );
  const submit = async () => {
    const r = await action.run(() =>
      adminFetch('/api/admin/staff', { method: 'POST', body: { staffId: form.staffId.trim(), email: form.email.trim(), displayName: form.displayName.trim() || null, role: form.role } }),
    );
    if (r?.ok) {
      setOpen(false);
      setForm({ staffId: '', email: '', displayName: '', role: 'editor' });
      onCreated();
    }
  };
  return (
    <Card title="Thêm nhân viên" className="mb-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="User ID trong Supabase Auth" htmlFor={`${id}-uid`} hint="Authentication > Users > User UID">
          <input id={`${id}-uid`} value={form.staffId} onChange={(e) => setForm({ ...form, staffId: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Email" htmlFor={`${id}-email`}>
          <input id={`${id}-email`} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Tên hiển thị" htmlFor={`${id}-name`}>
          <input id={`${id}-name`} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Vai trò" htmlFor={`${id}-role`}>
          <select id={`${id}-role`} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputClass}>
            {Object.entries(ROLES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="mt-3">
        <ErrorNotice error={action.error} />
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="primary" pending={action.pending} onClick={() => void submit()}>
          Thêm
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Hủy
        </Button>
      </div>
    </Card>
  );
}
