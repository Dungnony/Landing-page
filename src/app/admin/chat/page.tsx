'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { AdminChatUsage, AdminUnansweredItem, KnowledgeScope } from '@/lib/admin-contracts';
import type { KnowledgeVersionActionResponse } from '@/lib/contracts';
import { adminFetch, withQuery } from '@/lib/client/admin-api';
import { useAdminSession } from '@/components/admin/AdminSession';
import { KnowledgeContentFields, ScopePicker, contentPayload, emptyContent } from '@/components/admin/knowledge-form';
import { Badge, Button, Card, Empty, ErrorNotice, Loading, PageHeader, STATUS_LABEL, Table, fmt, inputClass, td, th, useAction, useAdminQuery } from '@/components/admin/ui';

export default function ChatAdminPage() {
  const { can } = useAdminSession();
  const [tab, setTab] = useState<'questions' | 'usage'>('questions');
  return (
    <>
      <PageHeader title="Chatbot" description="Câu hỏi trợ lý chưa trả lời được (đã che thông tin cá nhân) và số liệu sử dụng." />
      {can('chat.usage') && (
        <div role="tablist" className="mb-4 flex gap-2">
          <Button role="tab" aria-selected={tab === 'questions'} variant={tab === 'questions' ? 'primary' : 'secondary'} onClick={() => setTab('questions')}>
            Câu hỏi chưa trả lời được
          </Button>
          <Button role="tab" aria-selected={tab === 'usage'} variant={tab === 'usage' ? 'primary' : 'secondary'} onClick={() => setTab('usage')}>
            Sử dụng và lỗi
          </Button>
        </div>
      )}
      {tab === 'questions' ? <Questions /> : <Usage />}
    </>
  );
}

function Questions() {
  const [reason, setReason] = useState('');
  const [review, setReview] = useState('open');
  const [cursors, setCursors] = useState<string[]>([]);
  const { data, error, loading, reload } = useAdminQuery<{ items: AdminUnansweredItem[]; nextCursor: string | null }>(
    withQuery('/api/admin/chat/unanswered', { reason, review, cursor: cursors.at(-1), limit: 20 }),
  );
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3 text-sm">
        <select aria-label="Lý do" value={reason} onChange={(e) => (setReason(e.target.value), setCursors([]))} className={`${inputClass} w-auto`}>
          <option value="">Mọi lý do</option>
          <option value="missing_knowledge">Thiếu kiến thức</option>
          <option value="ambiguous">Câu hỏi mơ hồ</option>
          <option value="tool_error">Lỗi công cụ / hệ thống</option>
        </select>
        <select aria-label="Tình trạng xem xét" value={review} onChange={(e) => (setReview(e.target.value), setCursors([]))} className={`${inputClass} w-auto`}>
          <option value="open">Chưa xử lý</option>
          <option value="faq_drafted">Đã tạo FAQ nháp</option>
          <option value="dismissed">Đã bỏ qua</option>
        </select>
      </div>
      <ErrorNotice error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.items.length === 0 ? (
        <Empty>Không có câu hỏi nào.</Empty>
      ) : (
        <ul className="space-y-3">
          {data?.items.map((item) => (
            <QuestionItem key={item.turnId} item={item} onChanged={reload} />
          ))}
        </ul>
      )}
      {data && (cursors.length > 0 || data.nextCursor) && (
        <div className="mt-3 flex gap-2">
          <Button disabled={cursors.length === 0} onClick={() => setCursors((c) => c.slice(0, -1))}>
            Trang trước
          </Button>
          <Button disabled={!data.nextCursor} onClick={() => data.nextCursor && setCursors((c) => [...c, data.nextCursor!])}>
            Trang sau
          </Button>
        </div>
      )}
    </>
  );
}

function QuestionItem({ item, onChanged }: { item: AdminUnansweredItem; onChanged: () => void }) {
  const { can } = useAdminSession();
  const [mode, setMode] = useState<'view' | 'faq'>('view');
  const [scope, setScope] = useState<KnowledgeScope>({ type: 'general' });
  const [content, setContent] = useState({ ...emptyContent, title: item.question.slice(0, 300) });
  const action = useAction();
  const createFaq = async () => {
    const r = await action.run(() => adminFetch<KnowledgeVersionActionResponse>(`/api/admin/chat/unanswered/${item.turnId}/faq`, { method: 'POST', body: { scope, content: contentPayload(content) } }));
    if (r?.ok) onChanged();
  };
  const dismiss = async () => {
    const note = window.prompt('Lý do bỏ qua (không bắt buộc):', '');
    if (note === null) return;
    const r = await action.run(() => adminFetch(`/api/admin/chat/unanswered/${item.turnId}/dismiss`, { method: 'POST', body: { note: note.trim() || null } }));
    if (r?.ok) onChanged();
  };
  return (
    <li className="rounded-2xl border border-line bg-paper p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge value={item.reason} label={STATUS_LABEL[item.reason]} />
        <Badge value={item.reviewStatus} />
        <span className="text-muted">{fmt(item.createdAt)}</span>
        {item.errorCode && <code className="text-muted">mã lỗi: {item.errorCode}</code>}
        {item.toolErrors > 0 && <span className="text-muted">{item.toolErrors} lỗi công cụ</span>}
      </div>
      <p className="mt-2 break-words">&ldquo;{item.question}&rdquo;</p>
      {item.faqEntryKey && (
        <p className="mt-1 text-sm">
          FAQ nháp:{' '}
          <Link href={`/admin/knowledge/${item.faqEntryKey}` as never} className="text-copper-dark underline">
            {item.faqEntryKey}
          </Link>
        </p>
      )}
      {item.reviewStatus === 'open' && mode === 'view' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {can('content.write') && <Button onClick={() => setMode('faq')}>Tạo FAQ nháp</Button>}
          <Button variant="ghost" pending={action.pending} onClick={() => void dismiss()}>
            Bỏ qua
          </Button>
        </div>
      )}
      {mode === 'faq' && item.reviewStatus === 'open' && (
        <div className="mt-3 space-y-3 rounded-xl border border-line p-3">
          <p className="text-sm text-muted">Tạo BẢN NHÁP. Câu trả lời do bạn viết từ nguồn; Admin duyệt và xuất bản sau. Không chép câu trả lời của trợ lý AI.</p>
          <ScopePicker value={scope} onChange={setScope} />
          <KnowledgeContentFields value={content} onChange={setContent} />
          <div className="flex gap-2">
            <Button variant="primary" pending={action.pending} onClick={() => void createFaq()}>
              Lưu FAQ nháp
            </Button>
            <Button variant="ghost" onClick={() => setMode('view')}>
              Hủy
            </Button>
          </div>
        </div>
      )}
      <div className="mt-2">
        <ErrorNotice error={action.error} />
      </div>
    </li>
  );
}

function Usage() {
  const [days, setDays] = useState(7);
  const { data, error, loading, reload } = useAdminQuery<AdminChatUsage>(`/api/admin/chat/usage?days=${days}`);
  const n = (v: number) => v.toLocaleString('vi-VN');
  return (
    <>
      <label className="mb-4 inline-block text-sm">
        <span className="mr-2">Khoảng thời gian</span>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={`${inputClass} w-auto`}>
          <option value={1}>24 giờ</option>
          <option value={7}>7 ngày</option>
          <option value={30}>30 ngày</option>
          <option value={90}>90 ngày</option>
        </select>
      </label>
      <ErrorNotice error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : (
        data && (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ['Lượt hỏi', n(data.totals.turns)],
                ['Phiên chat', n(data.totals.sessions)],
                ['Lượt lỗi', n(data.totals.failed)],
                ['Lỗi công cụ', n(data.totals.toolErrors)],
                ['Token vào', n(data.totals.inputTokens)],
                ['Token ra', n(data.totals.outputTokens)],
                ['Độ trễ TB', data.totals.avgLatencyMs === null ? '—' : `${n(data.totals.avgLatencyMs)} ms`],
                ['Độ trễ p95', data.totals.p95LatencyMs === null ? '—' : `${n(data.totals.p95LatencyMs)} ms`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-2xl border border-line bg-paper p-4">
                  <p className="text-sm text-muted">{label}</p>
                  <p className="mt-1 text-2xl font-bold">{value}</p>
                </div>
              ))}
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <Card title="Theo ngày (giờ Việt Nam)">
                {data.byDay.length === 0 ? (
                  <p className="text-sm text-muted">Chưa có dữ liệu.</p>
                ) : (
                  <Table>
                    <thead>
                      <tr>
                        <th className={th}>Ngày</th>
                        <th className={th}>Lượt</th>
                        <th className={th}>Lỗi</th>
                        <th className={th}>Token vào / ra</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.byDay.map((d) => (
                        <tr key={d.date}>
                          <td className={td}>{d.date}</td>
                          <td className={td}>{n(d.turns)}</td>
                          <td className={td}>{n(d.failed)}</td>
                          <td className={td}>
                            {n(d.inputTokens)} / {n(d.outputTokens)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Card>
              <Card title="Lỗi (mã đã chuẩn hóa)">
                {data.errors.length === 0 ? (
                  <p className="text-sm text-muted">Không có lượt lỗi.</p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {data.errors.map((e) => (
                      <li key={e.code}>
                        <code>{e.code}</code>: {n(e.count)}
                      </li>
                    ))}
                  </ul>
                )}
                <h3 className="mt-4 font-semibold">Chưa trả lời được</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  {data.unanswered.map((u) => (
                    <li key={u.reason}>
                      {STATUS_LABEL[u.reason]}: {n(u.count)}
                    </li>
                  ))}
                </ul>
                <h3 className="mt-4 font-semibold">Loại câu trả lời</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  {data.byKind.map((k) => (
                    <li key={k.kind}>
                      {k.kind}: {n(k.count)}
                    </li>
                  ))}
                </ul>
                <h3 className="mt-4 font-semibold">Model / phiên bản prompt</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  {data.byPromptVersion.map((v) => (
                    <li key={`${v.model}-${v.promptVersion}`}>
                      {v.model} · {v.promptVersion}: {n(v.turns)}
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>
        )
      )}
    </>
  );
}
