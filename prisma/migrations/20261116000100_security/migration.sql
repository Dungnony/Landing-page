-- Ranh giới bảo mật của database. Viết tay; Prisma không quản lý role, quyền, RLS, trigger, CHECK.
-- Giải thích: docs/DATABASE.md.
--
-- Mô hình:
--   * Migration chạy bằng role chủ sở hữu (postgres trên Supabase) qua DIRECT_URL.
--   * Ứng dụng chạy bằng role hwin_app (không superuser, không BYPASSRLS) qua DATABASE_URL.
--   * anon / authenticated / service_role (role của Supabase Data API) KHÔNG có quyền gì trên schema app.
--   * Phân quyền theo nhân viên nằm ở mã ứng dụng (requireStaff). Kết nối Prisma không mang auth.uid(),
--     nên RLS ở đây KHÔNG phân biệt người dùng; nó chỉ là lớp chặn thêm nếu ai đó lỡ cấp quyền cho role khác.

-- ---------------------------------------------------------------------------
-- 1. Role runtime
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hwin_app') THEN
    -- NOLOGIN: mật khẩu và quyền đăng nhập được bật thủ công, không nằm trong repository (docs/DATABASE.md).
    CREATE ROLE hwin_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 2. Thu hồi mọi quyền của PUBLIC và các role Data API
-- ---------------------------------------------------------------------------
REVOKE ALL ON SCHEMA app FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA app FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA app FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA app FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA app FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA app FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM %I', r);
    END IF;
  END LOOP;
END
$$;

-- Bảng lịch sử migration của Prisma có thể nằm trong schema public (được Data API expose, và Supabase
-- mặc định cấp quyền cho anon trên bảng mới ở public). Chặn truy cập bảng này.
DO $$
DECLARE
  t record;
  r text;
BEGIN
  FOR t IN SELECT schemaname, tablename FROM pg_tables WHERE tablename = '_prisma_migrations' LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', t.schemaname, t.tablename);
    EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM PUBLIC', t.schemaname, t.tablename);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM %I', t.schemaname, t.tablename, r);
      END IF;
    END LOOP;
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- 3. Quyền tối thiểu cho hwin_app (không DDL, không TRUNCATE, DELETE chỉ ở bảng tạm thời)
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA app TO hwin_app;

GRANT SELECT, INSERT, UPDATE ON
  app."StaffProfile",
  app."Category",
  app."Product",
  app."ProductRevision",
  app."KnowledgeEntry",
  app."KnowledgeVersion",
  app."Lead",
  app."ChatTurn"
TO hwin_app;

-- Bất biến: chỉ đọc và thêm.
GRANT SELECT, INSERT ON
  app."SourceSnapshot",
  app."ChatMessage",
  app."AuditLog"
TO hwin_app;

-- Dữ liệu tạm thời, được dọn định kỳ.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  app."OfferCache",
  app."ChatSession",
  app."UsageBucket"
TO hwin_app;

-- ---------------------------------------------------------------------------
-- 4. RLS: bật trên mọi bảng. Policy chỉ cho hwin_app; role khác (kể cả nếu lỡ được cấp quyền) không thấy dòng nào.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'StaffProfile', 'SourceSnapshot', 'Category', 'Product', 'ProductRevision', 'KnowledgeEntry',
    'KnowledgeVersion', 'OfferCache', 'Lead', 'ChatSession', 'ChatTurn', 'ChatMessage', 'UsageBucket'
  ] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY hwin_app_all ON app.%I FOR ALL TO hwin_app USING (true) WITH CHECK (true)', t);
  END LOOP;
END
$$;

ALTER TABLE app."AuditLog" ENABLE ROW LEVEL SECURITY;
CREATE POLICY hwin_app_select ON app."AuditLog" FOR SELECT TO hwin_app USING (true);
CREATE POLICY hwin_app_insert ON app."AuditLog" FOR INSERT TO hwin_app WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- 5. Ràng buộc dữ liệu
-- ---------------------------------------------------------------------------
-- Phiên bản đã duyệt / xuất bản phải có người duyệt / xuất bản là nhân viên (FK tới StaffProfile): AI không tự duyệt.
ALTER TABLE app."ProductRevision"
  ADD CONSTRAINT "ProductRevision_approval_check"
    CHECK (status NOT IN ('APPROVED', 'PUBLISHED') OR ("approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL)),
  ADD CONSTRAINT "ProductRevision_publication_check"
    CHECK (status <> 'PUBLISHED' OR ("publishedById" IS NOT NULL AND "publishedAt" IS NOT NULL)),
  ADD CONSTRAINT "ProductRevision_archive_check"
    CHECK (status <> 'ARCHIVED' OR "archivedAt" IS NOT NULL),
  ADD CONSTRAINT "ProductRevision_number_check" CHECK ("revisionNumber" >= 1),
  ADD CONSTRAINT "ProductRevision_json_check"
    CHECK (jsonb_typeof(attributes) = 'array' AND jsonb_typeof(images) = 'array');

ALTER TABLE app."KnowledgeVersion"
  ADD CONSTRAINT "KnowledgeVersion_approval_check"
    CHECK (status NOT IN ('APPROVED', 'PUBLISHED') OR ("approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL)),
  ADD CONSTRAINT "KnowledgeVersion_publication_check"
    CHECK (status <> 'PUBLISHED' OR ("publishedById" IS NOT NULL AND "publishedAt" IS NOT NULL)),
  ADD CONSTRAINT "KnowledgeVersion_archive_check"
    CHECK (status <> 'ARCHIVED' OR "archivedAt" IS NOT NULL),
  ADD CONSTRAINT "KnowledgeVersion_number_check" CHECK ("versionNumber" >= 1);

-- Danh mục không có phiên bản nên không dùng trạng thái APPROVED.
ALTER TABLE app."Category"
  ADD CONSTRAINT "Category_status_check" CHECK (status <> 'APPROVED'),
  ADD CONSTRAINT "Category_published_check" CHECK (status <> 'PUBLISHED' OR "publishedAt" IS NOT NULL);

ALTER TABLE app."Lead"
  ADD CONSTRAINT "Lead_fullName_check" CHECK (length(btrim("fullName")) >= 2),
  ADD CONSTRAINT "Lead_phone_check" CHECK ("phone" ~ '^(\+84|0)[0-9]{9,10}$'),
  ADD CONSTRAINT "Lead_privacyVersion_check" CHECK (length(btrim("privacyVersion")) > 0),
  ADD CONSTRAINT "Lead_closed_check" CHECK (status NOT IN ('CLOSED', 'SPAM') OR "closedAt" IS NOT NULL);

ALTER TABLE app."OfferCache"
  ADD CONSTRAINT "OfferCache_offer_check"
    CHECK (NOT "hasOffer" OR ("priceAmount" IS NOT NULL AND currency IS NOT NULL)),
  ADD CONSTRAINT "OfferCache_amount_check"
    CHECK (("priceAmount" IS NULL OR "priceAmount" >= 0) AND ("regularPriceAmount" IS NULL OR "regularPriceAmount" >= 0)),
  ADD CONSTRAINT "OfferCache_expiry_check" CHECK ("expiresAt" > "fetchedAt");

ALTER TABLE app."ChatTurn"
  ADD CONSTRAINT "ChatTurn_completed_check"
    CHECK (status NOT IN ('COMPLETED', 'FAILED') OR "completedAt" IS NOT NULL);

ALTER TABLE app."ChatSession"
  ADD CONSTRAINT "ChatSession_expiry_check" CHECK ("expiresAt" > "createdAt");

ALTER TABLE app."UsageBucket"
  ADD CONSTRAINT "UsageBucket_count_check" CHECK ("count" >= 0);

ALTER TABLE app."StaffProfile"
  ADD CONSTRAINT "StaffProfile_deactivated_check" CHECK ("isActive" OR "deactivatedAt" IS NOT NULL);

-- ---------------------------------------------------------------------------
-- 6. Trigger: giữ lịch sử, không ghi đè
-- ---------------------------------------------------------------------------

-- Chuyển trạng thái hợp lệ của nội dung có phiên bản.
CREATE FUNCTION app.content_transition_allowed(old_status app."ContentStatus", new_status app."ContentStatus")
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT old_status = new_status
      OR (old_status = 'DRAFT' AND new_status IN ('APPROVED', 'ARCHIVED'))
      OR (old_status = 'APPROVED' AND new_status IN ('PUBLISHED', 'ARCHIVED'))
      OR (old_status = 'PUBLISHED' AND new_status = 'ARCHIVED');
$$;

CREATE FUNCTION app.guard_product_revision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ProductRevision không được xóa (giữ lịch sử)' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NOT app.content_transition_allowed(OLD.status, NEW.status) THEN
    RAISE EXCEPTION 'Chuyển trạng thái không hợp lệ: % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  -- Định danh và người tạo không bao giờ đổi.
  IF (NEW."productId", NEW."revisionNumber", NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM (OLD."productId", OLD."revisionNumber", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'Không được đổi định danh của phiên bản' USING ERRCODE = 'check_violation';
  END IF;
  -- Nội dung chỉ sửa được khi đang DRAFT.
  IF OLD.status <> 'DRAFT' AND
     (NEW.name, NEW.brand, NEW."shortDescription", NEW.description, NEW.attributes, NEW.images, NEW."sourceSnapshotId", NEW."changeNote")
     IS DISTINCT FROM
     (OLD.name, OLD.brand, OLD."shortDescription", OLD.description, OLD.attributes, OLD.images, OLD."sourceSnapshotId", OLD."changeNote") THEN
    RAISE EXCEPTION 'Nội dung phiên bản % đã khóa; hãy tạo phiên bản mới', OLD.status USING ERRCODE = 'check_violation';
  END IF;
  -- Dấu vết duyệt / xuất bản / lưu trữ đã ghi thì không sửa.
  IF (OLD."approvedById" IS NOT NULL AND (NEW."approvedById", NEW."approvedAt") IS DISTINCT FROM (OLD."approvedById", OLD."approvedAt"))
     OR (OLD."publishedById" IS NOT NULL AND (NEW."publishedById", NEW."publishedAt") IS DISTINCT FROM (OLD."publishedById", OLD."publishedAt"))
     OR (OLD."archivedAt" IS NOT NULL AND NEW."archivedAt" IS DISTINCT FROM OLD."archivedAt") THEN
    RAISE EXCEPTION 'Không được sửa dấu vết duyệt / xuất bản' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER product_revision_guard
  BEFORE UPDATE OR DELETE ON app."ProductRevision"
  FOR EACH ROW EXECUTE FUNCTION app.guard_product_revision();

CREATE FUNCTION app.guard_knowledge_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'KnowledgeVersion không được xóa (giữ lịch sử)' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NOT app.content_transition_allowed(OLD.status, NEW.status) THEN
    RAISE EXCEPTION 'Chuyển trạng thái không hợp lệ: % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW."entryId", NEW."versionNumber", NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM (OLD."entryId", OLD."versionNumber", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'Không được đổi định danh của phiên bản' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'DRAFT' AND
     (NEW.title, NEW.content, NEW."sourceUrl", NEW."sourceSection", NEW."sourceSnapshotId", NEW."changeNote")
     IS DISTINCT FROM
     (OLD.title, OLD.content, OLD."sourceUrl", OLD."sourceSection", OLD."sourceSnapshotId", OLD."changeNote") THEN
    RAISE EXCEPTION 'Nội dung phiên bản % đã khóa; hãy tạo phiên bản mới', OLD.status USING ERRCODE = 'check_violation';
  END IF;
  IF (OLD."approvedById" IS NOT NULL AND (NEW."approvedById", NEW."approvedAt") IS DISTINCT FROM (OLD."approvedById", OLD."approvedAt"))
     OR (OLD."publishedById" IS NOT NULL AND (NEW."publishedById", NEW."publishedAt") IS DISTINCT FROM (OLD."publishedById", OLD."publishedAt"))
     OR (OLD."archivedAt" IS NOT NULL AND NEW."archivedAt" IS DISTINCT FROM OLD."archivedAt") THEN
    RAISE EXCEPTION 'Không được sửa dấu vết duyệt / xuất bản' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER knowledge_version_guard
  BEFORE UPDATE OR DELETE ON app."KnowledgeVersion"
  FOR EACH ROW EXECUTE FUNCTION app.guard_knowledge_version();

-- Mỗi sản phẩm có tối đa một phiên bản PUBLISHED; con trỏ publishedRevisionId trỏ đúng phiên bản đó và phiên bản thuộc sản phẩm này.
-- Kiểm tra khi COMMIT (deferred) để đổi phiên bản xuất bản trong một transaction.
CREATE FUNCTION app.check_product_publication()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  pid uuid;
BEGIN
  -- Tách IF: plpgsql phân giải mọi trường NEW trong một biểu thức, kể cả nhánh không chạy.
  IF TG_TABLE_NAME = 'Product' THEN
    pid := NEW.id;
  ELSE
    pid := NEW."productId";
  END IF;
  IF EXISTS (
    SELECT 1 FROM app."Product" p
    JOIN app."ProductRevision" r ON r.id = p."publishedRevisionId"
    WHERE p.id = pid AND (r.status <> 'PUBLISHED' OR r."productId" <> p.id)
  ) THEN
    RAISE EXCEPTION 'Sản phẩm % trỏ tới phiên bản chưa PUBLISHED hoặc của sản phẩm khác', pid USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM app."ProductRevision" r
    JOIN app."Product" p ON p.id = r."productId"
    WHERE r."productId" = pid AND r.status = 'PUBLISHED' AND p."publishedRevisionId" IS DISTINCT FROM r.id
  ) THEN
    RAISE EXCEPTION 'Sản phẩm % có phiên bản PUBLISHED không phải phiên bản đang xuất bản', pid USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER product_publication_on_product
  AFTER INSERT OR UPDATE ON app."Product"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.check_product_publication();

CREATE CONSTRAINT TRIGGER product_publication_on_revision
  AFTER INSERT OR UPDATE ON app."ProductRevision"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.check_product_publication();

CREATE FUNCTION app.check_knowledge_publication()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  eid uuid;
BEGIN
  IF TG_TABLE_NAME = 'KnowledgeEntry' THEN
    eid := NEW.id;
  ELSE
    eid := NEW."entryId";
  END IF;
  IF EXISTS (
    SELECT 1 FROM app."KnowledgeEntry" e
    JOIN app."KnowledgeVersion" v ON v.id = e."publishedVersionId"
    WHERE e.id = eid AND (v.status <> 'PUBLISHED' OR v."entryId" <> e.id)
  ) THEN
    RAISE EXCEPTION 'Mục tri thức % trỏ tới phiên bản chưa PUBLISHED hoặc của mục khác', eid USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM app."KnowledgeVersion" v
    JOIN app."KnowledgeEntry" e ON e.id = v."entryId"
    WHERE v."entryId" = eid AND v.status = 'PUBLISHED' AND e."publishedVersionId" IS DISTINCT FROM v.id
  ) THEN
    RAISE EXCEPTION 'Mục tri thức % có phiên bản PUBLISHED không phải phiên bản đang xuất bản', eid USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER knowledge_publication_on_entry
  AFTER INSERT OR UPDATE ON app."KnowledgeEntry"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.check_knowledge_publication();

CREATE CONSTRAINT TRIGGER knowledge_publication_on_version
  AFTER INSERT OR UPDATE ON app."KnowledgeVersion"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.check_knowledge_publication();

-- Bảng chỉ-thêm: chặn sửa/xóa kể cả với role chủ sở hữu (TRUNCATE vẫn cần quyền chủ sở hữu).
CREATE FUNCTION app.reject_modification()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Bảng % chỉ cho phép thêm dòng', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END
$$;

CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE OR DELETE ON app."AuditLog"
  FOR EACH ROW EXECUTE FUNCTION app.reject_modification();

CREATE TRIGGER source_snapshot_append_only
  BEFORE UPDATE OR DELETE ON app."SourceSnapshot"
  FOR EACH ROW EXECUTE FUNCTION app.reject_modification();

-- Hàm trigger chạy với quyền của người gọi (hwin_app). Hàm kiểm tra cần đọc bảng nên cấp EXECUTE tường minh.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  app.content_transition_allowed(app."ContentStatus", app."ContentStatus"),
  app.guard_product_revision(),
  app.guard_knowledge_version(),
  app.check_product_publication(),
  app.check_knowledge_publication(),
  app.reject_modification()
TO hwin_app;
