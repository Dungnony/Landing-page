import { z } from 'zod';
import { ContentStatusSchema, HttpsUrlSchema, IsoDateTimeSchema, KeySchema, StaffRoleSchema } from './contracts';

/**
 * Contract của API quản trị /api/admin/*. Giao diện quản trị chỉ đọc và ghi dữ liệu qua các API này
 * (cùng service, cùng kiểm tra quyền với mọi client khác). Tài liệu: docs/API_CONTRACT.md mục "Quản trị", docs/ADMIN.md.
 */

const Uuid = z.uuid();
const Limit = (max: number, def: number) => z.coerce.number().int().min(1).max(max).default(def);
const Cursor = z.string().min(1).max(512).optional();

export const StaffRefSchema = z.object({ staffId: Uuid, label: z.string() });
export type StaffRef = z.infer<typeof StaffRefSchema>;

const Page = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() });

// ---------- Nguồn ----------

export const SourceSnapshotInfoSchema = z.object({
  snapshotId: Uuid,
  sourceKey: z.string(),
  url: z.string(),
  httpStatus: z.int().nullable(),
  fetchedAt: IsoDateTimeSchema,
  contentSha256: z.string(),
});
export type SourceSnapshotInfo = z.infer<typeof SourceSnapshotInfoSchema>;

// ---------- Cờ dữ liệu ----------

export const ISSUE_KINDS = ['missing', 'conflict', 'needs_verification', 'suspicious_text'] as const;
export const IssueKindSchema = z.enum(ISSUE_KINDS);
export const IssueStatusSchema = z.enum(['open', 'resolved']);

export const IssueEvidenceSchema = z.strictObject({
  section: z.string().max(200).optional(),
  value: z.string().max(2000).optional(),
  quote: z.string().max(2000).optional(),
});

export const IssueTargetSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('product'), productKey: KeySchema }),
  z.object({ type: z.literal('knowledge'), entryKey: z.string().min(1).max(200) }),
]);

export const AdminIssueSchema = z.object({
  issueId: Uuid,
  target: IssueTargetSchema,
  code: z.string(),
  kind: IssueKindSchema,
  field: z.string(),
  detail: z.string(),
  evidence: z.array(IssueEvidenceSchema),
  /** true: chặn duyệt và xuất bản tới khi được đóng (mọi loại trừ "missing"). */
  blocking: z.boolean(),
  status: IssueStatusSchema,
  resolution: z.string().nullable(),
  resolvedBy: StaffRefSchema.nullable(),
  resolvedAt: IsoDateTimeSchema.nullable(),
  /** null = do pipeline nhập tạo. */
  createdBy: StaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type AdminIssue = z.infer<typeof AdminIssueSchema>;

export const AdminIssueListQuerySchema = z.strictObject({
  productKey: KeySchema.optional(),
  entryKey: z.string().min(1).max(200).optional(),
  status: IssueStatusSchema.optional(),
  cursor: Cursor,
  limit: Limit(100, 50),
});
export type AdminIssueListQuery = z.output<typeof AdminIssueListQuerySchema>;
export const AdminIssueListResponseSchema = Page(AdminIssueSchema);

export const AdminIssueCreateSchema = z.strictObject({
  target: IssueTargetSchema,
  kind: IssueKindSchema,
  field: z.string().trim().min(1).max(80),
  detail: z.string().trim().min(5).max(2000),
  evidence: z.array(IssueEvidenceSchema).max(10).default([]),
});
export type AdminIssueCreate = z.output<typeof AdminIssueCreateSchema>;

export const AdminIssueResolveSchema = z.strictObject({
  /** Ghi chú bắt buộc: đã kiểm tra gì, quyết định thế nào. */
  resolution: z.string().trim().min(5).max(2000),
});

// ---------- Danh mục ----------

export const ProductTypeSchema = z.enum(['houseware', 'food']);

export const AdminCategorySchema = z.object({
  categoryKey: KeySchema,
  name: z.string(),
  description: z.string().nullable(),
  productType: ProductTypeSchema,
  status: ContentStatusSchema,
  sortOrder: z.int(),
  sourceUrl: z.string().nullable(),
  publishedAt: IsoDateTimeSchema.nullable(),
  productCount: z.int(),
});
export type AdminCategory = z.infer<typeof AdminCategorySchema>;
export const AdminCategoryListResponseSchema = z.object({ items: z.array(AdminCategorySchema) });

export const AdminCategoryUpdateSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    sortOrder: z.int().min(0).max(10_000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });
export type AdminCategoryUpdate = z.output<typeof AdminCategoryUpdateSchema>;

// ---------- Sản phẩm ----------

export const RevisionSummarySchema = z.object({
  revisionId: Uuid,
  revisionNumber: z.int(),
  status: ContentStatusSchema,
  name: z.string(),
  changeNote: z.string().nullable(),
  createdBy: StaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  approvedBy: StaffRefSchema.nullable(),
  approvedAt: IsoDateTimeSchema.nullable(),
  publishedBy: StaffRefSchema.nullable(),
  publishedAt: IsoDateTimeSchema.nullable(),
  archivedAt: IsoDateTimeSchema.nullable(),
});
export type RevisionSummary = z.infer<typeof RevisionSummarySchema>;

export const IssueCountSchema = z.object({ open: z.int(), blocking: z.int() });

export const AdminProductListItemSchema = z.object({
  productKey: KeySchema,
  slug: KeySchema,
  categoryKey: KeySchema,
  categoryName: z.string(),
  productType: ProductTypeSchema,
  name: z.string(),
  externalProductUrl: z.string(),
  publishedRevisionNumber: z.int().nullable(),
  latestRevision: z.object({ revisionId: Uuid, revisionNumber: z.int(), status: ContentStatusSchema }).nullable(),
  issues: IssueCountSchema,
});
export type AdminProductListItem = z.infer<typeof AdminProductListItemSchema>;

export const AdminProductListQuerySchema = z.strictObject({
  category: KeySchema.optional(),
  /** published: đang hiển thị; unpublished: chưa / không còn hiển thị; pending: có bản nháp hoặc đã duyệt chờ xuất bản; issues: có cờ chặn đang mở. */
  view: z.enum(['published', 'unpublished', 'pending', 'issues']).optional(),
});
export const AdminProductListResponseSchema = z.object({ items: z.array(AdminProductListItemSchema) });

export const AdminAttributeSchema = z.object({
  key: z.string(),
  label: z.string(),
  value: z.string(),
  sourceUrl: z.string(),
  sourceSnapshotId: z.string().optional(),
  quote: z.string().optional(),
});
export const AdminImageSchema = z.object({
  url: z.string(),
  alt: z.string().nullable(),
  width: z.int().nullable(),
  height: z.int().nullable(),
  sourceUrl: z.string(),
});

export const RevisionContentViewSchema = z.object({
  name: z.string(),
  brand: z.string().nullable(),
  shortDescription: z.string().nullable(),
  description: z.string().nullable(),
  attributes: z.array(AdminAttributeSchema),
  images: z.array(AdminImageSchema),
  sourceSnapshotId: z.string().nullable(),
  changeNote: z.string().nullable(),
});
export type RevisionContentView = z.infer<typeof RevisionContentViewSchema>;

export const AdminRevisionDetailSchema = RevisionSummarySchema.extend({
  productKey: KeySchema,
  productType: ProductTypeSchema,
  content: RevisionContentViewSchema,
  /** Nguồn chính và nguồn của từng thuộc tính (snapshot đã chụp). */
  sources: z.array(SourceSnapshotInfoSchema),
  /** Thuộc tính mong đợi cho loại sản phẩm nhưng phiên bản chưa có. */
  missingFields: z.array(z.object({ key: z.string(), label: z.string() })),
  /** Khóa thuộc tính hợp lệ cho loại sản phẩm (dùng cho form). */
  allowedAttributeKeys: z.array(z.string()),
});
export type AdminRevisionDetail = z.infer<typeof AdminRevisionDetailSchema>;

export const AdminProductDetailSchema = z.object({
  productKey: KeySchema,
  slug: KeySchema,
  categoryKey: KeySchema,
  categoryName: z.string(),
  productType: ProductTypeSchema,
  externalProductUrl: z.string(),
  publishedRevisionId: Uuid.nullable(),
  revisions: z.array(RevisionSummarySchema),
  issues: z.array(AdminIssueSchema),
  knowledge: z.array(z.object({ entryKey: z.string(), type: z.string(), title: z.string(), published: z.boolean() })),
});
export type AdminProductDetail = z.infer<typeof AdminProductDetailSchema>;

/** Tạo bản nháp: sao chép từ một phiên bản có sẵn (thường là bản đang xuất bản), hoặc gửi nội dung đầy đủ. */
export const AdminRevisionCreateSchema = z.union([
  z.strictObject({ fromRevisionId: Uuid }),
  z.strictObject({ content: z.record(z.string(), z.unknown()) }),
]);
/** Sửa bản nháp: nội dung đầy đủ, được kiểm tra theo loại sản phẩm ở server. */
export const AdminRevisionUpdateSchema = z.strictObject({ content: z.record(z.string(), z.unknown()) });

export const FieldChangeSchema = z.object({
  field: z.string(),
  label: z.string(),
  change: z.enum(['added', 'removed', 'changed']),
  before: z.string().nullable(),
  after: z.string().nullable(),
});
export type FieldChange = z.infer<typeof FieldChangeSchema>;

export const CompareQuerySchema = z.strictObject({ from: Uuid, to: Uuid });
export const AdminCompareResponseSchema = z.object({
  from: z.object({ id: Uuid, number: z.int(), status: ContentStatusSchema }),
  to: z.object({ id: Uuid, number: z.int(), status: ContentStatusSchema }),
  changes: z.array(FieldChangeSchema),
});
export type AdminCompareResponse = z.infer<typeof AdminCompareResponseSchema>;

// ---------- Tri thức ----------

export const KNOWLEDGE_TYPES = ['usage', 'storage', 'shelf_life', 'faq', 'warning', 'policy'] as const;
export const KnowledgeTypeSchema = z.enum(KNOWLEDGE_TYPES);

export const KnowledgeScopeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('product'), productKey: KeySchema }),
  z.object({ type: z.literal('category'), categoryKey: KeySchema }),
  z.object({ type: z.literal('general') }),
]);
export type KnowledgeScope = z.infer<typeof KnowledgeScopeSchema>;

export const AdminKnowledgeListItemSchema = z.object({
  entryKey: z.string(),
  type: KnowledgeTypeSchema,
  scope: KnowledgeScopeSchema,
  policyKind: z.string().nullable(),
  title: z.string(),
  publishedVersionNumber: z.int().nullable(),
  latestVersion: z.object({ versionId: Uuid, versionNumber: z.int(), status: ContentStatusSchema }).nullable(),
  issues: IssueCountSchema,
});
export type AdminKnowledgeListItem = z.infer<typeof AdminKnowledgeListItemSchema>;

export const AdminKnowledgeListQuerySchema = z.strictObject({
  type: KnowledgeTypeSchema.optional(),
  scope: z.enum(['product', 'category', 'general']).optional(),
  productKey: KeySchema.optional(),
  categoryKey: KeySchema.optional(),
  view: z.enum(['published', 'unpublished', 'pending', 'issues']).optional(),
});
export const AdminKnowledgeListResponseSchema = z.object({ items: z.array(AdminKnowledgeListItemSchema) });

export const KnowledgeVersionDetailSchema = z.object({
  versionId: Uuid,
  versionNumber: z.int(),
  status: ContentStatusSchema,
  title: z.string(),
  content: z.string(),
  sourceUrl: z.string(),
  sourceSection: z.string().nullable(),
  source: SourceSnapshotInfoSchema.nullable(),
  changeNote: z.string().nullable(),
  createdBy: StaffRefSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  approvedBy: StaffRefSchema.nullable(),
  approvedAt: IsoDateTimeSchema.nullable(),
  publishedBy: StaffRefSchema.nullable(),
  publishedAt: IsoDateTimeSchema.nullable(),
  archivedAt: IsoDateTimeSchema.nullable(),
});
export type KnowledgeVersionDetail = z.infer<typeof KnowledgeVersionDetailSchema>;

export const AdminKnowledgeDetailSchema = z.object({
  entryKey: z.string(),
  type: KnowledgeTypeSchema,
  scope: KnowledgeScopeSchema,
  policyKind: z.string().nullable(),
  publishedVersionId: Uuid.nullable(),
  versions: z.array(KnowledgeVersionDetailSchema),
  issues: z.array(AdminIssueSchema),
  /** Số câu hỏi chat đã tạo ra mục FAQ này. */
  fromChatQuestions: z.int(),
});
export type AdminKnowledgeDetail = z.infer<typeof AdminKnowledgeDetailSchema>;

export const KnowledgeDraftContentSchema = z.strictObject({
  title: z.string().trim().min(1).max(300),
  content: z.string().trim().min(1).max(20_000),
  /** Mỗi thông tin thực tế phải có nguồn. */
  sourceUrl: HttpsUrlSchema,
  sourceSection: z.string().trim().max(300).nullable().default(null),
  changeNote: z.string().trim().max(500).nullable().default(null),
});
export type KnowledgeDraftContent = z.output<typeof KnowledgeDraftContentSchema>;

export const AdminKnowledgeCreateSchema = z.strictObject({
  type: KnowledgeTypeSchema,
  scope: KnowledgeScopeSchema,
  /** Chỉ cho phạm vi chung, ví dụ "shipping". */
  policyKind: KeySchema.nullable().default(null),
  content: KnowledgeDraftContentSchema,
});
export type AdminKnowledgeCreate = z.output<typeof AdminKnowledgeCreateSchema>;

export const AdminKnowledgeVersionCreateSchema = z.union([z.strictObject({ fromVersionId: Uuid }), z.strictObject({ content: KnowledgeDraftContentSchema })]);
export const AdminKnowledgeVersionUpdateSchema = z.strictObject({ content: KnowledgeDraftContentSchema });

// ---------- Yêu cầu tư vấn ----------

export const LEAD_STATUSES = ['new', 'assigned', 'contacted', 'closed'] as const;
export const LeadStatusSchema = z.enum(LEAD_STATUSES);
export type LeadStatus = z.infer<typeof LeadStatusSchema>;
export const LEAD_CLOSE_REASONS = ['resolved', 'no_response', 'not_interested', 'duplicate', 'spam'] as const;
export const LeadCloseReasonSchema = z.enum(LEAD_CLOSE_REASONS);
export type LeadCloseReason = z.infer<typeof LeadCloseReasonSchema>;

export const AdminLeadSchema = z.object({
  leadId: Uuid,
  fullName: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  message: z.string().nullable(),
  productKey: KeySchema.nullable(),
  source: z.enum(['form', 'chat']),
  status: LeadStatusSchema,
  assignedTo: StaffRefSchema.nullable(),
  contactedBy: StaffRefSchema.nullable(),
  contactedAt: IsoDateTimeSchema.nullable(),
  closeReason: LeadCloseReasonSchema.nullable(),
  closedAt: IsoDateTimeSchema.nullable(),
  consentAt: IsoDateTimeSchema,
  privacyVersion: z.string(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type AdminLead = z.infer<typeof AdminLeadSchema>;

export const ADMIN_LEAD_LIST_MAX_LIMIT = 100;

export const AdminLeadListQuerySchema = z.strictObject({
  status: LeadStatusSchema.optional(),
  /** "me": của tôi; "unassigned": chưa phân công (chỉ Admin); hoặc staffId (chỉ Admin). */
  assignee: z.union([z.literal('me'), z.literal('unassigned'), Uuid]).optional(),
  source: z.enum(['form', 'chat']).optional(),
  productKey: KeySchema.optional(),
  createdFrom: IsoDateTimeSchema.optional(),
  createdTo: IsoDateTimeSchema.optional(),
  cursor: Cursor,
  limit: Limit(ADMIN_LEAD_LIST_MAX_LIMIT, 25),
});
export type AdminLeadListQuery = z.output<typeof AdminLeadListQuerySchema>;
export const AdminLeadListResponseSchema = Page(AdminLeadSchema);
export type AdminLeadListResponse = z.infer<typeof AdminLeadListResponseSchema>;

export const LeadNoteSchema = z.object({ noteId: Uuid, author: StaffRefSchema, body: z.string(), createdAt: IsoDateTimeSchema });
export const LeadHistoryItemSchema = z.object({
  action: z.string(),
  actor: StaffRefSchema.nullable(),
  at: IsoDateTimeSchema,
  summary: z.string(),
});
export const AdminLeadDetailSchema = AdminLeadSchema.extend({
  notes: z.array(LeadNoteSchema),
  history: z.array(LeadHistoryItemSchema),
});
export type AdminLeadDetail = z.infer<typeof AdminLeadDetailSchema>;

/**
 * Một thao tác mỗi lần, do nhân viên chủ động:
 * - assign: phân công (Admin). Lead NEW chuyển ASSIGNED.
 * - mark_contacted: nhân viên xác nhận ĐÃ liên hệ khách. Không thao tác nào khác tự đặt trạng thái này.
 * - close: đóng, kèm lý do. - reopen: mở lại (Admin).
 */
export const AdminLeadActionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('assign'), assignedToId: Uuid.nullable() }),
  z.strictObject({ action: z.literal('mark_contacted') }),
  z.strictObject({ action: z.literal('close'), closeReason: LeadCloseReasonSchema }),
  z.strictObject({ action: z.literal('reopen') }),
]);
export type AdminLeadAction = z.output<typeof AdminLeadActionSchema>;

export const AdminLeadNoteCreateSchema = z.strictObject({ body: z.string().trim().min(1).max(2000) });

// ---------- Chatbot ----------

export const UNANSWERED_REASONS = ['missing_knowledge', 'ambiguous', 'tool_error'] as const;
export const UnansweredReasonSchema = z.enum(UNANSWERED_REASONS);
export type UnansweredReason = z.infer<typeof UnansweredReasonSchema>;
export const ReviewStatusSchema = z.enum(['open', 'dismissed', 'faq_drafted']);

export const AdminUnansweredItemSchema = z.object({
  turnId: Uuid,
  createdAt: IsoDateTimeSchema,
  reason: UnansweredReasonSchema,
  responseKind: z.string().nullable(),
  errorCode: z.string().nullable(),
  toolErrors: z.int(),
  /** Câu hỏi đã che thông tin cá nhân (che lại lần nữa khi đọc), tối đa 500 ký tự. */
  question: z.string(),
  reviewStatus: ReviewStatusSchema,
  faqEntryKey: z.string().nullable(),
  reviewedBy: StaffRefSchema.nullable(),
  reviewedAt: IsoDateTimeSchema.nullable(),
});
export type AdminUnansweredItem = z.infer<typeof AdminUnansweredItemSchema>;

export const AdminUnansweredQuerySchema = z.strictObject({
  reason: UnansweredReasonSchema.optional(),
  review: ReviewStatusSchema.default('open'),
  cursor: Cursor,
  limit: Limit(100, 25),
});
export type AdminUnansweredQuery = z.output<typeof AdminUnansweredQuerySchema>;
export const AdminUnansweredListResponseSchema = Page(AdminUnansweredItemSchema);

/** Tạo FAQ nháp từ câu hỏi. Câu trả lời do nhân viên viết, có nguồn; không lấy câu trả lời của AI; không tự xuất bản. */
export const AdminFaqFromTurnSchema = z.strictObject({
  scope: KnowledgeScopeSchema,
  content: KnowledgeDraftContentSchema,
});
export const AdminDismissTurnSchema = z.strictObject({ note: z.string().trim().max(500).nullable().default(null) });

export const AdminChatUsageQuerySchema = z.strictObject({ days: z.coerce.number().int().min(1).max(90).default(7) });
export const AdminChatUsageSchema = z.object({
  from: IsoDateTimeSchema,
  to: IsoDateTimeSchema,
  totals: z.object({
    turns: z.int(),
    completed: z.int(),
    failed: z.int(),
    inProgress: z.int(),
    inputTokens: z.int(),
    outputTokens: z.int(),
    modelCalls: z.int(),
    toolCalls: z.int(),
    toolErrors: z.int(),
    avgLatencyMs: z.int().nullable(),
    p95LatencyMs: z.int().nullable(),
    sessions: z.int(),
  }),
  byDay: z.array(z.object({ date: z.string(), turns: z.int(), failed: z.int(), inputTokens: z.int(), outputTokens: z.int() })),
  byKind: z.array(z.object({ kind: z.string(), count: z.int() })),
  /** Mã lỗi đã chuẩn hóa (không có nội dung tin nhắn hay chi tiết kỹ thuật). */
  errors: z.array(z.object({ code: z.string(), count: z.int() })),
  unanswered: z.array(z.object({ reason: UnansweredReasonSchema, count: z.int() })),
  byPromptVersion: z.array(z.object({ promptVersion: z.string(), model: z.string(), turns: z.int() })),
});
export type AdminChatUsage = z.infer<typeof AdminChatUsageSchema>;

// ---------- Nhân viên ----------

export const AdminStaffSchema = z.object({
  staffId: Uuid,
  email: z.string(),
  displayName: z.string().nullable(),
  role: StaffRoleSchema,
  isActive: z.boolean(),
  createdAt: IsoDateTimeSchema,
  deactivatedAt: IsoDateTimeSchema.nullable(),
});
export type AdminStaff = z.infer<typeof AdminStaffSchema>;
export const AdminStaffListResponseSchema = z.object({ items: z.array(AdminStaffSchema) });

export const AdminStaffCreateSchema = z.strictObject({
  /** id người dùng trong Supabase Auth (auth.users.id). Tài khoản đăng nhập tạo ở Supabase; ở đây chỉ cấp quyền. */
  staffId: Uuid,
  email: z.email().max(254),
  displayName: z.string().trim().min(1).max(100).nullable().default(null),
  role: StaffRoleSchema,
});
export const AdminStaffUpdateSchema = z
  .strictObject({
    role: StaffRoleSchema.optional(),
    isActive: z.boolean().optional(),
    displayName: z.string().trim().min(1).max(100).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });

// ---------- Nhật ký ----------

export const AdminAuditItemSchema = z.object({
  auditId: Uuid,
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  actor: StaffRefSchema.nullable(),
  actorType: z.enum(['staff', 'system']),
  /** Đã được thiết kế không chứa PII của khách. */
  metadata: z.record(z.string(), z.unknown()),
  requestId: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export const AdminAuditQuerySchema = z.strictObject({
  entityType: z.string().min(1).max(60).optional(),
  entityId: z.string().min(1).max(200).optional(),
  action: z.string().min(1).max(100).optional(),
  cursor: Cursor,
  limit: Limit(100, 50),
});
export type AdminAuditQuery = z.output<typeof AdminAuditQuerySchema>;
export const AdminAuditListResponseSchema = Page(AdminAuditItemSchema);
