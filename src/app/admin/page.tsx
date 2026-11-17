'use client';

import Link from 'next/link';
import type { AdminKnowledgeListItem, AdminLead, AdminProductListItem, AdminUnansweredItem } from '@/lib/admin-contracts';
import { useAdminSession } from '@/components/admin/AdminSession';
import { Card, PageHeader, useAdminQuery } from '@/components/admin/ui';

function Stat({ label, value, href, loading }: { label: string; value: number | string | null; href: string; loading: boolean }) {
  return (
    <Link href={href as never} className="block rounded-2xl border border-line bg-paper p-4 no-underline hover:border-copper">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold text-charcoal">{loading ? '…' : (value ?? '—')}</p>
    </Link>
  );
}

const countOf = (items: unknown[] | undefined, limit: number) => (items ? (items.length >= limit ? `${limit}+` : items.length) : null);

export default function AdminHome() {
  const { me, can } = useAdminSession();
  const pending = useAdminQuery<{ items: AdminProductListItem[] }>(can('content.read') ? '/api/admin/products?view=pending' : null);
  const issues = useAdminQuery<{ items: AdminProductListItem[] }>(can('content.read') ? '/api/admin/products?view=issues' : null);
  const knowledge = useAdminQuery<{ items: AdminKnowledgeListItem[] }>(can('content.read') ? '/api/admin/knowledge?view=pending' : null);
  const leadPath = can('lead.read_all') ? '/api/admin/leads?status=new&limit=100' : can('lead.read') ? '/api/admin/leads?assignee=me&status=assigned&limit=100' : null;
  const leads = useAdminQuery<{ items: AdminLead[] }>(leadPath);
  const chat = useAdminQuery<{ items: AdminUnansweredItem[] }>(can('chat.review') ? '/api/admin/chat/unanswered?limit=100' : null);

  return (
    <>
      <PageHeader title="Tổng quan" description={`Xin chào ${me?.displayName ?? me?.email ?? ''}. Các con số dưới đây lấy trực tiếp từ API quản trị.`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {can('content.read') && (
          <>
            <Stat label="Sản phẩm có bản nháp / chờ xuất bản" value={pending.data?.items.length ?? null} href="/admin/products?view=pending" loading={pending.loading} />
            <Stat label="Sản phẩm còn cờ chặn xuất bản" value={issues.data?.items.length ?? null} href="/admin/products?view=issues" loading={issues.loading} />
            <Stat label="Kiến thức chờ duyệt / xuất bản" value={knowledge.data?.items.length ?? null} href="/admin/knowledge?view=pending" loading={knowledge.loading} />
          </>
        )}
        {leadPath && (
          <Stat
            label={can('lead.read_all') ? 'Yêu cầu tư vấn mới (chưa phân công)' : 'Yêu cầu được giao cho tôi, chưa liên hệ'}
            value={countOf(leads.data?.items, 100)}
            href={can('lead.read_all') ? '/admin/leads?status=new' : '/admin/leads?status=assigned'}
            loading={leads.loading}
          />
        )}
        {can('chat.review') && <Stat label="Câu hỏi chatbot chưa trả lời được" value={countOf(chat.data?.items, 100)} href="/admin/chat" loading={chat.loading} />}
      </div>
      <Card title="Quy trình" className="mt-6">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-ink">
          <li>Editor soạn bản nháp (sản phẩm, kiến thức), kèm nguồn cho mỗi thông tin.</li>
          <li>Cờ mâu thuẫn / cần xác minh phải được Admin đóng kèm ghi chú trước khi duyệt hoặc xuất bản.</li>
          <li>Admin duyệt rồi xuất bản. Thu hồi gỡ nội dung khỏi website, chatbot và cache ngay.</li>
          <li>Support chỉ xử lý yêu cầu được phân công; tự đánh dấu &quot;đã liên hệ&quot; sau khi đã gọi / nhắn cho khách bằng kênh riêng.</li>
        </ol>
      </Card>
    </>
  );
}
