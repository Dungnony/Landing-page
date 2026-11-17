'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import type { AdminKnowledgeDetail, KnowledgeVersionDetail } from '@/lib/admin-contracts';
import { adminFetch } from '@/lib/client/admin-api';
import { useAdminSession } from '@/components/admin/AdminSession';
import { CompareView, IssuePanel, VersionActions } from '@/components/admin/content';
import { KnowledgeContentFields, contentPayload, scopeLabel, type KnowledgeContentDraft } from '@/components/admin/knowledge-form';
import { Badge, Button, Card, ErrorNotice, Loading, PageHeader, fmt, useAction, useAdminQuery } from '@/components/admin/ui';

export default function KnowledgeEntryPage() {
  const { entryKey } = useParams<{ entryKey: string }>();
  const { can } = useAdminSession();
  const { data, error, loading, reload } = useAdminQuery<AdminKnowledgeDetail>(`/api/admin/knowledge/${entryKey}`);
  const create = useAction();

  if (loading && !data) return <Loading />;
  if (!data) return <ErrorNotice error={error} onRetry={reload} />;
  const draft = data.versions.find((v) => v.status === 'draft');
  const latest = data.versions[0];
  const blocking = data.issues.filter((i) => i.status === 'open' && i.blocking).length;

  const newDraft = async () => {
    const r = await create.run(() => adminFetch(`/api/admin/knowledge/${entryKey}/versions`, { method: 'POST', body: { fromVersionId: latest!.versionId } }));
    if (r?.ok) reload();
  };

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/admin/knowledge" className="text-copper-dark">
          ← Kiến thức
        </Link>
      </p>
      <PageHeader
        title={latest?.title ?? data.entryKey}
        description={
          <>
            {data.type.toUpperCase()} · {scopeLabel(data.scope)}
            {data.policyKind ? ` · ${data.policyKind}` : ''} · <code>{data.entryKey}</code>
            {data.fromChatQuestions > 0 && ` · tạo từ ${data.fromChatQuestions} câu hỏi chatbot`}
          </>
        }
        actions={
          can('content.write') && !draft && latest ? (
            <Button variant="primary" pending={create.pending} onClick={() => void newDraft()}>
              Tạo bản nháp mới
            </Button>
          ) : null
        }
      />
      <ErrorNotice error={create.error} />
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="min-w-0 space-y-4">
          {data.versions.map((v) => (
            <VersionCard key={v.versionId} version={v} blocking={blocking} editable={v.status === 'draft' && can('content.write')} onChanged={reload} />
          ))}
          <CompareView path="/api/admin/knowledge-versions/compare" versions={data.versions.map((v) => ({ id: v.versionId, label: `#${v.versionNumber} (${v.status})` }))} />
        </div>
        <div className="min-w-0">
          <IssuePanel issues={data.issues} target={{ type: 'knowledge', entryKey: data.entryKey }} onChanged={reload} />
        </div>
      </div>
    </>
  );
}

function VersionCard({ version, blocking, editable, onChanged }: { version: KnowledgeVersionDetail; blocking: number; editable: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<KnowledgeContentDraft>({
    title: version.title,
    content: version.content,
    sourceUrl: version.sourceUrl,
    sourceSection: version.sourceSection ?? '',
    changeNote: version.changeNote ?? '',
  });
  const save = useAction();
  const submit = async () => {
    const r = await save.run(() => adminFetch(`/api/admin/knowledge-versions/${version.versionId}`, { method: 'PATCH', body: { content: contentPayload(value) } }));
    if (r?.ok) {
      setEditing(false);
      onChanged();
    }
  };
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          Phiên bản #{version.versionNumber} <Badge value={version.status} />
        </span>
      }
      actions={editable && !editing ? <Button onClick={() => setEditing(true)}>Sửa nháp</Button> : null}
    >
      {editing ? (
        <div className="space-y-3">
          <KnowledgeContentFields value={value} onChange={setValue} />
          <ErrorNotice error={save.error} />
          <div className="flex gap-2">
            <Button variant="primary" pending={save.pending} onClick={() => void submit()}>
              Lưu
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Hủy
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="font-semibold">{version.title}</p>
          <p className="mt-1 whitespace-pre-line text-sm">{version.content}</p>
          <p className="mt-2 break-words text-xs text-muted">
            Nguồn:{' '}
            <a href={version.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">
              {version.sourceUrl}
            </a>
            {version.sourceSection && ` (${version.sourceSection})`}
            {version.source && ` · snapshot ${fmt(version.source.fetchedAt)}, sha256 ${version.source.contentSha256.slice(0, 12)}…`}
          </p>
          <p className="mt-1 text-xs text-muted">
            Tạo: {version.createdBy?.label ?? 'pipeline nhập'} ({fmt(version.createdAt)})
            {version.approvedBy && ` · Duyệt: ${version.approvedBy.label} (${fmt(version.approvedAt)})`}
            {version.publishedBy && ` · Xuất bản: ${version.publishedBy.label} (${fmt(version.publishedAt)})`}
            {version.archivedAt && ` · Thu hồi: ${fmt(version.archivedAt)}`}
            {version.changeNote && ` · ${version.changeNote}`}
          </p>
        </>
      )}
      <div className="mt-3">
        <VersionActions basePath={`/api/admin/knowledge-versions/${version.versionId}`} status={version.status} blockingIssues={blocking} onDone={onChanged} />
      </div>
    </Card>
  );
}
