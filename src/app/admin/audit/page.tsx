'use client';

import { useState } from 'react';
import { withQuery } from '@/lib/client/admin-api';
import { Button, Empty, ErrorNotice, Loading, PageHeader, Table, fmt, inputClass, td, th, useAdminQuery } from '@/components/admin/ui';

type AuditItem = {
  auditId: string;
  action: string;
  entityType: string;
  entityId: string;
  actor: { staffId: string; label: string } | null;
  actorType: 'staff' | 'system';
  metadata: Record<string, unknown>;
  createdAt: string;
};

const ENTITIES = ['ProductRevision', 'KnowledgeVersion', 'KnowledgeEntry', 'ContentIssue', 'Category', 'Lead', 'ChatTurn', 'StaffProfile'];

export default function AuditPage() {
  const [entityType, setEntityType] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  const { data, error, loading, reload } = useAdminQuery<{ items: AuditItem[]; nextCursor: string | null }>(withQuery('/api/admin/audit', { entityType, cursor: cursors.at(-1), limit: 50 }));
  return (
    <>
      <PageHeader title="Nhật ký thao tác" description="Chỉ thêm, không sửa / xóa. Không chứa thông tin cá nhân của khách (tên, số điện thoại, email, nội dung)." />
      <select aria-label="Loại đối tượng" value={entityType} onChange={(e) => (setEntityType(e.target.value), setCursors([]))} className={`${inputClass} mb-4 w-auto text-sm`}>
        <option value="">Mọi đối tượng</option>
        {ENTITIES.map((e) => (
          <option key={e} value={e}>
            {e}
          </option>
        ))}
      </select>
      <ErrorNotice error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <Empty>Chưa có thao tác.</Empty>
      ) : (
        data && (
          <>
            <Table>
              <thead>
                <tr>
                  <th className={th}>Thời điểm</th>
                  <th className={th}>Người thực hiện</th>
                  <th className={th}>Thao tác</th>
                  <th className={th}>Đối tượng</th>
                  <th className={th}>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((a) => (
                  <tr key={a.auditId}>
                    <td className={`${td} whitespace-nowrap`}>{fmt(a.createdAt)}</td>
                    <td className={td}>{a.actor?.label ?? (a.actorType === 'system' ? 'Hệ thống' : '—')}</td>
                    <td className={td}>
                      <code>{a.action}</code>
                    </td>
                    <td className={td}>
                      {a.entityType}
                      <p className="break-all text-xs text-muted">{a.entityId}</p>
                    </td>
                    <td className={td}>
                      <pre className="max-w-xs whitespace-pre-wrap break-words text-xs">{JSON.stringify(a.metadata)}</pre>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <div className="mt-3 flex gap-2">
              <Button disabled={cursors.length === 0} onClick={() => setCursors((c) => c.slice(0, -1))}>
                Trang trước
              </Button>
              <Button disabled={!data.nextCursor} onClick={() => data.nextCursor && setCursors((c) => [...c, data.nextCursor!])}>
                Trang sau
              </Button>
            </div>
          </>
        )
      )}
    </>
  );
}
