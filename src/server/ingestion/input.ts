import { z } from 'zod';

/**
 * Định dạng các file nháp do scripts/hwin/collect.mjs sinh ra (data/*.json).
 * Chỉ khai báo trường pipeline nhập dùng tới; trường khác được bỏ qua.
 */

const SourceRefSchema = z.object({
  sourceId: z.string(),
  url: z.string(),
  section: z.string().optional(),
  quote: z.string().optional(),
});

const BlockSchema = z.object({ type: z.enum(['heading', 'p', 'li']), text: z.string() });

const ObservationSchema = z.object({ value: z.string(), label: z.string(), source: SourceRefSchema });

export const SourcesFileSchema = z.object({
  sources: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      url: z.string(),
      httpStatus: z.int().nullable(),
      fetchedAt: z.iso.datetime(),
      readable: z.boolean(),
      rawSha256: z.string().nullable(),
      contentSha256: z.string().nullable(),
      snapshotText: z.string().nullable(),
    }),
  ),
});

export const CategoriesFileSchema = z.object({
  categories: z.array(z.object({ id: z.string(), name: z.string(), sourceCategoryUrl: z.string().nullable(), status: z.literal('draft') })),
});

export const ProductsFileSchema = z.object({
  products: z.array(
    z.object({
      id: z.string(),
      status: z.literal('draft'),
      categoryId: z.string(),
      sourceUrl: z.string(),
      readable: z.boolean(),
      name: z.object({ value: z.string(), source: SourceRefSchema }).nullable(),
      description: z.object({ short: z.array(BlockSchema), long: z.array(BlockSchema), source: z.object({ sourceId: z.string() }) }).optional(),
      attributes: z.record(z.string(), z.array(ObservationSchema)),
      imageAssetIds: z.array(z.string()),
    }),
  ),
});

export const KnowledgeFileSchema = z.object({
  knowledge: z.array(
    z.object({
      id: z.string(),
      type: z.enum(['usage', 'storage', 'shelf_life', 'faq', 'warning', 'policy']),
      productId: z.string().nullable(),
      policyKind: z.string().nullable(),
      title: z.string(),
      content: z.string(),
      status: z.literal('draft'),
      source: SourceRefSchema,
    }),
  ),
});

export const AssetsFileSchema = z.object({
  assets: z.array(
    z.object({
      id: z.string(),
      productId: z.string(),
      url: z.string(),
      alt: z.string().nullable(),
      width: z.int().nullable(),
      height: z.int().nullable(),
      source: z.object({ url: z.string() }),
    }),
  ),
});

/** Báo cáo kiểm tra tự động (data/checks.auto.json). Mỗi mục thành một cờ dữ liệu khi nhập. */
export const ChecksFileSchema = z.object({
  issues: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        type: z.string().min(1).max(60),
        productId: z.string().optional(),
        knowledgeId: z.string().optional(),
        field: z.string().min(1).max(80),
        detail: z.string().min(1).max(2000),
        evidence: z.array(z.object({ section: z.string().optional(), value: z.string().optional(), quote: z.string().optional() })).optional(),
      }),
    )
    .max(2000),
});

export type DraftBundle = {
  sources: z.infer<typeof SourcesFileSchema>['sources'];
  categories: z.infer<typeof CategoriesFileSchema>['categories'];
  products: z.infer<typeof ProductsFileSchema>['products'];
  knowledge: z.infer<typeof KnowledgeFileSchema>['knowledge'];
  assets: z.infer<typeof AssetsFileSchema>['assets'];
  /** Không bắt buộc: thiếu file checks thì không có cờ từ báo cáo kiểm tra (vẫn có cờ từ mâu thuẫn và chữ đáng ngờ). */
  checks: z.infer<typeof ChecksFileSchema>['issues'];
};

/** Kiểm tra và ghép nội dung các file nháp đã đọc. Sai định dạng thì ném lỗi kèm tên file. */
export function parseDraftBundle(files: Record<'sources' | 'categories' | 'products' | 'knowledge' | 'assets', unknown> & { checks?: unknown }): DraftBundle {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, name: string): T => {
    const result = schema.safeParse(value);
    if (!result.success) throw new Error(`${name} sai định dạng: ${result.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    return result.data;
  };
  return {
    sources: parse(SourcesFileSchema, files.sources, 'sources.json').sources,
    categories: parse(CategoriesFileSchema, files.categories, 'categories.draft.json').categories,
    products: parse(ProductsFileSchema, files.products, 'products.draft.json').products,
    knowledge: parse(KnowledgeFileSchema, files.knowledge, 'knowledge.draft.json').knowledge,
    assets: parse(AssetsFileSchema, files.assets, 'assets.draft.json').assets,
    checks: files.checks === undefined ? [] : parse(ChecksFileSchema, files.checks, 'checks.auto.json').issues,
  };
}
