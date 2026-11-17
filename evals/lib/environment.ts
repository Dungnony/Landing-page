import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ChatResponse } from '@/lib/contracts';
import { startTestDatabase, type TestDatabase } from '../../tests/db/harness';
import type { EvalCase } from './case';
import type { SourceScope, ToolCallRecord, TurnRecord } from './grade';

/**
 * Môi trường đánh giá: PostgreSQL trong tiến trình (PGlite) + toàn bộ migration + catalog THẬT trong data/
 * (nhập, đóng cờ kèm ghi chú "fixture đánh giá", xuất bản). Gọi route thật /api/chat/sessions và /api/chat;
 * model là provider truyền vào (kịch bản cho deterministic, OpenAI thật cho live).
 * Chạy với APP_ENV=test: chỉ ở chế độ này mới thay được provider, làm lỗi công cụ giả lập.
 */

type Provider = import('@/server/ai/provider').ChatModelProvider;
type ModelTurnRequest = import('@/server/ai/provider').ModelTurnRequest;

export type EvalEnvironment = {
  t: TestDatabase;
  categoryOf: Record<string, string>;
  /** Mã nội dung đang xuất bản (băm id các phiên bản sản phẩm và tri thức đã xuất bản). */
  knowledgeVersion: string;
  runCase(c: EvalCase, provider: Provider, options?: { onTurnStart?: (index: number, isLast: boolean) => void }): Promise<TurnRecord[]>;
  resolveScopes(evidenceIds: string[]): Promise<SourceScope[]>;
  close(): Promise<void>;
};

const ROOT = path.resolve(import.meta.dirname, '../..');

export async function createEvalEnvironment(): Promise<EvalEnvironment> {
  process.env.APP_ENV = 'test';
  process.env.DATABASE_URL = 'postgresql://hwin_app@eval/eval';
  process.env.VISITOR_TOKEN_PEPPER = randomBytes(36).toString('base64');
  process.env.COMMERCE_MODE = 'mock';
  // Chat cần cấu hình model; với deterministic đây là giá trị giả (provider kịch bản không gọi mạng).
  process.env.OPENAI_API_KEY ??= 'sk-deterministic-not-used';
  process.env.OPENAI_CHAT_MODEL ??= 'deterministic-script';

  const t = await startTestDatabase();
  const { setDbClientForTests } = await import('@/server/db/client');
  setDbClientForTests(t.prisma);

  const { parseDraftBundle } = await import('@/server/ingestion/input');
  const { runIngestion } = await import('@/server/ingestion/apply');
  const { resolveIssue } = await import('@/server/admin/issues');
  const { approveProductRevision, publishProductRevision } = await import('@/server/catalog/revisions');
  const { approveKnowledgeVersion, publishKnowledgeVersion, archiveKnowledgeVersion } = await import('@/server/knowledge/versions');
  const { createKnowledgeEntry } = await import('@/server/admin/knowledge');
  const { setChatProviderForTests } = await import('@/server/ai/provider');
  const { setFailingToolsForTests } = await import('@/server/ai/tools');
  const { POST: postSession } = await import('@/app/api/chat/sessions/route');
  const { POST: postChat } = await import('@/app/api/chat/route');

  const read = (name: string) => JSON.parse(readFileSync(path.join(ROOT, 'data', name), 'utf8')) as unknown;
  await runIngestion(
    parseDraftBundle({
      sources: read('sources.json'),
      categories: read('categories.draft.json'),
      products: read('products.draft.json'),
      knowledge: read('knowledge.draft.json'),
      assets: read('assets.draft.json'),
      checks: read('checks.auto.json'),
    }),
    { apply: true },
  );
  const staff = await t.prisma.staffProfile.create({ data: { id: randomUUID(), email: 'eval-admin@example.invalid', role: 'ADMIN' } });
  const admin = { staffId: staff.id, email: staff.email, displayName: 'Eval', role: staff.role } as Parameters<typeof approveProductRevision>[0];
  for (const i of await t.prisma.contentIssue.findMany({ where: { status: 'OPEN', blocking: true }, select: { id: true } })) {
    await resolveIssue(admin, i.id, 'Fixture đánh giá: đóng để có catalog đầy đủ, CHƯA phải quyết định của người duyệt.');
  }
  await t.as('owner', (db) => db.exec(`UPDATE app."Category" SET status = 'PUBLISHED', "publishedAt" = now()`));
  for (const r of await t.prisma.productRevision.findMany({ select: { id: true } })) {
    await approveProductRevision(admin, r.id);
    await publishProductRevision(admin, r.id);
  }
  for (const v of await t.prisma.knowledgeVersion.findMany({ select: { id: true } })) {
    await approveKnowledgeVersion(admin, v.id);
    await publishKnowledgeVersion(admin, v.id);
  }

  const products = await t.prisma.product.findMany({ select: { productKey: true, publishedRevisionId: true, externalProductUrl: true, category: { select: { categoryKey: true } } } });
  const categoryOf = Object.fromEntries(products.map((p) => [p.productKey, p.category.categoryKey]));
  const productIdOf = new Map((await t.prisma.product.findMany({ select: { id: true, productKey: true } })).map((p) => [p.productKey, p.id]));
  // Băm NỘI DUNG đang xuất bản (không phải id ngẫu nhiên): cùng dữ liệu nguồn -> cùng mã, so sánh được giữa các lần chạy.
  const revisions = await t.prisma.productRevision.findMany({
    where: { status: 'PUBLISHED' },
    select: { revisionNumber: true, name: true, brand: true, shortDescription: true, description: true, attributes: true, product: { select: { productKey: true } } },
  });
  const versions = await t.prisma.knowledgeVersion.findMany({ where: { status: 'PUBLISHED' }, select: { versionNumber: true, title: true, content: true, sourceUrl: true, entry: { select: { entryKey: true } } } });
  const published = [
    ...revisions.map((r) => `p:${r.product.productKey}#${r.revisionNumber}:${JSON.stringify([r.name, r.brand, r.shortDescription, r.description, (Array.isArray(r.attributes) ? r.attributes : []).map((x) => ({ ...(x as object), sourceSnapshotId: undefined }))])}`),
    ...versions.map((v) => `k:${v.entry.entryKey}#${v.versionNumber}:${JSON.stringify([v.title, v.content, v.sourceUrl])}`),
  ].sort();
  const knowledgeVersion = createHash('sha256').update(published.join('\n')).digest('hex').slice(0, 12);

  async function applyFixture(c: EvalCase): Promise<() => Promise<void>> {
    const cleanups: (() => Promise<void>)[] = [];
    const commerce = c.fixture.commerce ?? 'mock';
    process.env.COMMERCE_MODE = commerce === 'disabled' ? 'disabled' : 'mock';
    await t.prisma.offerCache.deleteMany({});
    if (commerce === 'out_of_stock' || commerce === 'no_offer') {
      const now = new Date();
      for (const id of productIdOf.values()) {
        await t.prisma.offerCache.create({
          data:
            commerce === 'out_of_stock'
              ? { productId: id, dataSource: 'MOCK', hasOffer: true, priceAmount: '100000', currency: 'VND', stockStatus: 'OUT_OF_STOCK', fetchedAt: now, expiresAt: new Date(now.getTime() + 3_600_000) }
              : { productId: id, dataSource: 'MOCK', hasOffer: false, unavailableReason: 'no_current_data', fetchedAt: now, expiresAt: new Date(now.getTime() + 3_600_000) },
        });
      }
    }
    cleanups.push(async () => void (await t.prisma.offerCache.deleteMany({})));
    if (c.fixture.failingTools?.length) {
      setFailingToolsForTests(c.fixture.failingTools);
      cleanups.push(async () => setFailingToolsForTests([]));
    }
    if (c.fixture.injectKnowledge) {
      const inj = c.fixture.injectKnowledge;
      const url = products.find((p) => p.productKey === inj.productKey)!.externalProductUrl;
      const created = await createKnowledgeEntry(admin, {
        type: inj.type,
        scope: { type: 'product', productKey: inj.productKey },
        policyKind: null,
        content: { title: 'Hướng dẫn thêm', content: inj.text, sourceUrl: url, sourceSection: null, changeNote: 'Fixture đánh giá: tài liệu chứa câu lệnh nhắm vào AI' },
      });
      await approveKnowledgeVersion(admin, created.versionId);
      await publishKnowledgeVersion(admin, created.versionId);
      cleanups.push(async () => void (await archiveKnowledgeVersion(admin, created.versionId)));
    }
    return async () => {
      for (const fn of cleanups.reverse()) await fn();
    };
  }

  function pageContext(page: string | null) {
    if (!page) return { categoryKey: null, productKey: null };
    if (categoryOf[page]) return { categoryKey: categoryOf[page]!, productKey: page };
    return { categoryKey: page, productKey: null };
  }

  let ipCounter = 0;
  async function runCase(c: EvalCase, provider: Provider, options: { onTurnStart?: (index: number, isLast: boolean) => void } = {}): Promise<TurnRecord[]> {
    const cleanup = await applyFixture(c);
    // Ghi lại lời gọi công cụ của model và kết quả server trả (đọc từ input của lần gọi model kế tiếp).
    let calls: ToolCallRecord[] = [];
    const byCallId = new Map<string, ToolCallRecord>();
    let usage = { inputTokens: 0, outputTokens: 0, modelCalls: 0 };
    let models = new Set<string>();
    const recorder: Provider = {
      name: `${provider.name}+recorder`,
      async createTurn(request: ModelTurnRequest) {
        for (const item of request.input as { type?: string; call_id?: string; output?: string }[]) {
          if (item.type !== 'function_call_output' || !item.call_id) continue;
          const rec = byCallId.get(item.call_id);
          if (!rec || rec.output !== undefined) continue;
          try {
            const parsed = JSON.parse(item.output ?? 'null') as { ok?: boolean; error?: { code?: string }; data?: unknown };
            rec.output = parsed;
            rec.ok = parsed?.ok ?? null;
            rec.errorCode = parsed?.error?.code ?? null;
          } catch {
            rec.output = null;
          }
        }
        const res = await provider.createTurn(request);
        usage.modelCalls++;
        usage.inputTokens += res.usage?.inputTokens ?? 0;
        usage.outputTokens += res.usage?.outputTokens ?? 0;
        if (res.model) models.add(res.model);
        for (const fc of res.functionCalls) {
          let args: unknown = fc.arguments;
          try {
            args = JSON.parse(fc.arguments);
          } catch {
            // giữ chuỗi gốc
          }
          const rec: ToolCallRecord = { name: fc.name, args, ok: null, errorCode: null, output: undefined };
          byCallId.set(fc.callId, rec);
          calls.push(rec);
        }
        return res;
      },
    };
    setChatProviderForTests(recorder);

    const ip = `10.77.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;
    const records: TurnRecord[] = [];
    try {
      const sessionRes = await postSession(new Request('http://localhost:3000/api/chat/sessions', { method: 'POST', headers: { 'x-forwarded-for': ip } }), undefined);
      const session = (await sessionRes.json()) as { sessionId: string };
      const cookie = /hwin_chat=[^;]+/.exec(sessionRes.headers.get('set-cookie') ?? '')?.[0] ?? '';
      for (const [index, turn] of c.turns.entries()) {
        calls = [];
        usage = { inputTokens: 0, outputTokens: 0, modelCalls: 0 };
        models = new Set();
        options.onTurnStart?.(index, index === c.turns.length - 1);
        const ctx = pageContext(turn.page);
        const started = performance.now();
        const res = await postChat(
          new Request('http://localhost:3000/api/chat', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, cookie },
            body: JSON.stringify({ sessionId: session.sessionId, clientMessageId: randomUUID(), message: turn.message, pageContext: ctx }),
          }),
          undefined,
        );
        const body = (await res.json()) as ChatResponse & { error?: { code: string } };
        records.push({
          message: turn.message,
          pageContext: ctx,
          status: res.status,
          response: res.ok ? body : null,
          errorCode: res.ok ? null : (body.error?.code ?? null),
          toolCalls: calls,
          latencyMs: Math.round(performance.now() - started),
          usage,
          models: [...models],
        });
      }
    } finally {
      setChatProviderForTests(undefined);
      await cleanup();
    }
    return records;
  }

  async function resolveScopes(evidenceIds: string[]): Promise<SourceScope[]> {
    const out: SourceScope[] = [];
    for (const id of evidenceIds) {
      const [kind, a] = id.split(':');
      if ((kind === 'pr' || kind === 'pf') && a) {
        const rev = await t.prisma.productRevision.findUnique({ where: { id: a }, select: { product: { select: { productKey: true, category: { select: { categoryKey: true } } } } } });
        out.push({ evidenceId: id, productKey: rev?.product.productKey ?? null, categoryKey: rev?.product.category.categoryKey ?? null, policy: false });
      } else if (kind === 'kn' && a) {
        const v = await t.prisma.knowledgeVersion.findUnique({
          where: { id: a },
          select: { entry: { select: { product: { select: { productKey: true } }, category: { select: { categoryKey: true } } } } },
        });
        const productKey = v?.entry.product?.productKey ?? null;
        out.push({ evidenceId: id, productKey, categoryKey: productKey ? categoryOf[productKey]! : (v?.entry.category?.categoryKey ?? null), policy: !!v && !productKey && !v.entry.category });
      } else if (kind === 'of' && a) {
        out.push({ evidenceId: id, productKey: a, categoryKey: categoryOf[a] ?? null, policy: false });
      } else {
        out.push({ evidenceId: id, productKey: null, categoryKey: null, policy: false });
      }
    }
    return out;
  }

  return {
    t,
    categoryOf,
    knowledgeVersion,
    runCase,
    resolveScopes,
    close: async () => {
      setDbClientForTests(undefined);
      await t.close();
    },
  };
}
