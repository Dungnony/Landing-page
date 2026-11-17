-- Sửa lỗi phát hiện khi kiểm thử (QA): idempotency cho yêu cầu tư vấn; sự kiện analytics tối thiểu (không PII).
-- Phần 1 do Prisma sinh (scripts/db/migration-diff.mjs).

-- CreateEnum
CREATE TYPE "app"."AnalyticsEventName" AS ENUM ('PRODUCT_VIEW', 'CHAT_OPEN', 'PURCHASE_CLICK', 'LEAD_SUBMIT_SUCCESS');

-- AlterTable
ALTER TABLE "app"."Lead" ADD COLUMN     "clientRequestId" UUID,
ADD COLUMN     "requestHash" CHAR(64);

-- CreateTable
CREATE TABLE "app"."AnalyticsEvent" (
    "id" UUID NOT NULL,
    "name" "app"."AnalyticsEventName" NOT NULL,
    "productKey" TEXT,
    "categoryKey" TEXT,
    "pagePath" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalyticsEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnalyticsEvent_name_createdAt_idx" ON "app"."AnalyticsEvent"("name", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_clientRequestId_key" ON "app"."Lead"("clientRequestId");

-- ===================== Phần 2 (viết tay) =====================
ALTER TABLE app."Lead"
  ADD CONSTRAINT "Lead_request_hash_check" CHECK ("clientRequestId" IS NULL OR "requestHash" IS NOT NULL);

-- Analytics: chỉ thêm, không định danh người dùng. Đường dẫn không chứa query string.
ALTER TABLE app."AnalyticsEvent"
  ADD CONSTRAINT "AnalyticsEvent_path_check" CHECK ("pagePath" IS NULL OR ("pagePath" ~ '^/[a-z0-9/_-]*$' AND length("pagePath") <= 200)),
  ADD CONSTRAINT "AnalyticsEvent_keys_check" CHECK (
    ("productKey" IS NULL OR "productKey" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
    AND ("categoryKey" IS NULL OR "categoryKey" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
  );

GRANT SELECT, INSERT ON app."AnalyticsEvent" TO hwin_app;
ALTER TABLE app."AnalyticsEvent" ENABLE ROW LEVEL SECURITY;
CREATE POLICY hwin_app_select ON app."AnalyticsEvent" FOR SELECT TO hwin_app USING (true);
CREATE POLICY hwin_app_insert ON app."AnalyticsEvent" FOR INSERT TO hwin_app WITH CHECK (true);
REVOKE ALL ON app."AnalyticsEvent" FROM anon, authenticated, service_role;

CREATE TRIGGER analytics_event_append_only
  BEFORE UPDATE OR DELETE ON app."AnalyticsEvent"
  FOR EACH ROW EXECUTE FUNCTION app.reject_modification();
