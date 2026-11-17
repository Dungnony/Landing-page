-- Vận hành: thời hạn lưu dữ liệu (retention).
-- - Lead: ẩn danh hóa (không xóa) khi hết thời hạn lưu hoặc theo yêu cầu của khách. hwin_app vẫn KHÔNG có quyền DELETE trên Lead.
-- - LeadNote: chỉ được đổi nội dung thành dấu ẩn danh (không sửa khác, không xóa).
-- - AnalyticsEvent: chỉ được xóa bản ghi cũ hơn 30 ngày (retention), không sửa.
-- Tương thích ngược: chỉ THÊM cột / quyền / trigger; phiên bản ứng dụng trước vẫn chạy được trên schema này.

-- Phần 1 (Prisma)
ALTER TABLE "app"."Lead" ADD COLUMN     "anonymizedAt" TIMESTAMPTZ(3);

-- ===================== Phần 2 (viết tay) =====================
ALTER TABLE app."Lead"
  ADD CONSTRAINT "Lead_anonymized_check" CHECK (
    "anonymizedAt" IS NULL
    OR ("fullName" = '[đã ẩn danh]' AND phone = '0000000000' AND email IS NULL AND message IS NULL)
  );

-- Đã ẩn danh thì không ghi lại thông tin cá nhân vào bản ghi đó.
CREATE FUNCTION app.guard_lead_anonymized()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD."anonymizedAt" IS NOT NULL AND (NEW."anonymizedAt" IS DISTINCT FROM OLD."anonymizedAt"
     OR (NEW."fullName", NEW.phone, NEW.email, NEW.message) IS DISTINCT FROM (OLD."fullName", OLD.phone, OLD.email, OLD.message)) THEN
    RAISE EXCEPTION 'Yêu cầu đã ẩn danh hóa, không khôi phục thông tin cá nhân' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER lead_anonymized_guard
  BEFORE UPDATE ON app."Lead"
  FOR EACH ROW EXECUTE FUNCTION app.guard_lead_anonymized();

-- LeadNote: thay trigger chỉ-thêm bằng trigger cho phép DUY NHẤT việc thay nội dung bằng dấu ẩn danh.
DROP TRIGGER lead_note_append_only ON app."LeadNote";

CREATE FUNCTION app.guard_lead_note()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LeadNote không được xóa' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.body <> '[đã ẩn danh]'
     OR (NEW.id, NEW."leadId", NEW."authorId", NEW."createdAt") IS DISTINCT FROM (OLD.id, OLD."leadId", OLD."authorId", OLD."createdAt") THEN
    RAISE EXCEPTION 'LeadNote chỉ được thay nội dung bằng dấu ẩn danh' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER lead_note_guard
  BEFORE UPDATE OR DELETE ON app."LeadNote"
  FOR EACH ROW EXECUTE FUNCTION app.guard_lead_note();

GRANT UPDATE (body) ON app."LeadNote" TO hwin_app;
CREATE POLICY hwin_app_update ON app."LeadNote" FOR UPDATE TO hwin_app USING (true) WITH CHECK (true);

-- AnalyticsEvent: cho xóa theo retention (chỉ bản ghi cũ hơn 30 ngày), vẫn không sửa.
DROP TRIGGER analytics_event_append_only ON app."AnalyticsEvent";

CREATE FUNCTION app.guard_analytics_event()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'AnalyticsEvent không được sửa' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD."createdAt" > now() - interval '30 days' THEN
    RAISE EXCEPTION 'Chỉ xóa sự kiện cũ hơn 30 ngày' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN OLD;
END
$$;

CREATE TRIGGER analytics_event_guard
  BEFORE UPDATE OR DELETE ON app."AnalyticsEvent"
  FOR EACH ROW EXECUTE FUNCTION app.guard_analytics_event();

GRANT DELETE ON app."AnalyticsEvent" TO hwin_app;
CREATE POLICY hwin_app_delete ON app."AnalyticsEvent" FOR DELETE TO hwin_app USING (true);

REVOKE ALL ON FUNCTION app.guard_lead_anonymized(), app.guard_lead_note(), app.guard_analytics_event() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.guard_lead_anonymized(), app.guard_lead_note(), app.guard_analytics_event() TO hwin_app;
