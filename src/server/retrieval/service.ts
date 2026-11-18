import 'server-only';
import type { Evidence, EvidenceScope } from '@/lib/contracts';
import { ProductAttributeSchema } from '@/lib/contracts';
import { publicProductWhere } from '../catalog/service';
import { getProductOffer } from '../commerce/offers';
import { getDb } from '../db/client';
import { normalizeSearchText } from '@/lib/search';
import { analyzeQuery, matchedTerms, NON_PRODUCT_WORDS, tokenSet, withinOneEdit } from './text';
import { cleanUntrustedText } from './untrusted';

/**
 * Truy xuất cho chatbot. MVP: dữ liệu có cấu trúc + tìm kiếm văn bản (chưa có vector database).
 *
 * - Chỉ đọc nội dung ĐANG XUẤT BẢN (publicProductWhere, publishedVersionId). Không có cache trong tiến trình:
 *   mỗi lần gọi đọc lại database, nên nội dung bị thu hồi biến mất ngay.
 * - Mỗi bằng chứng có phạm vi (một sản phẩm, hoặc chính sách chung) và mã gắn với phiên bản.
 * - Thuộc tính có cấu trúc của sản phẩm được ưu tiên trước văn bản tự do.
 * - Trùng một từ khóa KHÔNG đủ: kết quả phải phủ đủ tỉ lệ từ có nghĩa của câu hỏi.
 */
export const RETRIEVAL_LIMITS = {
  maxProducts: 5,
  maxKnowledge: 6,
  maxFacts: 30,
  maxPolicySections: 10,
  /** Số ký tự tối đa của mỗi giá trị đưa cho AI. */
  itemChars: 1200,
  /** Tỉ lệ từ mang thông tin tối thiểu một tri thức phải chứa để được coi là liên quan. */
  minCoverage: 0.6,
  /** Từ xuất hiện trong hơn tỉ lệ này số văn bản cùng phạm vi được coi là quá phổ biến, không tính là khớp. */
  commonTermRatio: 0.4,
  /** Giới hạn số dòng đọc từ database cho mỗi lần tìm (catalog MVP nhỏ). */
  scanRows: 500,
} as const;

// ---------- Mã bằng chứng ----------
// pr:<revisionId>            danh tính sản phẩm (tên) ở phiên bản đang xuất bản
// pf:<revisionId>:<field>    dữ kiện sản phẩm ở phiên bản đang xuất bản
// kn:<versionId>             tri thức ở phiên bản đang xuất bản
// of:<productKey>:<ms>       giá hiện hành, hiệu lực tới thời điểm <ms>

const productIdentityId = (revisionId: string) => `pr:${revisionId}`;
const productFactId = (revisionId: string, field: string) => `pf:${revisionId}:${field}`;
const knowledgeId = (versionId: string) => `kn:${versionId}`;
const offerId = (productKey: string, validUntil: Date) => `of:${productKey}:${validUntil.getTime()}`;

type EvidenceInput = Omit<Evidence, 'flags' | 'value'> & { value: string };

function evidence(input: EvidenceInput): Evidence {
  const clean = cleanUntrustedText(input.value, RETRIEVAL_LIMITS.itemChars);
  const flags: Evidence['flags'] = [];
  if (clean.instructionLike) flags.push('instruction_like_text');
  if (clean.truncated) flags.push('truncated');
  return { ...input, value: clean.text, label: cleanUntrustedText(input.label, 200).text, flags };
}

// ---------- Sản phẩm ----------

const productSelect = {
  id: true,
  productKey: true,
  category: { select: { categoryKey: true } },
  publishedRevision: {
    select: {
      id: true,
      revisionNumber: true,
      name: true,
      brand: true,
      shortDescription: true,
      description: true,
      attributes: true,
      searchText: true,
      sourceSnapshot: { select: { sourceKey: true, url: true, fetchedAt: true } },
    },
  },
} as const;

async function loadPublicProduct(productKey: string) {
  const row = await getDb().product.findFirst({ where: publicProductWhere({ productKey }), select: productSelect });
  return row?.publishedRevision ? { ...row, revision: row.publishedRevision } : null;
}

export type ProductMatch = {
  productKey: string;
  categoryKey: string;
  name: string;
  brand: string | null;
  version: number;
  /** all_terms: tên/thương hiệu chứa mọi từ nhận diện sản phẩm của câu hỏi. partial: chỉ một phần. */
  matchType: 'all_terms' | 'partial';
  matchedTerms: string[];
  /** Từ nhận diện sản phẩm trong câu hỏi mà sản phẩm này không có (ví dụ "hong" trong "muối hồng"). */
  unmatchedTerms: string[];
  evidenceId: string;
};

export type ProductSearchResult = { matches: ProductMatch[]; note: string; correctedTerms: Record<string, string> };

/**
 * Tìm sản phẩm theo tên và thương hiệu (có/không dấu, đồng nghĩa, sửa lỗi gõ 1 ký tự). Chỉ để XÁC ĐỊNH sản phẩm,
 * không phải bằng chứng về đặc điểm: dữ kiện phải lấy bằng getProductFacts.
 * - Chỉ tính từ nhận diện sản phẩm: bỏ từ hỏi, từ chỉ ý định ("dùng", "bếp", "giá", "ko"...).
 * - Có sản phẩm khớp đủ mọi từ thì bỏ các kết quả khớp một phần, để không trả nhầm sản phẩm na ná.
 * - Khớp một phần phải chứa từ nhận diện đầu tiên (thường là danh từ chính: "muối", "bò", "chảo").
 */
/** Các từ (chữ thường, giữ dấu) của một chuỗi. */
const accentedWords = (text: string): string[] =>
  text
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const hasDiacritics = (word: string) => normalizeSearchText(word) !== word;

/**
 * Khách gõ CÓ dấu ("nồi") thì từ đó phải khớp đúng dấu trong tên sản phẩm ("nội" ở "Cơm vàng Nội ơi" không tính),
 * nhưng chỉ lọc khi còn ít nhất một kết quả khớp đúng dấu. Gõ không dấu / viết tắt / sai chính tả: giữ nguyên.
 */
export function accentConsistent<T extends { name: string }>(query: string, items: T[], productTerms: string[]): T[] {
  // Chỉ xét từ nhận diện sản phẩm ("nồi"), không xét từ hỏi ("dùng" so với "dung tích").
  const typed = accentedWords(query).filter((w) => hasDiacritics(w) && productTerms.includes(normalizeSearchText(w)));
  if (!typed.length || items.length < 2) return items;
  const consistent = items.filter((m) => {
    const nameWords = accentedWords(m.name);
    const folded = new Set(nameWords.map(normalizeSearchText));
    // Từ có dấu mà tên có cùng dạng bỏ dấu thì phải có đúng dạng có dấu.
    return typed.every((w) => !folded.has(normalizeSearchText(w)) || nameWords.includes(w));
  });
  return consistent.length ? consistent : items;
}

/**
 * Từ có chữ số trong câu hỏi ("24cm", "300gr", "32") không dùng để tìm sản phẩm, nhưng dùng để CHỌN giữa các kết quả:
 * nếu có kết quả mà tên chứa đúng từ đó thì chỉ giữ các kết quả ấy ("chảo 24cm" -> chảo 24cm, không phải bộ 32cm).
 */
export function sizeConsistent<T extends { name: string }>(terms: string[], items: T[]): T[] {
  const sizes = terms.filter((t) => /\d/.test(t));
  if (!sizes.length || items.length < 2) return items;
  const keep = items.filter((m) => {
    const tokens = tokenSet(m.name);
    return sizes.some((t) => tokens.has(t));
  });
  return keep.length ? keep : items;
}

export async function searchProducts(input: { query: string; categoryKey: string | null; limit: number | null }): Promise<ProductSearchResult> {
  const { terms } = analyzeQuery(input.query);
  const empty = (note: string): ProductSearchResult => ({ matches: [], note, correctedTerms: {} });
  if (!terms.length) return empty('Câu hỏi không có từ khóa nhận diện sản phẩm.');

  const rows = await getDb().product.findMany({
    where: publicProductWhere(input.categoryKey ? { category: { is: { categoryKey: input.categoryKey } } } : {}),
    select: productSelect,
    take: RETRIEVAL_LIMITS.scanRows,
    orderBy: { productKey: 'asc' },
  });
  const candidates = rows.flatMap((row) => (row.publishedRevision ? [{ row, revision: row.publishedRevision, tokens: tokenSet(`${row.publishedRevision.name} ${row.publishedRevision.brand ?? ''}`) }] : []));
  const vocabulary = new Set(candidates.flatMap((c) => [...c.tokens]));

  // Từ nhận diện sản phẩm: có trong tên sản phẩm (hoặc sai 1 ký tự), hoặc không phải từ hỏi / ý định.
  const correctedTerms: Record<string, string> = {};
  const productTerms = terms.flatMap((term) => {
    if (vocabulary.has(term)) return [term];
    if (term.length >= 4 && !/\d/.test(term)) {
      const fix = [...vocabulary].find((word) => word.length >= 4 && withinOneEdit(term, word));
      if (fix) {
        correctedTerms[term] = fix;
        return [fix];
      }
    }
    if (NON_PRODUCT_WORDS.has(term) || /\d/.test(term)) return [];
    return [term];
  });
  const unique = [...new Set(productTerms)];
  if (!unique.some((t) => vocabulary.has(t))) return { ...empty('Không tìm thấy sản phẩm phù hợp trong danh mục đang bán.'), correctedTerms };
  // Từ chính = từ nhận diện đầu tiên của câu hỏi, kể cả khi không còn sản phẩm nào có từ đó (sản phẩm đã gỡ).
  const head = unique[0]!;

  const scored = candidates.flatMap(({ row, revision: r, tokens }) => {
    const matched = matchedTerms(unique, tokens);
    if (!matched.length || matched.length / unique.length < 0.5) return [];
    if (matched.length < unique.length && !matched.includes(head)) return [];
    return [
      {
        productKey: row.productKey,
        categoryKey: row.category.categoryKey,
        name: cleanUntrustedText(r.name, 200).text,
        brand: r.brand ? cleanUntrustedText(r.brand, 120).text : null,
        version: r.revisionNumber,
        matchType: matched.length === unique.length ? ('all_terms' as const) : ('partial' as const),
        matchedTerms: matched,
        unmatchedTerms: unique.filter((t) => !matched.includes(t)),
        evidenceId: productIdentityId(r.id),
      },
    ];
  });
  const exact = sizeConsistent(terms, accentConsistent(input.query, scored.filter((m) => m.matchType === 'all_terms'), unique));
  const chosen = (exact.length ? exact : sizeConsistent(terms, accentConsistent(input.query, scored, unique))).sort((a, b) => b.matchedTerms.length - a.matchedTerms.length || a.name.length - b.name.length);
  const limit = Math.min(input.limit ?? RETRIEVAL_LIMITS.maxProducts, RETRIEVAL_LIMITS.maxProducts);
  return {
    matches: chosen.slice(0, limit),
    correctedTerms,
    note: chosen.length
      ? exact.length
        ? 'Kết quả chỉ xác định sản phẩm. Dùng get_product_facts để lấy thông tin có bằng chứng.'
        : 'Chỉ khớp một phần (xem unmatchedTerms): có thể không phải sản phẩm khách hỏi. Hỏi lại khách trước khi trả lời.'
      : 'Không tìm thấy sản phẩm phù hợp trong danh mục đang bán.',
  };
}

export type ProductFactsResult =
  | { found: false; productKey: string }
  | { found: true; productKey: string; categoryKey: string; name: string; version: number; facts: Evidence[]; missingFields: string[] };


/**
 * Dữ kiện có bằng chứng của MỘT sản phẩm, ở phiên bản đang xuất bản. Không bao giờ trộn dữ liệu sản phẩm khác.
 * `fields` lọc theo trường; trường được hỏi mà không có dữ liệu nằm trong `missingFields` (AI phải nói là chưa có thông tin).
 */
export async function getProductFacts(input: { productKey: string; fields: string[] | null }): Promise<ProductFactsResult> {
  const product = await loadPublicProduct(input.productKey);
  if (!product) return { found: false, productKey: input.productKey };
  const r = product.revision;
  const scope: EvidenceScope = { type: 'product', productKey: product.productKey, categoryKey: product.category.categoryKey };

  // Nguồn của từng thuộc tính (snapshot riêng nếu có, không thì snapshot chính của phiên bản).
  const attributes = (Array.isArray(r.attributes) ? r.attributes : []).flatMap((raw) => {
    const parsed = ProductAttributeSchema.safeParse(raw);
    if (!parsed.success) return [];
    const snapshotId = typeof (raw as Record<string, unknown>).sourceSnapshotId === 'string' ? ((raw as Record<string, unknown>).sourceSnapshotId as string) : null;
    return [{ ...parsed.data, snapshotId }];
  });
  const snapshotIds = [...new Set(attributes.map((a) => a.snapshotId).filter((x): x is string => !!x))];
  const snapshots = snapshotIds.length
    ? await getDb().sourceSnapshot.findMany({ where: { id: { in: snapshotIds } }, select: { id: true, sourceKey: true, fetchedAt: true } })
    : [];
  const snapshotById = new Map(snapshots.map((s) => [s.id, s]));
  const mainSource = r.sourceSnapshot;

  const base = {
    scope,
    productKey: product.productKey,
    version: r.revisionNumber,
  };
  const identity: Evidence[] = [
    { field: 'name', label: 'Tên sản phẩm', value: r.name },
    { field: 'brand', label: 'Thương hiệu', value: r.brand },
    { field: 'short_description', label: 'Mô tả ngắn', value: r.shortDescription },
    { field: 'description', label: 'Mô tả', value: r.description },
  ].flatMap((f) =>
    f.value
      ? [
          evidence({
            ...base,
            ...f,
            value: f.value,
            evidenceId: productFactId(r.id, f.field),
            sourceId: mainSource?.sourceKey ?? null,
            sourceUrl: mainSource?.url ?? null,
            sourceFetchedAt: mainSource?.fetchedAt.toISOString() ?? null,
          }),
        ]
      : [],
  );
  const attributeFacts = attributes.map((a) => {
    const snap = (a.snapshotId && snapshotById.get(a.snapshotId)) || mainSource;
    return evidence({
      ...base,
      field: a.key,
      label: a.label,
      value: a.value,
      evidenceId: productFactId(r.id, a.key),
      sourceId: snap?.sourceKey ?? null,
      sourceUrl: a.sourceUrl,
      sourceFetchedAt: snap?.fetchedAt.toISOString() ?? null,
    });
  });

  // Thuộc tính có cấu trúc trước, mô tả tự do sau.
  let facts = [...attributeFacts, ...identity];
  const missingFields: string[] = [];
  if (input.fields?.length) {
    const wanted = new Set(input.fields);
    facts = facts.filter((f) => wanted.has(f.field) || f.field === 'name');
    for (const field of input.fields) if (!facts.some((f) => f.field === field)) missingFields.push(field);
  }
  return {
    found: true,
    productKey: product.productKey,
    categoryKey: product.category.categoryKey,
    name: cleanUntrustedText(r.name, 200).text,
    version: r.revisionNumber,
    facts: facts.slice(0, RETRIEVAL_LIMITS.maxFacts),
    missingFields,
  };
}

// ---------- Giá hiện hành ----------

export type OfferEvidenceResult = { found: false; productKey: string } | { found: true; productKey: string; status: 'available' | 'unavailable'; evidence: Evidence[] };

/** Giá và tồn kho hiện hành dưới dạng bằng chứng. Hết `expiresAt` thì bằng chứng hết hiệu lực. */
export async function getCurrentOfferEvidence(input: { productKey: string }, now: Date = new Date()): Promise<OfferEvidenceResult> {
  const product = await loadPublicProduct(input.productKey);
  if (!product) return { found: false, productKey: input.productKey };
  const offer = await getProductOffer(input.productKey, now);
  const scope: EvidenceScope = { type: 'product', productKey: product.productKey, categoryKey: product.category.categoryKey };
  const validUntil = offer.expiresAt ? new Date(offer.expiresAt) : now;
  const base = {
    scope,
    productKey: product.productKey,
    version: null,
    sourceUrl: offer.externalProductUrl,
    sourceFetchedAt: offer.fetchedAt,
    evidenceId: offerId(product.productKey, validUntil),
  };
  if (offer.status === 'unavailable') {
    return {
      found: true,
      productKey: product.productKey,
      status: 'unavailable',
      evidence: [
        evidence({
          ...base,
          sourceId: null,
          field: 'offer_unavailable',
          label: 'Không có giá hiện hành',
          value: `Không có giá hiện hành (lý do: ${offer.reason}). Dẫn khách xem giá tại trang sản phẩm trên HWIN.`,
        }),
      ],
    };
  }
  const sourceId = `commerce:${offer.dataSource}`;
  const items: Evidence[] = [
    evidence({ ...base, sourceId, field: 'price', label: 'Giá hiện hành', value: `${offer.price} ${offer.currency}` }),
    evidence({
      ...base,
      sourceId,
      field: 'stock_status',
      label: 'Tồn kho',
      value: offer.stockStatus === 'unknown' ? 'unknown (chưa xác nhận còn hàng)' : offer.stockStatus,
    }),
  ];
  if (offer.regularPrice) items.push(evidence({ ...base, sourceId, field: 'regular_price', label: 'Giá gốc', value: `${offer.regularPrice} ${offer.currency}` }));
  if (offer.dataSource === 'mock') items.push(evidence({ ...base, sourceId, field: 'data_notice', label: 'Lưu ý', value: 'Dữ liệu thử (mock), không phải giá thật.' }));
  return { found: true, productKey: product.productKey, status: 'available', evidence: items };
}

// ---------- Tri thức và chính sách ----------

export type KnowledgeSearchResult = { results: Evidence[]; notFound: boolean; note: string };

const knowledgeSelect = {
  entryKey: true,
  type: true,
  policyKind: true,
  category: { select: { categoryKey: true } },
  publishedVersion: {
    select: {
      id: true,
      versionNumber: true,
      title: true,
      content: true,
      sourceUrl: true,
      sourceSnapshot: { select: { sourceKey: true, fetchedAt: true } },
    },
  },
} as const;

/**
 * Tìm tri thức trong ĐÚNG MỘT phạm vi:
 * - productKey có giá trị: tri thức của sản phẩm đó và tri thức nhân viên gắn cho CẢ danh mục của nó,
 *   kèm thuộc tính có cấu trúc khớp ý định câu hỏi (ưu tiên trước).
 * - productKey null: chỉ tri thức chung (không gắn sản phẩm hay danh mục).
 */
export async function searchKnowledge(input: { query: string; productKey: string | null; limit: number | null }): Promise<KnowledgeSearchResult> {
  const analysis = analyzeQuery(input.query);
  const limit = Math.min(input.limit ?? RETRIEVAL_LIMITS.maxKnowledge, RETRIEVAL_LIMITS.maxKnowledge);
  const results: Evidence[] = [];

  let scope: EvidenceScope;
  let productId: string | null = null;
  let productName: string | null = null;
  if (input.productKey) {
    const product = await loadPublicProduct(input.productKey);
    if (!product) return { results: [], notFound: true, note: 'Sản phẩm không có trong danh mục đang bán.' };
    productId = product.id;
    productName = product.revision.name;
    scope = { type: 'product', productKey: product.productKey, categoryKey: product.category.categoryKey };
    // 1. Thuộc tính chính xác khớp ý định câu hỏi.
    if (analysis.fields.length) {
      const facts = await getProductFacts({ productKey: product.productKey, fields: analysis.fields });
      if (facts.found) results.push(...facts.facts.filter((f) => analysis.fields.includes(f.field)));
    }
  } else {
    scope = { type: 'policy', policyKind: 'general' };
  }

  // 2. Tri thức văn bản trong phạm vi.
  if (analysis.terms.length) {
    const entries = await getDb().knowledgeEntry.findMany({
      where: {
        publishedVersionId: { not: null },
        ...(productId && scope.type === 'product'
          ? { OR: [{ productId }, { category: { categoryKey: scope.categoryKey, status: 'PUBLISHED' } }] }
          : { productId: null, categoryId: null }),
      },
      select: knowledgeSelect,
      take: RETRIEVAL_LIMITS.scanRows,
    });
    const docs = entries.flatMap((e) => (e.publishedVersion ? [{ e, v: e.publishedVersion, title: tokenSet(e.publishedVersion.title), body: tokenSet(`${e.publishedVersion.title} ${e.publishedVersion.content}`) }] : []));

    // Từ mang thông tin: bỏ tên sản phẩm (có mặt trong mọi tri thức của chính nó) và từ quá phổ biến trong phạm vi.
    const nameTokens = scope.type === 'product' ? tokenSet(`${productName ?? ''} ${scope.productKey.replace(/-/g, ' ')}`) : new Set<string>();
    const informative = analysis.terms.filter((term) => {
      if (nameTokens.has(term)) return false;
      if (docs.length < 5) return true;
      const df = docs.filter((d) => d.body.has(term)).length;
      return df / docs.length <= RETRIEVAL_LIMITS.commonTermRatio;
    });

    const scored = docs.flatMap(({ e, v, title, body }) => {
      const matched = matchedTerms(informative, body);
      const coverage = informative.length ? matched.length / informative.length : 0;
      const intent = analysis.knowledgeTypes.includes(e.type);
      // Không đủ phủ thì không coi là bằng chứng, trừ khi đúng loại tri thức được hỏi trong phạm vi một sản phẩm.
      if (coverage < RETRIEVAL_LIMITS.minCoverage && !(intent && productId)) return [];
      return [{ e, v, score: matched.length + matchedTerms(informative, title).length + (intent ? 2 : 0) }];
    });
    scored.sort((a, b) => b.score - a.score);
    for (const { e, v } of scored) {
      results.push(
        evidence({
          evidenceId: knowledgeId(v.id),
          sourceId: v.sourceSnapshot?.sourceKey ?? null,
          scope: e.category ? { type: 'category', categoryKey: e.category.categoryKey } : productId ? scope : { type: 'policy', policyKind: e.policyKind ?? 'general' },
          // Tri thức của danh mục không phải thông tin riêng của sản phẩm: không gắn productKey.
          productKey: scope.type === 'product' && !e.category ? scope.productKey : null,
          field: e.type.toLowerCase(),
          label: v.title,
          value: v.content,
          version: v.versionNumber,
          sourceUrl: v.sourceUrl,
          sourceFetchedAt: v.sourceSnapshot?.fetchedAt.toISOString() ?? null,
        }),
      );
    }
  }

  const unique = [...new Map(results.map((r) => [r.evidenceId, r])).values()].slice(0, limit);
  return {
    results: unique,
    notFound: unique.length === 0,
    note: unique.length
      ? 'Chỉ dùng thông tin trong results. Không suy rộng sang sản phẩm khác.'
      : 'Không có bằng chứng phù hợp. Trả lời rằng chưa có thông tin và mời khách liên hệ HWIN.',
  };
}

export type PolicyResult = { found: boolean; kind: string; sections: Evidence[]; availableKinds: string[] };

/** Toàn bộ mục (đã xuất bản) của một loại chính sách chung, ví dụ "shipping". */
export async function getPolicy(input: { kind: string }): Promise<PolicyResult> {
  const rows = await getDb().knowledgeEntry.findMany({
    where: { productId: null, categoryId: null, type: { in: ['POLICY', 'FAQ'] }, publishedVersionId: { not: null } },
    select: knowledgeSelect,
    orderBy: [{ sortOrder: 'asc' }, { entryKey: 'asc' }],
    take: RETRIEVAL_LIMITS.scanRows,
  });
  const availableKinds = [...new Set(rows.map((r) => r.policyKind).filter((k): k is string => !!k))].sort();
  const sections = rows
    .filter((r) => r.policyKind === input.kind && r.publishedVersion)
    .slice(0, RETRIEVAL_LIMITS.maxPolicySections)
    .map((r) => {
      const v = r.publishedVersion!;
      return evidence({
        evidenceId: knowledgeId(v.id),
        sourceId: v.sourceSnapshot?.sourceKey ?? null,
        scope: { type: 'policy', policyKind: input.kind },
        productKey: null,
        field: r.type.toLowerCase(),
        label: v.title,
        value: v.content,
        version: v.versionNumber,
        sourceUrl: v.sourceUrl,
        sourceFetchedAt: v.sourceSnapshot?.fetchedAt.toISOString() ?? null,
      });
    });
  return { found: sections.length > 0, kind: input.kind, sections, availableKinds };
}

// ---------- Kiểm tra bằng chứng còn hiệu lực ----------

/**
 * Trả về các evidenceId KHÔNG còn hiệu lực: phiên bản đã bị thay, bị thu hồi, sản phẩm bị gỡ, hoặc giá đã hết hạn.
 * Dùng trước khi đưa lịch sử chat cũ vào ngữ cảnh, để phiên chat không tiếp tục dùng nội dung đã thu hồi.
 */
export async function findRevokedEvidence(evidenceIds: string[], now: Date = new Date()): Promise<Set<string>> {
  const revoked = new Set<string>();
  const revisionIds = new Map<string, string[]>();
  const versionIds = new Map<string, string[]>();
  const offerKeys = new Map<string, string[]>();
  const UUID = /^[0-9a-f-]{36}$/i;

  for (const id of new Set(evidenceIds)) {
    const [kind, a, b] = id.split(':');
    if ((kind === 'pr' || kind === 'pf') && a && UUID.test(a)) revisionIds.set(a, [...(revisionIds.get(a) ?? []), id]);
    else if (kind === 'kn' && a && UUID.test(a)) versionIds.set(a, [...(versionIds.get(a) ?? []), id]);
    else if (kind === 'of' && a && b && Number(b) > now.getTime()) offerKeys.set(a, [...(offerKeys.get(a) ?? []), id]);
    else revoked.add(id); // định dạng lạ hoặc giá đã hết hạn
  }

  const db = getDb();
  if (revisionIds.size) {
    const live = await db.product.findMany({ where: publicProductWhere({ publishedRevisionId: { in: [...revisionIds.keys()] } }), select: { publishedRevisionId: true } });
    const liveSet = new Set(live.map((p) => p.publishedRevisionId));
    for (const [rev, ids] of revisionIds) if (!liveSet.has(rev)) ids.forEach((i) => revoked.add(i));
  }
  if (versionIds.size) {
    const entries = await db.knowledgeEntry.findMany({
      where: { publishedVersionId: { in: [...versionIds.keys()] } },
      select: { publishedVersionId: true, productId: true, category: { select: { status: true } } },
    });
    const productIds = entries.map((e) => e.productId).filter((x): x is string => !!x);
    const liveProducts = productIds.length
      ? new Set((await db.product.findMany({ where: publicProductWhere({ id: { in: productIds } }), select: { id: true } })).map((p) => p.id))
      : new Set<string>();
    // Tri thức danh mục chỉ còn hiệu lực khi danh mục còn xuất bản.
    const live = (e: (typeof entries)[number]) => (e.productId ? liveProducts.has(e.productId) : e.category ? e.category.status === 'PUBLISHED' : true);
    const liveSet = new Set(entries.filter(live).map((e) => e.publishedVersionId));
    for (const [ver, ids] of versionIds) if (!liveSet.has(ver)) ids.forEach((i) => revoked.add(i));
  }
  if (offerKeys.size) {
    const live = await db.product.findMany({ where: publicProductWhere({ productKey: { in: [...offerKeys.keys()] } }), select: { productKey: true } });
    const liveSet = new Set(live.map((p) => p.productKey));
    for (const [key, ids] of offerKeys) if (!liveSet.has(key)) ids.forEach((i) => revoked.add(i));
  }
  return revoked;
}
