import type { KnowledgeType, ProductType } from '@/generated/prisma/enums';
import { isAllowedImageUrl, isAllowedPurchaseUrl } from '@/lib/allowlist';
import { normalizeSearchText } from '@/lib/search';
import { ATTRIBUTE_KEYS } from '../catalog/attributes';
import { looksLikeInstruction } from '../retrieval/untrusted';
import type { DraftBundle } from './input';

/**
 * Kế hoạch nhập: chuyển dữ liệu nháp thành bản ghi mong muốn. Hàm thuần, không đụng database.
 * Không tự giải quyết mâu thuẫn: thuộc tính có nhiều giá trị khác nhau bị loại và ghi vào báo cáo cho người duyệt.
 */

/** Danh mục nguồn -> loại sản phẩm. Danh mục mới phải được thêm ở đây (có chủ đích), không suy đoán. */
export const CATEGORY_PRODUCT_TYPES: Record<string, ProductType> = { 'gia-dung': 'HOUSEWARE', food: 'FOOD' };

/** Tên loại chính sách: đường dẫn phát hiện được -> tên ngắn ổn định. */
const POLICY_KIND_ALIASES: Record<string, string> = { 'discovered:chinh-sach-kiem-tra-hang-hoa': 'inspection' };

const KNOWLEDGE_TYPES: Record<DraftBundle['knowledge'][number]['type'], KnowledgeType> = {
  usage: 'USAGE',
  storage: 'STORAGE',
  shelf_life: 'SHELF_LIFE',
  faq: 'FAQ',
  warning: 'WARNING',
  policy: 'POLICY',
};

/** Trường nháp không nhập làm thuộc tính, kèm lý do. */
const NOT_IMPORTED: Record<string, string> = {
  name: 'dùng làm tên sản phẩm',
  brand: 'dùng làm thương hiệu',
  category_meta: 'danh mục nguồn, không phải thuộc tính',
  brand_taxonomy_term: 'ô "Thương hiệu" của WooCommerce chứa tên quốc gia, không phải thương hiệu (DATA_ISSUES mục 6)',
  other: 'dòng không có nhãn rõ ràng',
};

/** Thuộc tính chỉ có một giá trị đúng; nhiều giá trị khác nhau là mâu thuẫn. Thuộc tính khác (cách dùng, bảo quản) được nối các dòng. */
const SINGLE_VALUE_KEYS = new Set(['brand_country', 'origin', 'manufacturing_place', 'product_line', 'size', 'material', 'base_construction', 'color', 'net_weight', 'packaging', 'capacity', 'shelf_life', 'warranty']);

export type PlannedAttribute = { key: string; label: string; value: string; sourceUrl: string; sourceKey: string; quote?: string };
export type PlannedImage = { url: string; alt: string | null; width: number | null; height: number | null; sourceUrl: string };
export type Exclusion = { field: string; reason: string; values?: string[] };
export type Flag = { field: string; flag: 'instruction_like_text' };

/**
 * Cờ dữ liệu cần người kiểm tra (thành ContentIssue khi nhập). Mã ổn định: nhập lại không tạo trùng,
 * cờ đã được đóng không bị mở lại.
 */
export type PlannedIssue = {
  code: string;
  kind: 'MISSING' | 'CONFLICT' | 'NEEDS_VERIFICATION' | 'SUSPICIOUS_TEXT';
  field: string;
  detail: string;
  evidence: { section?: string; value?: string; quote?: string }[];
};

/** Loại kiểm tra trong checks.auto.json -> loại cờ. Loại lạ được coi là cần xác minh (chặn), không bỏ qua. */
const CHECK_KINDS: Record<string, PlannedIssue['kind']> = {
  missing: 'MISSING',
  unit_mismatch: 'CONFLICT',
  price_variant_ambiguity: 'CONFLICT',
  conflict: 'CONFLICT',
  needs_verification: 'NEEDS_VERIFICATION',
};

function issuesFrom(excluded: Exclusion[], flags: Flag[], checks: DraftBundle['checks']): PlannedIssue[] {
  return [
    ...excluded
      .filter((e) => e.values && e.values.length > 1)
      .map((e): PlannedIssue => ({
        code: `excluded:${e.field}`,
        kind: 'CONFLICT',
        field: e.field,
        detail: `Nguồn có nhiều giá trị khác nhau (${e.values!.join(' | ').slice(0, 500)}); thuộc tính chưa được nhập. Cần chọn giá trị đúng hoặc ghi rõ lý do.`,
        evidence: e.values!.slice(0, 10).map((value) => ({ value: value.slice(0, 2000) })),
      })),
    ...flags.map((f): PlannedIssue => ({
      code: `flag:${f.field}`,
      kind: 'SUSPICIOUS_TEXT',
      field: f.field,
      detail: 'Nội dung có câu giống chỉ dẫn cho AI. Kiểm tra trước khi xuất bản; chatbot luôn coi đây là dữ liệu.',
      evidence: [],
    })),
    ...checks.map((c): PlannedIssue => ({
      code: `auto:${c.id}`,
      kind: CHECK_KINDS[c.type] ?? 'NEEDS_VERIFICATION',
      field: c.field,
      detail: c.detail,
      evidence: (c.evidence ?? []).slice(0, 10).map((e) => ({
        ...(e.section ? { section: e.section.slice(0, 200) } : {}),
        ...(e.value ? { value: e.value.slice(0, 2000) } : {}),
        ...(e.quote ? { quote: e.quote.slice(0, 2000) } : {}),
      })),
    })),
  ];
}

export type PlannedProduct = {
  productKey: string;
  slug: string;
  categoryKey: string;
  externalProductUrl: string;
  sourceKey: string;
  content: {
    name: string;
    brand: string | null;
    shortDescription: string | null;
    description: string | null;
    attributes: PlannedAttribute[];
    images: PlannedImage[];
  };
  excluded: Exclusion[];
  flags: Flag[];
  issues: PlannedIssue[];
};

export type PlannedKnowledge = {
  entryKey: string;
  type: KnowledgeType;
  productKey: string | null;
  policyKind: string | null;
  sortOrder: number;
  content: { title: string; content: string; sourceUrl: string; sourceSection: string | null; sourceKey: string };
  flags: Flag[];
  issues: PlannedIssue[];
};

export type PlannedCategory = { categoryKey: string; name: string; productType: ProductType; sourceUrl: string | null };
export type PlannedSnapshot = { sourceKey: string; url: string; httpStatus: number | null; fetchedAt: Date; contentSha256: string; rawSha256: string | null; snapshotPath: string | null };

export type IngestionPlan = {
  snapshots: PlannedSnapshot[];
  categories: PlannedCategory[];
  products: PlannedProduct[];
  knowledge: PlannedKnowledge[];
  warnings: string[];
};

export const MAX_PLANNED_RECORDS = 2000;

const blocksToText = (blocks: { type: string; text: string }[]) =>
  blocks.map((b) => (b.type === 'li' ? `- ${b.text}` : b.text)).join('\n').trim();

const toKey = (id: string) => id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function flagsFor(fields: Record<string, string | null | undefined>): Flag[] {
  return Object.entries(fields).flatMap(([field, value]) => (value && looksLikeInstruction(value) ? [{ field, flag: 'instruction_like_text' as const }] : []));
}

export function buildPlan(bundle: DraftBundle): IngestionPlan {
  const warnings: string[] = [];
  const total = bundle.sources.length + bundle.categories.length + bundle.products.length + bundle.knowledge.length;
  if (total > MAX_PLANNED_RECORDS) throw new Error(`Quá nhiều bản ghi (${total} > ${MAX_PLANNED_RECORDS}); chia nhỏ lần nhập.`);

  const snapshots = bundle.sources.flatMap((s): PlannedSnapshot[] => {
    if (!s.readable || !s.contentSha256 || s.kind === 'robots') return [];
    return [{ sourceKey: s.id, url: s.url, httpStatus: s.httpStatus, fetchedAt: new Date(s.fetchedAt), contentSha256: s.contentSha256, rawSha256: s.rawSha256, snapshotPath: s.snapshotText }];
  });
  const readableSources = new Set(snapshots.map((s) => s.sourceKey));

  const categories = bundle.categories.flatMap((c): PlannedCategory[] => {
    const productType = CATEGORY_PRODUCT_TYPES[c.id];
    if (!productType) {
      warnings.push(`Danh mục "${c.id}" chưa có loại sản phẩm trong CATEGORY_PRODUCT_TYPES; bỏ qua.`);
      return [];
    }
    return [{ categoryKey: toKey(c.id), name: c.name, productType, sourceUrl: c.sourceCategoryUrl }];
  });
  const typeOf = new Map(categories.map((c) => [c.categoryKey, c.productType]));

  const products = bundle.products.flatMap((p): PlannedProduct[] => {
    const productKey = toKey(p.id);
    const categoryKey = toKey(p.categoryId);
    const productType = typeOf.get(categoryKey);
    const sourceKey = `product:${p.id}`;
    if (!p.readable || !p.name) {
      warnings.push(`Sản phẩm "${p.id}": nguồn không đọc được; bỏ qua.`);
      return [];
    }
    if (!productType) {
      warnings.push(`Sản phẩm "${p.id}": danh mục "${p.categoryId}" không được nhập; bỏ qua.`);
      return [];
    }
    if (!isAllowedPurchaseUrl(p.sourceUrl)) {
      warnings.push(`Sản phẩm "${p.id}": link ${p.sourceUrl} không thuộc allowlist; bỏ qua.`);
      return [];
    }
    if (!readableSources.has(sourceKey)) warnings.push(`Sản phẩm "${p.id}": không có snapshot nguồn "${sourceKey}".`);

    const allowed = new Set<string>(ATTRIBUTE_KEYS[productType]);
    const excluded: Exclusion[] = [];
    const attributes: PlannedAttribute[] = [];
    let brand: string | null = null;

    for (const [key, observations] of Object.entries(p.attributes)) {
      const values = [...new Map(observations.map((o) => [normalizeSearchText(o.value), o.value.trim()])).values()].filter(Boolean);
      if (key === 'brand') {
        if (values.length === 1) brand = values[0]!;
        else if (values.length > 1) excluded.push({ field: 'brand', reason: 'nhiều giá trị khác nhau, cần người duyệt chọn', values });
        continue;
      }
      if (NOT_IMPORTED[key]) {
        excluded.push({ field: key, reason: NOT_IMPORTED[key]! });
        continue;
      }
      if (!allowed.has(key)) {
        excluded.push({ field: key, reason: `không thuộc bộ thuộc tính ${productType}` });
        continue;
      }
      if (SINGLE_VALUE_KEYS.has(key) && values.length > 1) {
        excluded.push({ field: key, reason: 'nhiều giá trị khác nhau, cần người duyệt chọn', values });
        continue;
      }
      const first = observations[0]!;
      attributes.push({
        key,
        label: first.label.slice(0, 80),
        value: values.join('\n').slice(0, 2000),
        sourceUrl: first.source.url,
        sourceKey: first.source.sourceId,
        ...(first.source.quote ? { quote: first.source.quote.slice(0, 1000) } : {}),
      });
    }

    const images = bundle.assets
      .filter((a) => a.productId === p.id)
      .flatMap((a): PlannedImage[] => {
        if (!isAllowedImageUrl(a.url)) {
          excluded.push({ field: `image:${a.id}`, reason: 'URL ảnh ngoài allowlist' });
          return [];
        }
        return [{ url: a.url, alt: a.alt?.slice(0, 300) ?? null, width: a.width, height: a.height, sourceUrl: a.source.url }];
      });

    const shortDescription = p.description ? blocksToText(p.description.short).slice(0, 1000) || null : null;
    const description = p.description ? blocksToText(p.description.long).slice(0, 20_000) || null : null;
    const content = { name: p.name.value.trim().slice(0, 200), brand, shortDescription, description, attributes, images };

    const flags = flagsFor({
      name: content.name,
      brand: content.brand,
      shortDescription: content.shortDescription,
      description: content.description,
      ...Object.fromEntries(attributes.map((a) => [`attributes.${a.key}`, a.value])),
    });
    return [
      {
        productKey,
        slug: productKey,
        categoryKey,
        externalProductUrl: p.sourceUrl,
        sourceKey,
        content,
        excluded,
        flags,
        issues: issuesFrom(excluded, flags, bundle.checks.filter((c) => c.productId && toKey(c.productId) === productKey)),
      },
    ];
  });
  const plannedProductKeys = new Set(products.map((p) => p.productKey));

  const policyCounters = new Map<string, number>();
  const knowledge = bundle.knowledge.flatMap((k): PlannedKnowledge[] => {
    const productKey = k.productId ? toKey(k.productId) : null;
    if (productKey && !plannedProductKeys.has(productKey)) {
      warnings.push(`Tri thức "${k.id}": sản phẩm "${k.productId}" không được nhập; bỏ qua.`);
      return [];
    }
    const policyKind = k.policyKind ? (POLICY_KIND_ALIASES[k.policyKind] ?? toKey(k.policyKind.replace(/^discovered:/, ''))) : null;
    if (!productKey && !policyKind) {
      warnings.push(`Tri thức "${k.id}": không có phạm vi (sản phẩm hoặc loại chính sách); bỏ qua.`);
      return [];
    }
    const scopeKey = productKey ?? `policy:${policyKind}`;
    const sortOrder = policyCounters.get(scopeKey) ?? 0;
    policyCounters.set(scopeKey, sortOrder + 1);
    const content = {
      title: k.title.trim().slice(0, 300),
      content: k.content.trim().slice(0, 20_000),
      sourceUrl: k.source.url,
      sourceSection: k.source.section?.slice(0, 300) ?? null,
      sourceKey: k.source.sourceId,
    };
    const flags = flagsFor({ title: content.title, content: content.content });
    const issues = issuesFrom([], flags, bundle.checks.filter((c) => c.knowledgeId && c.knowledgeId === k.id));
    return [{ entryKey: toKey(k.id), type: KNOWLEDGE_TYPES[k.type], productKey, policyKind: productKey ? null : policyKind, sortOrder, content, flags, issues }];
  });

  return { snapshots, categories, products, knowledge, warnings };
}
