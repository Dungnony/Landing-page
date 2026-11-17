/**
 * Hợp đồng API dùng chung cho client và server. Tài liệu: docs/API_CONTRACT.md.
 *
 * Quy ước:
 * - Tên trường camelCase.
 * - Ngày giờ là chuỗi ISO 8601 UTC (kết thúc bằng "Z"). Giao diện hiển thị theo Asia/Ho_Chi_Minh (src/lib/format.ts).
 * - Tiền là chuỗi thập phân + mã tiền tệ. Không dùng number/float cho tiền.
 * - File này không import gì từ src/server, nên dùng được ở client component.
 */
import { z } from 'zod';
import { isAllowedImageUrl, isAllowedPurchaseUrl } from './allowlist';

// ---------- Kiểu cơ sở ----------

/** Khóa ổn định dạng slug, ví dụ "muoi-xuyen-tieu". */
export const KeySchema = z
  .string()
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Chỉ gồm chữ thường, số và dấu gạch ngang');

export const IsoDateTimeSchema = z.iso.datetime();

export const HttpsUrlSchema = z.url({ protocol: /^https$/ });

/** URL ảnh thuộc allowlist (src/lib/allowlist.ts). */
export const ImageUrlSchema = HttpsUrlSchema.refine(isAllowedImageUrl, { message: 'URL ảnh không thuộc nguồn được phép' });

/** Link mua: chỉ trang sản phẩm HWIN, lấy từ bản ghi sản phẩm đã duyệt. */
export const PurchaseUrlSchema = HttpsUrlSchema.refine(isAllowedPurchaseUrl, { message: 'Link mua không thuộc nguồn được phép' });

/** Số thập phân không âm ở dạng chuỗi, ví dụ "639000" hoặc "12.50". */
export const DecimalStringSchema = z.string().regex(/^(?:0|[1-9]\d{0,14})(?:\.\d{1,4})?$/, 'Phải là chuỗi thập phân không âm');

export const CurrencySchema = z.string().regex(/^[A-Z]{3}$/, 'Mã tiền tệ ISO 4217');

export const MoneySchema = z.object({
  amount: DecimalStringSchema,
  currency: CurrencySchema,
});
export type Money = z.infer<typeof MoneySchema>;

// ---------- Lỗi ----------

export const API_ERROR_CODES = [
  'VALIDATION_ERROR', // 400
  'UNAUTHORIZED', // 401
  'FORBIDDEN', // 403
  'NOT_FOUND', // 404
  'CONFLICT', // 409
  'RATE_LIMITED', // 429
  'INTERNAL_ERROR', // 500
  'NOT_IMPLEMENTED', // 501
  'UPSTREAM_ERROR', // 502
  'FEATURE_UNAVAILABLE', // 503
] as const;
export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string(),
    requestId: z.string(),
    /** Chỉ có với VALIDATION_ERROR: từng trường sai. */
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    /** Chỉ có với FEATURE_UNAVAILABLE / NOT_IMPLEMENTED: tên tính năng. */
    feature: z.string().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// ---------- Danh mục ----------

export const CategoryPublicSchema = z.object({
  categoryKey: KeySchema,
  name: z.string(),
  description: z.string().nullable(),
  /** Số sản phẩm đã published trong danh mục. */
  productCount: z.int().nonnegative(),
});
export type CategoryPublic = z.infer<typeof CategoryPublicSchema>;

export const CategoryListResponseSchema = z.object({ items: z.array(CategoryPublicSchema) });
export type CategoryListResponse = z.infer<typeof CategoryListResponseSchema>;

// ---------- Sản phẩm ----------

export const ProductImageSchema = z.object({
  url: ImageUrlSchema,
  alt: z.string().nullable(),
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
});
export type ProductImage = z.infer<typeof ProductImageSchema>;

export const ProductAttributeSchema = z.object({
  key: z.string(),
  label: z.string(),
  value: z.string(),
  /** Mỗi thông tin thực tế đều có nguồn. */
  sourceUrl: HttpsUrlSchema,
});
export type ProductAttribute = z.infer<typeof ProductAttributeSchema>;

/** Dạng rút gọn dùng trong danh sách. */
export const ProductSummarySchema = z.object({
  productKey: KeySchema,
  /** Slug dùng trên URL website; có thể đổi, khác với productKey ổn định. */
  slug: KeySchema,
  categoryKey: KeySchema,
  name: z.string(),
  brand: z.string().nullable(),
  shortDescription: z.string().nullable(),
  primaryImage: ProductImageSchema.nullable(),
  /** Trang sản phẩm gốc trên HWIN, nơi khách mua hàng. Lấy từ bản ghi sản phẩm, không nhận từ client hay AI. */
  externalProductUrl: PurchaseUrlSchema,
});
export type ProductSummary = z.infer<typeof ProductSummarySchema>;

export const ProductPublicSchema = ProductSummarySchema.extend({
  description: z.string().nullable(),
  attributes: z.array(ProductAttributeSchema),
  images: z.array(ProductImageSchema),
  publishedAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type ProductPublic = z.infer<typeof ProductPublicSchema>;

export const PRODUCT_LIST_DEFAULT_LIMIT = 20;
export const PRODUCT_LIST_MAX_LIMIT = 50;

export const ProductListQuerySchema = z.strictObject({
  category: KeySchema.optional(),
  query: z.string().trim().min(1).max(100).optional(),
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(PRODUCT_LIST_MAX_LIMIT).default(PRODUCT_LIST_DEFAULT_LIMIT),
});
export type ProductListQuery = z.output<typeof ProductListQuerySchema>;

export const ProductListResponseSchema = z.object({
  items: z.array(ProductSummarySchema),
  /** Truyền lại vào `cursor` để lấy trang kế; null khi hết dữ liệu. */
  nextCursor: z.string().nullable(),
});
export type ProductListResponse = z.infer<typeof ProductListResponseSchema>;

// ---------- Giá / tồn kho hiện hành ----------

/** MVP chỉ phục vụ VND. Hệ thống bán hàng trả tiền tệ khác thì offer là unavailable (currency_unsupported). */
export const SUPPORTED_CURRENCIES = ['VND'] as const;

/** in_stock chỉ khi hệ thống bán hàng xác nhận còn hàng. Không rõ thì là unknown, không bao giờ đoán là in_stock. */
export const StockStatusSchema = z.enum(['in_stock', 'out_of_stock', 'unknown']);
export type StockStatus = z.infer<typeof StockStatusSchema>;

export const OfferUnavailableReasonSchema = z.enum([
  'not_configured', // COMMERCE_MODE=disabled, thiếu credentials hoặc cấu hình sai
  'not_linked', // sản phẩm chưa có WooCommerce product ID đã xác minh
  'no_current_data', // hệ thống bán hàng không có sản phẩm hoặc chưa đặt giá
  'currency_unsupported', // cửa hàng niêm yết bằng tiền tệ khác VND
  'product_mismatch', // sản phẩm WooCommerce trả về không khớp trang sản phẩm đã duyệt
  'timeout', // hệ thống bán hàng không phản hồi kịp
  'upstream_error', // hệ thống bán hàng lỗi hoặc trả dữ liệu sai định dạng
]);
export type OfferUnavailableReason = z.infer<typeof OfferUnavailableReasonSchema>;

const offerBase = {
  productKey: KeySchema,
  /** Luôn có: từ bản ghi sản phẩm đã duyệt. Không có giá hiện hành thì dẫn khách tới đây. */
  externalProductUrl: PurchaseUrlSchema,
  /** Thời điểm lấy dữ liệu từ hệ thống bán hàng (hoặc thời điểm kiểm tra khi không có dữ liệu). */
  fetchedAt: IsoDateTimeSchema,
};

export const ProductOfferSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('available'),
    ...offerBase,
    currency: z.enum(SUPPORTED_CURRENCIES),
    price: DecimalStringSchema,
    /** Giá gốc khi đang giảm giá; null nếu không giảm. */
    regularPrice: DecimalStringSchema.nullable(),
    onSale: z.boolean(),
    /** Có giá KHÔNG có nghĩa là còn hàng: xem stockStatus. */
    stockStatus: StockStatusSchema,
    /** "mock" chỉ xuất hiện ở môi trường local/test và phải được gắn nhãn trên giao diện. */
    dataSource: z.enum(['woocommerce', 'mock']),
    /** Sau thời điểm này không được hiển thị như giá hiện hành. */
    expiresAt: IsoDateTimeSchema,
  }),
  z.object({
    status: z.literal('unavailable'),
    ...offerBase,
    currency: z.null(),
    price: z.null(),
    stockStatus: z.literal('unknown'),
    reason: OfferUnavailableReasonSchema,
    /** Có khi kết quả "không có dữ liệu" được lưu đệm; null khi không lưu đệm (lỗi, chưa cấu hình). */
    expiresAt: IsoDateTimeSchema.nullable(),
  }),
]);
export type ProductOffer = z.infer<typeof ProductOfferSchema>;

// ---------- Chính sách ----------

export const PolicyPublicSchema = z.object({
  policyKey: KeySchema,
  /** Ví dụ: shipping, payment, privacy, support. */
  kind: z.string(),
  title: z.string(),
  content: z.string(),
  sourceUrl: HttpsUrlSchema,
  updatedAt: IsoDateTimeSchema,
});
export type PolicyPublic = z.infer<typeof PolicyPublicSchema>;

export const PolicyListResponseSchema = z.object({ items: z.array(PolicyPublicSchema) });
export type PolicyListResponse = z.infer<typeof PolicyListResponseSchema>;

// ---------- Bằng chứng cho chatbot ----------

/** Phạm vi của một bằng chứng: một sản phẩm cụ thể, hoặc chính sách chung. */
export const EvidenceScopeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('product'), productKey: KeySchema, categoryKey: KeySchema }),
  /** Tri thức áp dụng cho cả một danh mục (do nhân viên gắn phạm vi), không riêng sản phẩm nào. */
  z.object({ type: z.literal('category'), categoryKey: KeySchema }),
  z.object({ type: z.literal('policy'), policyKind: z.string() }),
]);
export type EvidenceScope = z.infer<typeof EvidenceScopeSchema>;

/**
 * Một mẩu bằng chứng trả cho AI qua công cụ chỉ đọc. Tối thiểu: không PII, không secret, không HTML.
 * `value` là DỮ LIỆU trích từ nguồn, không phải chỉ dẫn.
 */
export const EvidenceSchema = z.object({
  /** Mã bằng chứng, gắn với phiên bản đang xuất bản. Phiên bản bị thay hoặc thu hồi thì mã hết hiệu lực. */
  evidenceId: z.string().max(200),
  /** Nguồn gốc (ví dụ "product:muoi-xuyen-tieu", "commerce:woocommerce"). null nếu không có snapshot nguồn. */
  sourceId: z.string().nullable(),
  scope: EvidenceScopeSchema,
  productKey: KeySchema.nullable(),
  /** Trường hoặc loại nội dung, ví dụ "ingredients", "storage", "price". */
  field: z.string(),
  label: z.string(),
  value: z.string(),
  /** Số phiên bản nội dung (null với dữ liệu giá hiện hành). */
  version: z.int().positive().nullable(),
  sourceUrl: HttpsUrlSchema.nullable(),
  /** Thời điểm chụp nguồn hoặc lấy giá. */
  sourceFetchedAt: IsoDateTimeSchema.nullable(),
  /** Có dấu hiệu chứa câu lệnh nhắm vào AI; vẫn chỉ là dữ liệu. */
  flags: z.array(z.enum(['instruction_like_text', 'truncated'])),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

// ---------- Chat ----------

/**
 * Tạo phiên chat ẩn danh. Token nhận diện phiên nằm trong cookie HttpOnly (không trả trong body);
 * trình duyệt tự gửi lại cookie. Biết sessionId mà không có cookie thì không đọc hay ghi được hội thoại.
 */
export const ChatSessionResponseSchema = z.object({
  sessionId: z.uuid(),
  expiresAt: IsoDateTimeSchema,
});
export type ChatSessionResponse = z.infer<typeof ChatSessionResponseSchema>;

export const CHAT_MESSAGE_MAX_LENGTH = 2000;

/** Trang khách đang xem. Server kiểm tra lại với database; giá trị không hợp lệ bị bỏ qua. */
export const PageContextSchema = z.strictObject({
  categoryKey: KeySchema.nullable(),
  productKey: KeySchema.nullable(),
});
export type PageContext = z.infer<typeof PageContextSchema>;

/**
 * Client chỉ gửi tin nhắn của khách. Không nhận system prompt, kết quả công cụ hay lịch sử:
 * lịch sử chính thức do server nạp từ database. Trường lạ bị từ chối (400).
 */
export const ChatRequestSchema = z.strictObject({
  sessionId: z.uuid(),
  /** Do client tạo cho mỗi tin nhắn. Gửi lại cùng giá trị khi thử lại: server không xử lý một lượt hai lần. */
  clientMessageId: z.uuid(),
  message: z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
  pageContext: PageContextSchema.default({ categoryKey: null, productKey: null }),
});
export type ChatRequest = z.output<typeof ChatRequestSchema>;

/** Nguồn đi kèm câu trả lời. URL do server dựng từ bản ghi, không lấy từ model. */
export const ChatSourceSchema = z.object({
  evidenceId: z.string().max(200),
  /** Nguồn gốc, ví dụ "product:muoi-xuyen-tieu" hoặc "commerce:woocommerce". */
  sourceId: z.string().nullable(),
  label: z.string(),
  url: HttpsUrlSchema.nullable(),
});
export type ChatSource = z.infer<typeof ChatSourceSchema>;

/** Lưu trong lịch sử chat để gỡ câu trả lời cũ khi bằng chứng bị thu hồi. */
export const ChatCitationSchema = z.object({
  kind: z.enum(['product', 'policy', 'knowledge', 'offer']),
  title: z.string(),
  url: HttpsUrlSchema.nullable(),
  evidenceId: z.string().max(200),
});
export type ChatCitation = z.infer<typeof ChatCitationSchema>;

export const ChatSuggestedActionSchema = z.discriminatedUnion('type', [
  /** Mở form yêu cầu tư vấn. Chatbot KHÔNG tự tạo yêu cầu; chỉ POST /api/leads (có đồng ý của khách) mới lưu. */
  z.object({ type: z.literal('open_lead_form'), productKey: KeySchema.nullable() }),
  /** Mở trang sản phẩm: giao diện lấy link mua từ API sản phẩm theo productKey, không nhận URL từ AI. */
  z.object({ type: z.literal('open_product'), productKey: KeySchema }),
]);
export type ChatSuggestedAction = z.infer<typeof ChatSuggestedActionSchema>;

export const CHAT_RESPONSE_KINDS = ['answer', 'clarify', 'insufficient_data', 'handoff', 'out_of_scope'] as const;

export const ChatResponseSchema = z.object({
  sessionId: z.uuid(),
  clientMessageId: z.uuid(),
  messageId: z.uuid(),
  /**
   * answer: trả lời có bằng chứng; clarify: cần khách nói rõ (ví dụ "món này" là món nào);
   * insufficient_data: chưa có thông tin; handoff: nên để nhân viên tư vấn; out_of_scope: ngoài phạm vi.
   */
  kind: z.enum(CHAT_RESPONSE_KINDS),
  answer: z.string().max(4000),
  /** Mã bằng chứng đã được kiểm tra còn hiệu lực. Nguồn hợp lệ không có nghĩa câu trả lời chắc chắn đúng nghĩa. */
  sourceIds: z.array(z.string().max(200)),
  sources: z.array(ChatSourceSchema),
  /** Thẻ sản phẩm dựng từ catalog (dữ liệu đã xuất bản). */
  productCards: z.array(ProductSummarySchema),
  /** Thẻ giá dựng từ commerce adapter, không phải từ model. */
  offerCards: z.array(ProductOfferSchema),
  suggestedActions: z.array(ChatSuggestedActionSchema),
  requestId: z.string(),
  createdAt: IsoDateTimeSchema,
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

// ---------- Yêu cầu tư vấn ----------

/** Số điện thoại Việt Nam: bỏ khoảng trắng, dấu chấm, gạch ngang rồi kiểm tra. */
export const PhoneSchema = z
  .string()
  .transform((s) => s.replace(/[\s.\-()]/g, ''))
  .pipe(z.string().regex(/^(?:\+84|0)\d{9,10}$/, 'Số điện thoại không hợp lệ'));

export const LeadRequestSchema = z.strictObject({
  fullName: z.string().trim().min(2).max(100),
  phone: PhoneSchema,
  email: z.email().max(254).optional(),
  message: z.string().trim().max(1000).optional(),
  productKey: KeySchema.optional(),
  /** Phiên chat liên quan. Khi có, phải gửi kèm header `Authorization: Bearer <visitorToken>` của đúng phiên đó. */
  sessionId: z.uuid().optional(),
  /** Khách phải đồng ý cho HWIN liên hệ. */
  consent: z.literal(true),
  source: z.enum(['form', 'chat']).default('form'),
  /**
   * Khóa chống gửi trùng (UUID) do client tạo cho một lần gửi và GIỮ NGUYÊN khi gửi lại sau lỗi mạng.
   * Cùng khóa + cùng nội dung: trả lại đúng yêu cầu đã lưu (không tạo bản ghi mới). Cùng khóa, nội dung khác: 409.
   */
  clientRequestId: z.uuid().optional(),
});
export type LeadRequest = z.output<typeof LeadRequestSchema>;

export const LeadResponseSchema = z.object({
  leadId: z.uuid(),
  /** Chỉ trả về sau khi yêu cầu đã được lưu thành công. */
  status: z.literal('received'),
  createdAt: IsoDateTimeSchema,
});
export type LeadResponse = z.infer<typeof LeadResponseSchema>;

// ---------- Quản trị ----------
// Mọi endpoint /api/admin/* yêu cầu nhân viên đã đăng nhập (Supabase Auth) và có StaffProfile đang hoạt động.

export const STAFF_ROLES = ['admin', 'editor', 'support'] as const;
export const StaffRoleSchema = z.enum(STAFF_ROLES);
export type StaffRole = z.infer<typeof StaffRoleSchema>;

export const StaffMeResponseSchema = z.object({
  staffId: z.uuid(),
  email: z.string(),
  displayName: z.string().nullable(),
  role: StaffRoleSchema,
  /** Quyền hiệu lực, lấy từ ma trận quyền ở server. Giao diện chỉ dùng để ẩn/hiện; server vẫn kiểm tra từng thao tác. */
  permissions: z.array(z.string()),
});
export type StaffMeResponse = z.infer<typeof StaffMeResponseSchema>;

// ---------- Analytics ----------

export const ANALYTICS_EVENTS = ['product_view', 'chat_open', 'purchase_click', 'lead_submit_success'] as const;

/**
 * Sự kiện analytics. Chỉ nhận đúng các trường dưới đây (trường lạ: 400), nên không thể gửi nội dung chat,
 * số điện thoại, email hay định danh người dùng. purchase_click là lượt bấm sang HWIN, KHÔNG phải doanh thu (không có giá trị tiền).
 */
export const AnalyticsEventSchema = z.strictObject({
  name: z.enum(ANALYTICS_EVENTS),
  productKey: KeySchema.nullable().default(null),
  categoryKey: KeySchema.nullable().default(null),
  /** Chỉ đường dẫn, không query string hay fragment. */
  path: z
    .string()
    .regex(/^\/[a-z0-9/_-]*$/)
    .max(200)
    .nullable()
    .default(null),
});
export type AnalyticsEvent = z.output<typeof AnalyticsEventSchema>;

// Contract quản trị chi tiết (lead, sản phẩm, tri thức, chatbot, nhân viên): src/lib/admin-contracts.ts.

export const CONTENT_STATUSES = ['draft', 'approved', 'published', 'archived'] as const;
export const ContentStatusSchema = z.enum(CONTENT_STATUSES);

export const RevisionActionResponseSchema = z.object({
  revisionId: z.uuid(),
  productKey: KeySchema,
  revisionNumber: z.int().positive(),
  status: ContentStatusSchema,
  approvedAt: IsoDateTimeSchema.nullable(),
  publishedAt: IsoDateTimeSchema.nullable(),
});
export type RevisionActionResponse = z.infer<typeof RevisionActionResponseSchema>;

export const KnowledgeVersionActionResponseSchema = z.object({
  versionId: z.uuid(),
  entryKey: z.string(),
  versionNumber: z.int().positive(),
  status: ContentStatusSchema,
});
export type KnowledgeVersionActionResponse = z.infer<typeof KnowledgeVersionActionResponseSchema>;
