import 'server-only';
import { randomUUID } from 'node:crypto';
import { ChatResponseSchema, HttpsUrlSchema, type ChatCitation, type ChatRequest, type ChatResponse, type ProductOffer } from '@/lib/contracts';
import { getChatProvider, ModelProviderError, type ModelUsage } from '../ai/provider';
import { executeTool, getToolDefinitions, type ToolResult } from '../ai/tools';
import { getProductSummary } from '../catalog/service';
import { getProductOffer } from '../commerce/offers';
import { getEnv } from '../config/env';
import { assertFeature } from '../config/features';
import { getDb } from '../db/client';
import { AppError } from '../errors';
import { findRevokedEvidence } from '../retrieval/service';
import { addUsage, consumeUsage, getUsage } from '../usage/limits';
import { buildModelHistory } from './context';
import { FALLBACK_ANSWERS, groundAnswerText, groundOutput, type EvidenceRef, type Grounded, type TurnFacts } from './grounding';
import { parseMemory, updateMemory } from './memory';
import { MODEL_OUTPUT_FORMAT, parseModelOutput, type ModelOutput } from './output';
import { publicProductNames, resolvePageContext } from './page-context';
import { buildContextNote } from './prompt';
import { buildCorePrompt, buildSystemPrompt, PROMPT_VERSION } from './prompts/system';
import { requireChatSession, type OwnedChatSession } from './sessions';
import { beginChatTurn, claimChatTurn, completeChatTurn, failChatTurn, type TurnUsage } from './turns';

/**
 * Điều phối một lượt chat. Response JSON hoàn chỉnh, chỉ trả sau khi đã kiểm tra (không stream).
 *
 *  1. Xác minh quyền sở hữu phiên (cookie), idempotency, hạn mức.
 *  2. Nhận lượt (PROCESSING) bằng thao tác ngắn; không transaction nào giữ mở trong lúc gọi AI.
 *  3. Nạp ngữ cảnh tối thiểu: trang đang xem (đã kiểm tra), memory phiên, lịch sử gần (đã lọc nội dung thu hồi).
 *  4. Vòng model <-> công cụ chỉ đọc, giới hạn số vòng, số lần gọi, token, tổng thời gian; không tự đổi model.
 *  5. Kiểm tra output (schema, sửa tối đa N lần rồi dự phòng), đối chiếu nguồn, giá, tồn kho, URL, hành động.
 *  6. Kiểm tra nguồn chưa bị thu hồi, dựng thẻ sản phẩm / thẻ giá từ catalog và commerce adapter.
 *  7. Lưu kết quả + memory + thống kê sử dụng; log không chứa nội dung hội thoại.
 */

export type ChatCallContext = { visitorToken: string | null; subjectHash: string; requestId: string };

const TOKEN_WINDOW_SECONDS = 24 * 60 * 60;

class ChatTimeoutError extends Error {
  constructor() {
    super('Hết thời gian xử lý lượt chat');
    this.name = 'ChatTimeoutError';
  }
}

function fallbackOutput(kind: keyof typeof FALLBACK_ANSWERS & ModelOutput['kind']): ModelOutput {
  return {
    kind,
    answer: FALLBACK_ANSWERS[kind],
    focusProductKey: null,
    mentionedProductKeys: [],
    citedEvidenceIds: [],
    productCardKeys: [],
    offerProductKeys: [],
    suggestedActions: [],
    memory: { needs: [], preferences: [], budget: null },
  };
}

const kindOfEvidence = (id: string, policy: boolean): EvidenceRef['kind'] =>
  id.startsWith('of:') ? 'offer' : id.startsWith('kn:') ? (policy ? 'policy' : 'knowledge') : 'product';

/** Thu bằng chứng và productKey từ kết quả công cụ (đã được kiểm tra bởi registry). */
function collectFacts(result: ToolResult, facts: TurnFacts): void {
  if (!result.ok) return;
  const topName =
    result.tool === 'get_product_facts' && typeof (result.data as { name?: unknown })?.name === 'string'
      ? ((result.data as { name: string }).name.trim() || null)
      : null;
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node !== 'object' || node === null) return;
    const o = node as Record<string, unknown>;
    if (typeof o.productKey === 'string') facts.allowedProductKeys.add(o.productKey);
    if (typeof o.evidenceId === 'string') {
      const scope = o.scope as { type?: string } | undefined;
      const rawLabel = typeof o.label === 'string' ? o.label : typeof o.name === 'string' ? o.name : String(o.field ?? '');
      const label = topName && rawLabel && !rawLabel.includes(topName) ? `${topName} · ${rawLabel}` : rawLabel;
      facts.evidence.set(o.evidenceId, {
        evidenceId: o.evidenceId,
        sourceId: typeof o.sourceId === 'string' ? o.sourceId : o.evidenceId.startsWith('pr:') ? `product:${String(o.productKey)}` : null,
        label,
        sourceUrl: typeof o.sourceUrl === 'string' ? o.sourceUrl : null,
        productKey: typeof o.productKey === 'string' ? o.productKey : null,
        kind: kindOfEvidence(o.evidenceId, scope?.type === 'policy'),
        field: typeof o.field === 'string' ? o.field : 'identity',
        value: typeof o.value === 'string' ? o.value : typeof o.name === 'string' ? o.name : '',
        untrusted: Array.isArray(o.flags) && o.flags.includes('instruction_like_text'),
      });
    }
    Object.values(o).forEach(visit);
  };
  visit(result.data);
}

type ModelRun = { output: ModelOutput; facts: TurnFacts; usage: ModelUsage & { modelCalls: number; toolCalls: number; toolErrors: number }; notes: string[] };

async function runModel(params: {
  instructions: string;
  input: unknown[];
  facts: TurnFacts;
  now: Date;
}): Promise<ModelRun> {
  const env = getEnv();
  const limits = env.chatLimits;
  const provider = getChatProvider();
  const tools = getToolDefinitions();
  const usage = { inputTokens: 0, outputTokens: 0, modelCalls: 0, toolCalls: 0, toolErrors: 0 };
  const notes: string[] = [];
  const input = [...params.input];
  const deadline = Date.now() + limits.timeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new ChatTimeoutError()), limits.timeoutMs);
  const maxModelCalls = limits.maxToolRounds + limits.repairAttempts + 1;
  let toolRounds = 0;
  let repairsLeft = limits.repairAttempts;
  let forceNoTools = false;

  try {
    while (usage.modelCalls < maxModelCalls) {
      if (Date.now() > deadline) throw new ChatTimeoutError();
      const toolChoice = forceNoTools || toolRounds >= limits.maxToolRounds || usage.toolCalls >= limits.maxToolCalls ? 'none' : 'auto';
      const result = await provider.createTurn({
        model: env.openaiChatModel!,
        instructions: params.instructions,
        input,
        tools,
        toolChoice,
        outputSchema: MODEL_OUTPUT_FORMAT,
        maxOutputTokens: limits.maxOutputTokens,
        signal: controller.signal,
      });
      usage.modelCalls++;
      usage.inputTokens += result.usage?.inputTokens ?? 0;
      usage.outputTokens += result.usage?.outputTokens ?? 0;

      if (result.functionCalls.length && toolChoice === 'auto') {
        toolRounds++;
        input.push(...result.outputItems);
        for (const call of result.functionCalls) {
          if (Date.now() > deadline) throw new ChatTimeoutError();
          let output: ToolResult;
          if (usage.toolCalls >= limits.maxToolCalls) {
            output = { ok: false, tool: call.name, error: { code: 'TOOL_FAILED', message: 'Đã hết lượt gọi công cụ; hãy trả lời với bằng chứng đã có.' } };
            notes.push('tool_limit');
            usage.toolErrors++;
          } else {
            usage.toolCalls++;
            output = await executeTool(call.name, call.arguments);
            collectFacts(output, params.facts);
            if (!output.ok) {
              notes.push(`tool_error:${output.error.code}`);
              usage.toolErrors++;
            }
            // Giữ ProductOffer có cấu trúc để đối chiếu giá và dựng thẻ giá (đọc lại từ bộ đệm, không gọi thêm WooCommerce).
            if (output.ok && output.tool === 'get_current_offer') {
              const key = (output.data as { productKey?: string; found?: boolean }).productKey;
              if (key && (output.data as { found?: boolean }).found) {
                params.facts.offers.set(key, await getProductOffer(key, params.now));
              }
            }
          }
          input.push({ type: 'function_call_output', call_id: call.callId, output: JSON.stringify(output) });
        }
        continue;
      }

      if (result.refusal) {
        notes.push('refusal');
        return { output: fallbackOutput('out_of_scope'), facts: params.facts, usage, notes };
      }
      const parsed = result.functionCalls.length
        ? ({ ok: false, problems: 'Không được gọi thêm công cụ.' } as const)
        : parseModelOutput(result.incompleteReason ? null : result.outputText);
      if (parsed.ok) return { output: parsed.output, facts: params.facts, usage, notes };

      notes.push(result.incompleteReason ? `incomplete:${result.incompleteReason}` : 'schema_invalid');
      if (repairsLeft <= 0) break;
      repairsLeft--;
      forceNoTools = true;
      input.push(...result.outputItems.filter((i) => (i as { type?: string }).type !== 'function_call'));
      input.push({
        role: 'developer',
        content: `Output trước không hợp lệ (${parsed.problems}). Trả lại DUY NHẤT một JSON đúng schema, không gọi công cụ.`,
      });
    }
    notes.push('fallback_after_invalid_output');
    return { output: fallbackOutput('insufficient_data'), facts: params.facts, usage, notes };
  } catch (error) {
    if (controller.signal.aborted || error instanceof ChatTimeoutError) throw Object.assign(new ChatTimeoutError(), { usage });
    throw Object.assign(error as Error, { usage });
  } finally {
    clearTimeout(timer);
  }
}

/** Dựng nguồn hiển thị từ bằng chứng. URL do server lấy từ bản ghi, không từ model. */
function buildSources(ids: string[], facts: TurnFacts) {
  return ids.flatMap((id) => {
    const ref = facts.evidence.get(id);
    if (!ref) return [];
    const url = ref.sourceUrl && HttpsUrlSchema.safeParse(ref.sourceUrl).success ? ref.sourceUrl : null;
    return [{ evidenceId: id, sourceId: ref.sourceId, label: ref.label.slice(0, 200), url }];
  });
}

async function buildCards(grounded: Grounded, facts: TurnFacts) {
  const cardKeys = [...grounded.productCardKeys];
  if (cardKeys.length === 0 && grounded.kind === 'answer') {
    const citedProductKeys = grounded.citedEvidenceIds
      .map((id) => facts.evidence.get(id)?.productKey ?? null)
      .filter((k): k is string => !!k && facts.allowedProductKeys.has(k));
    const candidates = [
      ...(grounded.focusProductKey ? [grounded.focusProductKey] : []),
      ...grounded.mentionedProductKeys,
      ...citedProductKeys,
    ];
    for (const k of candidates) {
      if (!cardKeys.includes(k) && cardKeys.length < 2) cardKeys.push(k);
    }
  }
  const productCards = (await Promise.all(cardKeys.map((k) => getProductSummary(k)))).filter((c) => c !== null);
  const offerCards = grounded.offerProductKeys.flatMap((k) => (facts.offers.get(k) ? [facts.offers.get(k)!] : []));
  return { productCards, offerCards };
}

/** Lượt đã xong mà khách gửi lại: trả response đã lưu, không gọi AI; kiểm tra lại thu hồi và làm mới thẻ giá. */
async function replay(stored: unknown, requestId: string, now: Date): Promise<ChatResponse> {
  const parsed = ChatResponseSchema.safeParse(stored);
  if (!parsed.success) throw new AppError('INTERNAL_ERROR', 'Không đọc được kết quả đã lưu.');
  const response = { ...parsed.data, requestId };
  const revoked = await findRevokedEvidence(response.sourceIds, now);
  if (response.sourceIds.some((id) => revoked.has(id))) {
    return {
      ...response,
      kind: 'insufficient_data',
      answer: FALLBACK_ANSWERS.revoked,
      sourceIds: [],
      sources: [],
      offerCards: [],
      suggestedActions: [{ type: 'open_lead_form', productKey: null }],
    };
  }
  // Giá có thể đã đổi: lấy lại từ commerce adapter và đối chiếu lại phần văn bản.
  const offerCards = (
    await Promise.all(response.offerCards.map((o) => getProductOffer(o.productKey, now).catch(() => null)))
  ).filter((o): o is ProductOffer => o !== null);
  const productCards = (await Promise.all(response.productCards.map((c) => getProductSummary(c.productKey)))).filter((c) => c !== null);
  const text = groundAnswerText(response.answer, offerCards);
  return { ...response, answer: text.text || FALLBACK_ANSWERS.insufficient_data, offerCards, productCards };
}

function logTurn(fields: Record<string, unknown>): void {
  // Chỉ thống kê; không ghi nội dung hội thoại hay thông tin khách.
  console.info(JSON.stringify({ event: 'chat.turn', ...fields }));
}

/** Khóa đếm dùng chung cho ngân sách toàn hệ thống (cột subjectHash dài 64 ký tự). */
const GLOBAL_SUBJECT = 'global'.padEnd(64, '0');

export async function sendChatMessage(request: ChatRequest, context: ChatCallContext, now: Date = new Date()): Promise<ChatResponse> {
  const env = getEnv();
  assertFeature('chat', env);
  const limits = env.chatLimits;
  const session = await requireChatSession(request.sessionId, context.visitorToken, now);

  const turn = await beginChatTurn(session, request.clientMessageId, request.message, now);
  if (!turn.sameRequest) throw new AppError('CONFLICT', 'clientMessageId này đã được dùng cho một tin nhắn khác.');
  if (turn.status === 'COMPLETED' && turn.response) return replay(turn.response, context.requestId, now);

  await consumeUsage('chat.message.session', session.id, now);
  await consumeUsage('chat.message.ip', context.subjectHash, now);
  // Trần chi phí toàn hệ thống: vượt thì chat tạm ngưng (khách được mời để lại yêu cầu tư vấn), không gọi AI.
  const globalUsage = await getUsage('chat.tokens.global', GLOBAL_SUBJECT, TOKEN_WINDOW_SECONDS, now);
  if (globalUsage.count >= limits.globalDailyTokens) {
    console.warn(JSON.stringify({ event: 'ops.alert', code: 'chat_global_budget_exceeded', requestId: context.requestId, used: globalUsage.count, limit: limits.globalDailyTokens }));
    throw new AppError('FEATURE_UNAVAILABLE', 'Trợ lý tư vấn tạm ngưng. Bạn có thể để lại yêu cầu tư vấn.', { feature: 'chat', logDetail: 'vượt CHAT_GLOBAL_DAILY_TOKENS' });
  }
  const tokenUsage = await getUsage('chat.tokens.session', session.id, TOKEN_WINDOW_SECONDS, now);
  if (tokenUsage.count >= limits.sessionDailyTokens) {
    throw new AppError('RATE_LIMITED', 'Phiên chat đã dùng hết hạn mức hôm nay. Vui lòng thử lại sau.', {
      retryAfterSeconds: Math.max(1, Math.ceil((tokenUsage.expiresAt.getTime() - now.getTime()) / 1000)),
    });
  }

  const staleBefore = new Date(now.getTime() - limits.timeoutMs - 30_000);
  if (!(await claimChatTurn(session, turn.turnId, now, staleBefore))) {
    throw new AppError('CONFLICT', 'Tin nhắn này đang được xử lý. Vui lòng đợi.', { retryAfterSeconds: 3 });
  }

  const started = Date.now();
  const usageOf = (u?: Partial<ModelRun['usage']>): TurnUsage => ({
    model: env.openaiChatModel ?? null,
    promptVersion: env.aiProvider === 'groq' ? buildCorePrompt().version : PROMPT_VERSION,
    inputTokens: u?.inputTokens ?? null,
    outputTokens: u?.outputTokens ?? null,
    latencyMs: Date.now() - started,
    modelCalls: u?.modelCalls ?? 0,
    toolCalls: u?.toolCalls ?? 0,
    toolErrors: u?.toolErrors ?? 0,
  });

  try {
    const { response, usage, notes, promptVersion } = await processTurn(session, request, turn.redactedMessage, turn.turnId, context, now, started);
    const turnUsage = usageOf(usage);
    await addUsage('chat.tokens.session', session.id, usage.inputTokens + usage.outputTokens, TOKEN_WINDOW_SECONDS, now);
    await addUsage('chat.tokens.global', GLOBAL_SUBJECT, usage.inputTokens + usage.outputTokens, TOKEN_WINDOW_SECONDS, now);
    logTurn({ requestId: context.requestId, turnId: turn.turnId, status: 'completed', kind: response.kind, promptVersion, ...turnUsage, notes });
    return response;
  } catch (error) {
    const usage = (error as { usage?: ModelRun['usage'] }).usage;
    const turnUsage = usageOf(usage);
    const code = error instanceof ChatTimeoutError ? 'timeout' : error instanceof ModelProviderError ? `provider_${error.status ?? 'error'}` : 'internal';
    await failChatTurn(session, turn.turnId, code, turnUsage);
    if (usage) await addUsage('chat.tokens.session', session.id, usage.inputTokens + usage.outputTokens, TOKEN_WINDOW_SECONDS, now);
    logTurn({ requestId: context.requestId, turnId: turn.turnId, status: 'failed', errorCode: code, promptVersion: PROMPT_VERSION, ...turnUsage });
    if (error instanceof ChatTimeoutError) throw new AppError('UPSTREAM_ERROR', 'Trợ lý phản hồi quá lâu. Bạn vui lòng gửi lại tin nhắn.', { logDetail: 'timeout' });
    if (error instanceof ModelProviderError) throw new AppError('UPSTREAM_ERROR', 'Trợ lý tạm thời không phản hồi. Bạn vui lòng thử lại sau.', { logDetail: error.message });
    throw error;
  }
}

async function processTurn(
  session: OwnedChatSession,
  request: ChatRequest,
  userMessage: string,
  turnId: string,
  context: ChatCallContext,
  now: Date,
  startedMs: number,
) {
  const env = getEnv();
  // Ngữ cảnh tối thiểu, đã kiểm tra.
  const sessionRow = await getDb().chatSession.findUniqueOrThrow({ where: { id: session.id }, select: { memory: true } });
  const memory = parseMemory(sessionRow.memory);
  const page = await resolvePageContext(request.pageContext);
  const recent = await publicProductNames(memory.recentProductKeys);
  const memoryInView = { ...memory, recentProductKeys: recent.map((r) => r.productKey), currentProductKey: recent.some((r) => r.productKey === memory.currentProductKey) ? memory.currentProductKey : null };
  const history = await buildModelHistory(session, { maxChars: env.chatLimits.historyChars, excludeTurnId: turnId, now });

  const facts: TurnFacts = {
    evidence: new Map(),
    offers: new Map(),
    allowedProductKeys: new Set([...(page.product ? [page.product.productKey] : []), ...memoryInView.recentProductKeys]),
  };
  const input: unknown[] = [
    { role: 'developer', content: buildContextNote({ pageProduct: page.product, pageCategoryKey: page.categoryKey, memory: memoryInView, recentProducts: recent, message: userMessage }) },
    ...history.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: userMessage },
  ];

  // Groq (gói miễn phí giới hạn ~8.000 token/phút): chỉ dùng phần chỉ dẫn cốt lõi, không kèm hội thoại mẫu.
  // Phiên bản ghi kèm hậu tố "+core" để truy vết khi so sánh chất lượng.
  const prompt = getEnv().aiProvider === 'groq' ? buildCorePrompt() : buildSystemPrompt();
  const run = await runModel({ instructions: prompt.text, input, facts, now });
  let grounded = groundOutput(run.output, run.facts, { isFollowUp: history.some((m) => m.role === 'assistant') });

  // Nguồn có thể bị thu hồi trong lúc gọi AI: kiểm tra lại ngay trước khi trả.
  const revoked = await findRevokedEvidence(grounded.citedEvidenceIds, new Date());
  if (grounded.citedEvidenceIds.some((id) => revoked.has(id))) {
    grounded = { ...grounded, kind: 'insufficient_data', answer: FALLBACK_ANSWERS.revoked, citedEvidenceIds: [], offerProductKeys: [], corrections: [...grounded.corrections, 'revoked_during_turn'], suggestedActions: [{ type: 'open_lead_form', productKey: null }] };
  }

  const { productCards, offerCards } = await buildCards(grounded, run.facts);
  const sources = buildSources(grounded.citedEvidenceIds, run.facts);
  const messageId = randomUUID();
  const response: ChatResponse = ChatResponseSchema.parse({
    sessionId: session.id,
    clientMessageId: request.clientMessageId,
    messageId,
    kind: grounded.kind,
    answer: grounded.answer,
    sourceIds: grounded.citedEvidenceIds,
    sources,
    productCards,
    offerCards,
    suggestedActions: grounded.suggestedActions,
    requestId: context.requestId,
    createdAt: new Date().toISOString(),
  });

  const nextMemory = updateMemory({
    memory: memoryInView,
    modelMemory: run.output.memory,
    userMessage,
    focusProductKey: grounded.focusProductKey,
    mentionedProductKeys: grounded.mentionedProductKeys,
  });
  const citations: ChatCitation[] = sources.map((s) => ({ kind: run.facts.evidence.get(s.evidenceId)!.kind, title: s.label, url: s.url, evidenceId: s.evidenceId }));
  await completeChatTurn(session, turnId, {
    messageId,
    answer: response.answer,
    citations,
    response,
    usage: {
      model: env.openaiChatModel ?? null,
      inputTokens: run.usage.inputTokens,
      outputTokens: run.usage.outputTokens,
      latencyMs: Date.now() - startedMs,
      promptVersion: prompt.version,
      modelCalls: run.usage.modelCalls,
      toolCalls: run.usage.toolCalls,
    },
    memory: nextMemory.memory,
  });
  return { response, promptVersion: prompt.version, usage: run.usage, notes: [...run.notes, ...grounded.corrections, ...(nextMemory.rejected ? ['memory_rejected'] : []), ...page.ignored.map((f) => `page_${f}_ignored`)] };
}
