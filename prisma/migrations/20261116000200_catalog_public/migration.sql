-- Catalog công khai: tìm kiếm có/không dấu, bộ đệm giá theo hợp đồng ProductOffer mới, allowlist link mua.
-- Phần 1 do Prisma sinh (scripts/db/migration-diff.mjs). Phần 2 viết tay.

-- ---------- Phần 1 ----------
-- CreateEnum
CREATE TYPE "app"."OfferStockStatus" AS ENUM ('IN_STOCK', 'OUT_OF_STOCK', 'UNKNOWN');

-- AlterTable
ALTER TABLE "app"."OfferCache" DROP COLUMN "availability",
ADD COLUMN     "stockStatus" "app"."OfferStockStatus" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "unavailableReason" TEXT;

-- AlterTable
ALTER TABLE "app"."ProductRevision" ADD COLUMN     "searchText" TEXT NOT NULL DEFAULT '';

-- DropEnum
DROP TYPE "app"."OfferAvailability";

-- ---------- Phần 2 (viết tay) ----------

-- Link mua chỉ là trang sản phẩm HWIN. Khớp PURCHASE_URL_SOURCES trong src/lib/allowlist.ts.
ALTER TABLE app."Product"
  ADD CONSTRAINT "Product_externalProductUrl_check"
    CHECK ("externalProductUrl" ~ '^https://hwingroup\.com/san-pham/[^?#[:space:]]+$' AND "externalProductUrl" !~ '\.\.');

ALTER TABLE app."OfferCache"
  ADD CONSTRAINT "OfferCache_currency_check" CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "OfferCache_reason_check" CHECK ("hasOffer" OR "unavailableReason" IS NOT NULL);

-- searchText là một phần nội dung phiên bản: khóa cùng các cột nội dung khi rời DRAFT.
CREATE OR REPLACE FUNCTION app.guard_product_revision()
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
  IF (NEW."productId", NEW."revisionNumber", NEW."createdById", NEW."createdAt")
     IS DISTINCT FROM (OLD."productId", OLD."revisionNumber", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'Không được đổi định danh của phiên bản' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'DRAFT' AND
     (NEW.name, NEW.brand, NEW."shortDescription", NEW.description, NEW."searchText", NEW.attributes, NEW.images, NEW."sourceSnapshotId", NEW."changeNote")
     IS DISTINCT FROM
     (OLD.name, OLD.brand, OLD."shortDescription", OLD.description, OLD."searchText", OLD.attributes, OLD.images, OLD."sourceSnapshotId", OLD."changeNote") THEN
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
-- CREATE OR REPLACE giữ nguyên quyền đã cấp; khẳng định lại cho rõ.
REVOKE ALL ON FUNCTION app.guard_product_revision() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.guard_product_revision() TO hwin_app;
