import { z } from 'zod';
import type { ProductType } from '@/generated/prisma/enums';
import { HttpsUrlSchema, ImageUrlSchema } from '@/lib/contracts';
import { AppError } from '../errors';

/**
 * Bộ thuộc tính hợp lệ theo loại sản phẩm. Thuộc tính không có trong danh sách của loại đó bị từ chối,
 * ví dụ "stove_types" (loại bếp) không được gắn cho sản phẩm Food.
 */
const COMMON_KEYS = [
  'brand_country', // quốc gia của thương hiệu (KHÔNG phải nơi sản xuất)
  'origin',
  'manufacturing_place',
  'manufacturer',
  'distributor',
  'product_line',
  'product_form',
  'warning',
] as const;

export const ATTRIBUTE_KEYS = {
  HOUSEWARE: [...COMMON_KEYS, 'material', 'size', 'stove_types', 'base_construction', 'color', 'handle', 'capacity', 'usage', 'care', 'warranty'],
  FOOD: [
    ...COMMON_KEYS,
    'ingredients',
    'ingredient_ratio',
    'allergens',
    'net_weight',
    'packaging',
    'flavor',
    'usage',
    'storage',
    'shelf_life',
    'preservative_claim',
  ],
} as const satisfies Record<ProductType, readonly string[]>;

const MAX_ATTRIBUTES = 60;
const MAX_IMAGES = 20;

function attributeSchema(productType: ProductType) {
  return z.strictObject({
    key: z.enum(ATTRIBUTE_KEYS[productType]),
    label: z.string().trim().min(1).max(80),
    value: z.string().trim().min(1).max(2000),
    /** Mỗi thông tin thực tế phải có nguồn. */
    sourceUrl: HttpsUrlSchema,
    sourceSnapshotId: z.uuid().optional(),
    quote: z.string().trim().max(1000).optional(),
  });
}

export const RevisionImageSchema = z.strictObject({
  /** Chỉ ảnh thuộc allowlist (src/lib/allowlist.ts). */
  url: ImageUrlSchema,
  alt: z.string().trim().max(300).nullable(),
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
  sourceUrl: HttpsUrlSchema,
});
export type RevisionImage = z.infer<typeof RevisionImageSchema>;

function contentSchema(productType: ProductType) {
  return z.strictObject({
    name: z.string().trim().min(1).max(200),
    brand: z.string().trim().min(1).max(120).nullable().default(null),
    shortDescription: z.string().trim().max(1000).nullable().default(null),
    description: z.string().trim().max(20_000).nullable().default(null),
    attributes: z
      .array(attributeSchema(productType))
      .max(MAX_ATTRIBUTES)
      .refine((items) => new Set(items.map((a) => a.key)).size === items.length, {
        message: 'Mỗi thuộc tính chỉ xuất hiện một lần; giải quyết mâu thuẫn trước khi lưu',
      })
      .default([]),
    images: z.array(RevisionImageSchema).max(MAX_IMAGES).default([]),
    sourceSnapshotId: z.uuid().nullable().default(null),
    changeNote: z.string().trim().max(500).nullable().default(null),
  });
}

export type RevisionContent = z.output<ReturnType<typeof contentSchema>>;
export type RevisionContentInput = z.input<ReturnType<typeof contentSchema>>;

/** Kiểm tra nội dung phiên bản theo loại sản phẩm TRƯỚC khi lưu. Sai thì ném VALIDATION_ERROR kèm đường dẫn từng trường. */
export function validateRevisionContent(productType: ProductType, input: unknown): RevisionContent {
  const result = contentSchema(productType).safeParse(input);
  if (result.success) return result.data;
  throw new AppError('VALIDATION_ERROR', 'Nội dung phiên bản không hợp lệ.', {
    details: result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  });
}
