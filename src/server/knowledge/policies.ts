import 'server-only';
import type { PolicyListResponse } from '@/lib/contracts';
import { getDb } from '../db/client';

/** Chính sách đang xuất bản: mục tri thức loại POLICY, không gắn sản phẩm, có phiên bản PUBLISHED. */
export async function listPolicies(): Promise<PolicyListResponse> {
  const rows = await getDb().knowledgeEntry.findMany({
    where: { type: 'POLICY', productId: null, publishedVersionId: { not: null } },
    orderBy: [{ policyKind: 'asc' }, { sortOrder: 'asc' }, { entryKey: 'asc' }],
    select: {
      entryKey: true,
      policyKind: true,
      publishedVersion: { select: { title: true, content: true, sourceUrl: true, publishedAt: true } },
    },
  });
  return {
    items: rows.flatMap((row) => {
      const version = row.publishedVersion;
      if (!version?.publishedAt) return [];
      return [
        {
          policyKey: row.entryKey,
          kind: row.policyKind ?? 'general',
          title: version.title,
          content: version.content,
          sourceUrl: version.sourceUrl,
          updatedAt: version.publishedAt.toISOString(),
        },
      ];
    }),
  };
}
