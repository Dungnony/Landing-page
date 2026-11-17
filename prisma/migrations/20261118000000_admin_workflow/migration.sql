-- Trang quản trị: cờ dữ liệu chặn xuất bản, ghi chú nội bộ cho lead, trạng thái lead mới,
-- phạm vi tri thức theo danh mục, xem xét câu hỏi chat chưa trả lời được.
-- Phần 1 dựa trên SQL do Prisma sinh (scripts/db/migration-diff.mjs), có sửa tay phần đổi enum LeadStatus để chuyển dữ liệu cũ.

-- ---------- Enum mới ----------
CREATE TYPE "app"."LeadCloseReason" AS ENUM ('RESOLVED', 'NO_RESPONSE', 'NOT_INTERESTED', 'DUPLICATE', 'SPAM');
CREATE TYPE "app"."ContentIssueKind" AS ENUM ('MISSING', 'CONFLICT', 'NEEDS_VERIFICATION', 'SUSPICIOUS_TEXT');
CREATE TYPE "app"."ContentIssueStatus" AS ENUM ('OPEN', 'RESOLVED');

-- ---------- Lead: NEW / ASSIGNED / CONTACTED / CLOSED ----------
ALTER TABLE "app"."Lead" DROP CONSTRAINT "Lead_closed_check";
ALTER TABLE "app"."Lead" ADD COLUMN "closeReason" "app"."LeadCloseReason",
ADD COLUMN "contactedAt" TIMESTAMPTZ(3),
ADD COLUMN "contactedById" UUID;

CREATE TYPE "app"."LeadStatus_new" AS ENUM ('NEW', 'ASSIGNED', 'CONTACTED', 'CLOSED');
ALTER TABLE "app"."Lead" ALTER COLUMN "status" DROP DEFAULT;
-- Dữ liệu cũ: IN_PROGRESS -> ASSIGNED nếu có người phụ trách, không thì NEW (không suy ra là đã liên hệ);
-- SPAM -> CLOSED với lý do SPAM; CLOSED cũ không có lý do -> RESOLVED.
ALTER TABLE "app"."Lead" ALTER COLUMN "status" TYPE "app"."LeadStatus_new" USING (
  CASE "status"::text
    WHEN 'IN_PROGRESS' THEN CASE WHEN "assignedToId" IS NULL THEN 'NEW' ELSE 'ASSIGNED' END
    WHEN 'SPAM' THEN 'CLOSED'
    ELSE "status"::text
  END::"app"."LeadStatus_new"
);
UPDATE "app"."Lead" SET "closeReason" = 'RESOLVED' WHERE "status" = 'CLOSED' AND "closeReason" IS NULL;
ALTER TYPE "app"."LeadStatus" RENAME TO "LeadStatus_old";
ALTER TYPE "app"."LeadStatus_new" RENAME TO "LeadStatus";
DROP TYPE "app"."LeadStatus_old";
ALTER TABLE "app"."Lead" ALTER COLUMN "status" SET DEFAULT 'NEW';

-- ---------- Cột mới ----------
ALTER TABLE "app"."ChatTurn" ADD COLUMN "faqEntryId" UUID,
ADD COLUMN "reviewNote" TEXT,
ADD COLUMN "reviewedAt" TIMESTAMPTZ(3),
ADD COLUMN "reviewedById" UUID,
ADD COLUMN "toolErrors" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "app"."KnowledgeEntry" ADD COLUMN "categoryId" UUID;

-- ---------- Bảng mới ----------
CREATE TABLE "app"."LeadNote" (
    "id" UUID NOT NULL,
    "leadId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "app"."ContentIssue" (
    "id" UUID NOT NULL,
    "productId" UUID,
    "knowledgeEntryId" UUID,
    "code" TEXT NOT NULL,
    "kind" "app"."ContentIssueKind" NOT NULL,
    "field" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '[]',
    "blocking" BOOLEAN NOT NULL,
    "status" "app"."ContentIssueStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ContentIssue_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LeadNote_leadId_createdAt_idx" ON "app"."LeadNote"("leadId", "createdAt");
CREATE INDEX "ContentIssue_status_blocking_idx" ON "app"."ContentIssue"("status", "blocking");
CREATE UNIQUE INDEX "ContentIssue_productId_code_key" ON "app"."ContentIssue"("productId", "code");
CREATE UNIQUE INDEX "ContentIssue_knowledgeEntryId_code_key" ON "app"."ContentIssue"("knowledgeEntryId", "code");
CREATE INDEX "ChatTurn_createdAt_idx" ON "app"."ChatTurn"("createdAt");
CREATE INDEX "KnowledgeEntry_categoryId_idx" ON "app"."KnowledgeEntry"("categoryId");

ALTER TABLE "app"."KnowledgeEntry" ADD CONSTRAINT "KnowledgeEntry_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "app"."Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."Lead" ADD CONSTRAINT "Lead_contactedById_fkey" FOREIGN KEY ("contactedById") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."ChatTurn" ADD CONSTRAINT "ChatTurn_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."ChatTurn" ADD CONSTRAINT "ChatTurn_faqEntryId_fkey" FOREIGN KEY ("faqEntryId") REFERENCES "app"."KnowledgeEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."LeadNote" ADD CONSTRAINT "LeadNote_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "app"."Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."LeadNote" ADD CONSTRAINT "LeadNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."ContentIssue" ADD CONSTRAINT "ContentIssue_productId_fkey" FOREIGN KEY ("productId") REFERENCES "app"."Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."ContentIssue" ADD CONSTRAINT "ContentIssue_knowledgeEntryId_fkey" FOREIGN KEY ("knowledgeEntryId") REFERENCES "app"."KnowledgeEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."ContentIssue" ADD CONSTRAINT "ContentIssue_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "app"."ContentIssue" ADD CONSTRAINT "ContentIssue_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "app"."StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===================== Phần 2 (viết tay) =====================

-- ---------- Ràng buộc ----------
ALTER TABLE app."Lead"
  -- Đã phân công / đã liên hệ thì phải có người phụ trách.
  ADD CONSTRAINT "Lead_assigned_check" CHECK (status NOT IN ('ASSIGNED', 'CONTACTED') OR "assignedToId" IS NOT NULL),
  -- Đã liên hệ phải có nhân viên tự đánh dấu (hệ thống không tự đặt).
  ADD CONSTRAINT "Lead_contacted_check" CHECK (status <> 'CONTACTED' OR ("contactedById" IS NOT NULL AND "contactedAt" IS NOT NULL)),
  ADD CONSTRAINT "Lead_contacted_pair_check" CHECK (("contactedById" IS NULL) = ("contactedAt" IS NULL)),
  ADD CONSTRAINT "Lead_closed_check" CHECK (status <> 'CLOSED' OR ("closedAt" IS NOT NULL AND "closeReason" IS NOT NULL)),
  ADD CONSTRAINT "Lead_open_check" CHECK (status = 'CLOSED' OR ("closedAt" IS NULL AND "closeReason" IS NULL));

ALTER TABLE app."LeadNote"
  ADD CONSTRAINT "LeadNote_body_check" CHECK (length(btrim(body)) BETWEEN 1 AND 2000);

ALTER TABLE app."KnowledgeEntry"
  -- Phạm vi: một sản phẩm, một danh mục, hoặc chung (cả hai null). Không được cả hai.
  ADD CONSTRAINT "KnowledgeEntry_scope_check" CHECK (num_nonnulls("productId", "categoryId") <= 1);

ALTER TABLE app."ContentIssue"
  ADD CONSTRAINT "ContentIssue_target_check" CHECK (num_nonnulls("productId", "knowledgeEntryId") = 1),
  -- Mọi cờ trừ MISSING đều chặn duyệt / xuất bản.
  ADD CONSTRAINT "ContentIssue_blocking_check" CHECK (blocking = (kind <> 'MISSING')),
  ADD CONSTRAINT "ContentIssue_text_check" CHECK (length(btrim(code)) > 0 AND length(btrim(field)) > 0 AND length(btrim(detail)) > 0),
  ADD CONSTRAINT "ContentIssue_evidence_check" CHECK (jsonb_typeof(evidence) = 'array'),
  -- Đóng cờ phải có ghi chú (ít nhất 5 ký tự), người duyệt và thời điểm. Cờ mở không có các trường này.
  ADD CONSTRAINT "ContentIssue_resolved_check" CHECK (
    (status = 'RESOLVED' AND length(btrim(coalesce(resolution, ''))) >= 5 AND "resolvedById" IS NOT NULL AND "resolvedAt" IS NOT NULL)
    OR (status = 'OPEN' AND resolution IS NULL AND "resolvedById" IS NULL AND "resolvedAt" IS NULL)
  );

ALTER TABLE app."ChatTurn"
  ADD CONSTRAINT "ChatTurn_tool_errors_check" CHECK ("toolErrors" >= 0),
  ADD CONSTRAINT "ChatTurn_review_check" CHECK (("reviewedAt" IS NULL) = ("reviewedById" IS NULL)),
  ADD CONSTRAINT "ChatTurn_faq_check" CHECK ("faqEntryId" IS NULL OR "reviewedAt" IS NOT NULL);

-- ---------- Quyền và RLS ----------
GRANT SELECT, INSERT, UPDATE ON app."ContentIssue" TO hwin_app;
-- Ghi chú nội bộ: chỉ đọc và thêm.
GRANT SELECT, INSERT ON app."LeadNote" TO hwin_app;

ALTER TABLE app."ContentIssue" ENABLE ROW LEVEL SECURITY;
CREATE POLICY hwin_app_all ON app."ContentIssue" FOR ALL TO hwin_app USING (true) WITH CHECK (true);
ALTER TABLE app."LeadNote" ENABLE ROW LEVEL SECURITY;
CREATE POLICY hwin_app_select ON app."LeadNote" FOR SELECT TO hwin_app USING (true);
CREATE POLICY hwin_app_insert ON app."LeadNote" FOR INSERT TO hwin_app WITH CHECK (true);

-- Phòng khi Supabase đã cấp quyền mặc định cho các role công khai.
REVOKE ALL ON app."ContentIssue", app."LeadNote" FROM anon, authenticated, service_role;

CREATE TRIGGER lead_note_append_only
  BEFORE UPDATE OR DELETE ON app."LeadNote"
  FOR EACH ROW EXECUTE FUNCTION app.reject_modification();

-- ---------- Cờ dữ liệu: không xóa; đã đóng thì không sửa, không mở lại ----------
CREATE FUNCTION app.guard_content_issue()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ContentIssue không được xóa (giữ lịch sử)' USING ERRCODE = 'restrict_violation';
  END IF;
  IF (NEW."productId", NEW."knowledgeEntryId", NEW.code, NEW.kind, NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM (OLD."productId", OLD."knowledgeEntryId", OLD.code, OLD.kind, OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'Không được đổi định danh của cờ dữ liệu' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'RESOLVED' THEN
    RAISE EXCEPTION 'Cờ đã đóng không sửa được; hãy tạo cờ mới' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER content_issue_guard
  BEFORE UPDATE OR DELETE ON app."ContentIssue"
  FOR EACH ROW EXECUTE FUNCTION app.guard_content_issue();

-- ---------- Chặn duyệt / xuất bản khi còn cờ chặn đang mở ----------
-- Kiểm tra ở database (không chỉ ở service): request trực tiếp hay script cũng không vượt qua được.
CREATE FUNCTION app.block_publication_with_open_issues()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  open_count integer;
BEGIN
  IF NEW.status IN ('APPROVED', 'PUBLISHED') AND NEW.status IS DISTINCT FROM OLD.status THEN
    IF TG_TABLE_NAME = 'ProductRevision' THEN
      SELECT count(*) INTO open_count FROM app."ContentIssue"
        WHERE "productId" = NEW."productId" AND status = 'OPEN' AND blocking;
    ELSE
      SELECT count(*) INTO open_count FROM app."ContentIssue"
        WHERE "knowledgeEntryId" = NEW."entryId" AND status = 'OPEN' AND blocking;
    END IF;
    IF open_count > 0 THEN
      RAISE EXCEPTION 'Còn % cờ dữ liệu chưa giải quyết', open_count USING ERRCODE = 'check_violation', HINT = 'open_blocking_issues';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER product_revision_open_issues
  BEFORE UPDATE OF status ON app."ProductRevision"
  FOR EACH ROW EXECUTE FUNCTION app.block_publication_with_open_issues();

CREATE TRIGGER knowledge_version_open_issues
  BEFORE UPDATE OF status ON app."KnowledgeVersion"
  FOR EACH ROW EXECUTE FUNCTION app.block_publication_with_open_issues();

REVOKE ALL ON FUNCTION app.guard_content_issue(), app.block_publication_with_open_issues() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.guard_content_issue(), app.block_publication_with_open_issues() TO hwin_app;
