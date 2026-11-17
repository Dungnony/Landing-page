'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import type { AdminLeadListResponse } from '@/lib/admin-contracts';
import { withQuery } from '@/lib/client/admin-api';
import { useAdminSession } from '@/components/admin/AdminSession';
import { Badge, Button, Empty, ErrorNotice, Loading, PageHeader, Table, fmt, inputClass, td, th, useAdminQuery } from '@/components/admin/ui';

export default function LeadsPage() {
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { can } = useAdminSession();
  const all = can('lead.read_all');
  const filters = { status: search.get('status') ?? '', assignee: search.get('assignee') ?? '', source: search.get('source') ?? '' };
  // Cursor nằm trong state: quay lại trang trước bằng ngăn xếp cursor.
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1) ?? '';
  const { data, error, loading, reload } = useAdminQuery<AdminLeadListResponse>(withQuery('/api/admin/leads', { ...filters, cursor, limit: 25 }));
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(search);
    if (value) next.set(key, value);
    else next.delete(key);
    setCursors([]);
    router.replace(`${pathname}?${next.toString()}` as never);
  };

  return (
    <>
      <PageHeader
        title="Yêu cầu tư vấn"
        description={all ? 'Mọi yêu cầu. Phân công cho Support để xử lý.' : 'Chỉ các yêu cầu được phân công cho bạn.'}
      />
      <div className="mb-4 flex flex-wrap gap-3 text-sm">
        <select aria-label="Trạng thái" value={filters.status} onChange={(e) => setParam('status', e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Mọi trạng thái</option>
          <option value="new">Mới</option>
          <option value="assigned">Đã phân công</option>
          <option value="contacted">Đã liên hệ</option>
          <option value="closed">Đã đóng</option>
        </select>
        {all && (
          <select aria-label="Người phụ trách" value={filters.assignee} onChange={(e) => setParam('assignee', e.target.value)} className={`${inputClass} w-auto`}>
            <option value="">Mọi người phụ trách</option>
            <option value="me">Của tôi</option>
            <option value="unassigned">Chưa phân công</option>
          </select>
        )}
        <select aria-label="Nguồn" value={filters.source} onChange={(e) => setParam('source', e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">Mọi nguồn</option>
          <option value="form">Form</option>
          <option value="chat">Từ chatbot</option>
        </select>
      </div>
      <ErrorNotice error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <Empty>Không có yêu cầu phù hợp.</Empty>
      ) : (
        data && (
          <>
            <Table>
              <thead>
                <tr>
                  <th className={th}>Khách</th>
                  <th className={th}>Trạng thái</th>
                  <th className={th}>Sản phẩm</th>
                  <th className={th}>Phụ trách</th>
                  <th className={th}>Gửi lúc</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((l) => (
                  <tr key={l.leadId}>
                    <td className={td}>
                      <Link href={`/admin/leads/${l.leadId}` as never} className="font-semibold text-copper-dark">
                        {l.fullName}
                      </Link>
                      <p className="text-xs text-muted">{l.source === 'chat' ? 'Từ chatbot' : 'Form'}</p>
                    </td>
                    <td className={td}>
                      <Badge value={l.status} />
                    </td>
                    <td className={td}>{l.productKey ?? '—'}</td>
                    <td className={td}>{l.assignedTo?.label ?? <span className="text-muted">Chưa phân công</span>}</td>
                    <td className={td}>{fmt(l.createdAt)}</td>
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
