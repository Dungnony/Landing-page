# DATABASE & XÁC THỰC QUẢN TRỊ

Phiên bản 0.2 (2026-11-16). Nguồn sự thật: [`prisma/schema.prisma`](../prisma/schema.prisma) (bảng, quan hệ),
[`prisma/migrations/20261116000100_security`](../prisma/migrations/20261116000100_security/migration.sql) và [`20261116000200_catalog_public`](../prisma/migrations/20261116000200_catalog_public/migration.sql) (role, quyền, RLS, trigger, CHECK),
[`src/server/auth/permissions.ts`](../src/server/auth/permissions.ts) (ma trận quyền).

## 1. Ranh giới

```
Trình duyệt ──(khóa publishable)──> Supabase Auth        chỉ để đăng nhập nhân viên
Trình duyệt ──X──> Supabase Data API (PostgREST)          không đọc được schema app
Next.js Route Handler (server) ──Prisma, role hwin_app──> schema app
prisma migrate deploy (CI/thủ công) ──role postgres──> schema app
```

- **Mọi bảng nghiệp vụ nằm trong schema `app`**, không phải `public`. Supabase Data API mặc định chỉ expose `public` và `graphql_public`.
- **`anon`, `authenticated`, `service_role` không có quyền gì trên `app`**: không có `USAGE` trên schema, không có quyền trên bảng nào. Kể cả khi ai đó thêm `app` vào danh sách schema được expose, truy vấn vẫn bị từ chối (`permission denied for schema app`).
- Bảng `_prisma_migrations` (Prisma tạo ở `public`) bị thu hồi quyền của `anon`/`authenticated` và bật RLS.
- **Prisma chỉ chạy ở server**: mọi module trong `src/server` import `server-only`; ESLint chặn `src/components` import `@/server/*`.

### Về RLS: nói đúng phạm vi

- RLS **bật trên mọi bảng** trong `app`, với policy chỉ cho role `hwin_app` (`USING (true)`).
- `hwin_app` **không** có `BYPASSRLS`, nên RLS có áp dụng cho nó. Nhưng policy là "cho phép tất cả" với `hwin_app`: **RLS ở đây không phân biệt người dùng**.
- Lý do: Prisma kết nối bằng một role chung qua pooler; kết nối không mang `auth.uid()` hay JWT của người dùng. Viết policy dựa trên `auth.uid()` sẽ cho cảm giác an toàn giả.
- **Phân quyền theo người dùng nằm ở mã ứng dụng** (`requireStaff()`, mục 6), được kiểm tra ở mỗi request.
- RLS chỉ là lớp chặn thứ hai: nếu ai đó lỡ cấp quyền SELECT cho `anon`, `anon` vẫn không thấy dòng nào (có test).
- Role chủ sở hữu (`postgres`) bỏ qua RLS. Role này chỉ dùng để chạy migration và thao tác quản trị database thủ công, không dùng trong ứng dụng.

## 2. Sơ đồ quan hệ

```mermaid
erDiagram
  Category ||--o{ Product : "chứa"
  Product ||--o{ ProductRevision : "có các phiên bản"
  Product |o--o| ProductRevision : "publishedRevisionId (đang xuất bản)"
  Product ||--o| OfferCache : "giá đệm"
  Product |o--o{ KnowledgeEntry : "tri thức của sản phẩm"
  KnowledgeEntry ||--o{ KnowledgeVersion : "có các phiên bản"
  KnowledgeEntry |o--o| KnowledgeVersion : "publishedVersionId"
  SourceSnapshot |o--o{ ProductRevision : "nguồn"
  SourceSnapshot |o--o{ KnowledgeVersion : "nguồn"
  StaffProfile |o--o{ ProductRevision : "tạo / duyệt / xuất bản"
  StaffProfile |o--o{ KnowledgeVersion : "tạo / duyệt / xuất bản"
  StaffProfile |o--o{ Lead : "phụ trách"
  StaffProfile |o--o{ AuditLog : "thực hiện"
  Product |o--o{ Lead : "quan tâm"
  ChatSession |o--o{ Lead : "từ phiên chat"
  ChatSession ||--o{ ChatTurn : "có các lượt"
  ChatTurn ||--|{ ChatMessage : "câu hỏi + trả lời"
  ChatSession ||--o{ ChatMessage : ""
  UsageBucket {
    string scope
    char64 subjectHash
    timestamptz windowStart
    int count
  }
```

| Bảng | Vai trò | Ghi chú |
|---|---|---|
| `Category` | Danh mục | Không có phiên bản: `DRAFT`, `PUBLISHED`, `ARCHIVED`. `productType` (`HOUSEWARE`, `FOOD`) quyết định bộ thuộc tính hợp lệ. |
| `Product` | Định danh ổn định của sản phẩm | `productKey` (khóa API, không đổi), `slug` (URL, có thể đổi), `externalProductUrl` (trang HWIN; CHECK chỉ cho `https://hwingroup.com/san-pham/…`), `wooCommerceProductId` (nullable, chỉ gán sau khi nhân viên xác minh). Hiển thị công khai ⇔ `publishedRevisionId` khác null và danh mục `PUBLISHED`. |
| `ProductRevision` | Nội dung theo phiên bản | Tên, mô tả, thuộc tính (JSON có nguồn), ảnh (chỉ nguồn trong allowlist). `searchText` = tên + thương hiệu đã bỏ dấu, dùng cho tìm kiếm có/không dấu. `revisionNumber` tăng dần theo sản phẩm. |
| `SourceSnapshot` | Lần chụp nguồn | Khớp `data/sources.json`. Unique (`sourceKey`, `contentSha256`). Chỉ thêm. |
| `KnowledgeEntry` / `KnowledgeVersion` | Cách dùng, bảo quản, FAQ, cảnh báo, chính sách | Cùng mô hình phiên bản như sản phẩm. Chính sách có `productId = null`. |
| `OfferCache` | Giá, tồn kho đệm | Một dòng mỗi sản phẩm; tiền là `numeric(18,4)` kèm `currency`; `stockStatus` (`IN_STOCK`, `OUT_OF_STOCK`, `UNKNOWN`); `unavailableReason` khi không có giá. Chỉ dùng khi chưa hết hạn và cùng nguồn dữ liệu; hết hạn thì không bao giờ được trả như giá hiện hành. |
| `Lead` | Yêu cầu tư vấn | Nội dung, họ tên, số điện thoại, email (tùy chọn), `consentAt`, `privacyVersion`, `status`, `assignedToId`. |
| `StaffProfile` | Nhân viên | `id` = `auth.users.id`. Vai trò, `isActive`. |
| `ChatSession` | Phiên chat | `ownerTokenHash` = HMAC của visitor token, `expiresAt`, `revokedAt`. |
| `ChatTurn` | Lượt hỏi đáp | Unique (`sessionId`, `clientMessageId`); trạng thái `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`. |
| `ChatMessage` | Tin nhắn | Nội dung đã che thông tin cá nhân; `redactions` chỉ đếm số mục đã che. FK ghép (`turnId`, `sessionId`) buộc tin nhắn thuộc lượt của cùng phiên. |
| `AuditLog` | Nhật ký thao tác | Chỉ thêm. Không chứa thông tin liên hệ của khách. |
| `UsageBucket` | Bộ đếm hạn mức | Theo (`scope`, `subjectHash`, `windowStart`); `subjectHash` = HMAC của IP. |

`KnowledgeEntry` được tách thành hai bảng (định danh và phiên bản), nên tổng cộng có 14 bảng.

## 3. Vòng đời nội dung và lịch sử

```
DRAFT ──duyệt (admin)──> APPROVED ──xuất bản (admin)──> PUBLISHED ──> ARCHIVED
  └──────────────────────────────── lưu trữ ─────────────────────────────┘
```

- **Chỉ sửa được nội dung khi `DRAFT`.** Muốn đổi nội dung đã duyệt hoặc đã xuất bản: tạo phiên bản mới. Phiên bản cũ giữ nguyên.
- **Xuất bản phiên bản mới**: phiên bản đang xuất bản chuyển `ARCHIVED`, `publishedRevisionId` trỏ sang phiên bản mới, tất cả trong một transaction.
- **Website và chatbot chỉ đọc phiên bản đang xuất bản**, trong danh mục `PUBLISHED`.

Database tự bảo vệ các quy tắc này, kể cả khi có mã bỏ qua service:

| Cơ chế | Bảo vệ |
|---|---|
| Trigger `guard_product_revision`, `guard_knowledge_version` | Chặn chuyển trạng thái sai thứ tự, quay về `DRAFT`, sửa nội dung sau khi rời `DRAFT`, đổi người tạo, sửa dấu vết duyệt/xuất bản, xóa phiên bản. |
| CHECK `*_approval_check`, `*_publication_check` | `APPROVED`/`PUBLISHED` bắt buộc có `approvedById` là nhân viên (FK tới `StaffProfile`): **AI không tự duyệt được**. |
| Constraint trigger (deferred) `check_product_publication`, `check_knowledge_publication` | Khi COMMIT: con trỏ xuất bản trỏ đúng phiên bản `PUBLISHED` của chính sản phẩm/mục đó; mỗi sản phẩm tối đa một phiên bản `PUBLISHED`. |
| Trigger `reject_modification` | `AuditLog` và `SourceSnapshot` không sửa/xóa được, kể cả bằng role chủ sở hữu. |
| Quyền | `hwin_app` không có `DELETE` trên bảng nội dung, lead, nhân viên, nhật ký. |

**Thuộc tính theo loại sản phẩm** được kiểm tra trong `src/server/catalog/attributes.ts` trước khi lưu:
- mỗi thuộc tính phải có `sourceUrl` https;
- khóa phải thuộc danh sách của loại sản phẩm (ví dụ Food không nhận `stove_types`);
- mỗi khóa chỉ xuất hiện một lần, nên mâu thuẫn phải được giải quyết trước khi lưu.

## 4. Role và quyền database

| Role | Dùng cho | Thuộc tính |
|---|---|---|
| `postgres` | Chạy migration (`DIRECT_URL`), thao tác quản trị database thủ công | Chủ sở hữu bảng. Không dùng trong ứng dụng. |
| `hwin_app` | Ứng dụng lúc chạy (`DATABASE_URL`) | `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`. Tạo ở dạng `NOLOGIN`; bật đăng nhập thủ công (mục 7). Không có quyền DDL, `TRUNCATE`. |
| `anon`, `authenticated`, `service_role` | Supabase Data API | Không có quyền gì trên `app`. Ứng dụng không dùng secret key / `service_role`. |

Quyền của `hwin_app` (S = SELECT, I = INSERT, U = UPDATE, D = DELETE). Có test khóa đúng ma trận này:

| Bảng | Quyền | Lý do |
|---|---|---|
| `AuditLog`, `ChatMessage`, `SourceSnapshot` | `SI--` | Chỉ thêm |
| `LeadNote` | `SI--` + `UPDATE(body)` | Chỉ thêm; chỉ được đổi nội dung thành dấu ẩn danh (retention) |
| `AnalyticsEvent` | `SI-D` | Chỉ xóa sự kiện > 30 ngày (retention) |
| `Category`, `Product`, `ProductRevision`, `KnowledgeEntry`, `KnowledgeVersion`, `Lead`, `StaffProfile`, `ChatTurn`, `ContentIssue` | `SIU-` | Không xóa: lưu trữ, vô hiệu hóa, hoặc đổi trạng thái thay vì xóa |
| `ChatSession`, `OfferCache`, `UsageBucket` | `SIUD` | Dữ liệu tạm thời, được dọn định kỳ |

## 5. Kết nối

| Biến | Dùng cho | Gợi ý giá trị (Supabase) |
|---|---|---|
| `DATABASE_URL` | Ứng dụng lúc chạy | Supavisor **transaction mode**, cổng **6543**, user `hwin_app.<project-ref>` |
| `DIRECT_URL` | `prisma migrate` | Kết nối trực tiếp hoặc Supavisor **session mode** cổng **5432**, user `postgres` |

- **Pool cho serverless** (`src/server/db/client.ts`): mỗi instance tối đa 3 kết nối, đóng kết nối rảnh sau 10 giây, chờ kết nối tối đa 5 giây. `attachDatabasePool` (Vercel) đóng kết nối rảnh trước khi instance bị tạm dừng. Gộp kết nối thật do Supavisor đảm nhiệm.
- Prisma 7 dùng driver adapter `pg`, chạy prepared statement không tên, nên tương thích chế độ transaction của pooler (không cần `pgbouncer=true`).
- `prisma.config.ts` chỉ đọc `DIRECT_URL` cho migration và **không** lui về `DATABASE_URL` (role runtime không có quyền DDL).
- **Kiểm tra lệch giữa migration và schema:** `npm run db:drift` dựng PostgreSQL trong tiến trình, chạy toàn bộ migration rồi so với `schema.prisma` (exit 2 nếu lệch). Soạn migration mới: `node scripts/db/migration-diff.mjs` in ra SQL còn thiếu.
- **Migration không bao giờ chạy khi nhận request.** Chạy riêng một lần mỗi lần triển khai: `npm run db:migrate:deploy` (thủ công hoặc bước CI trước khi deploy). `npm run build` không chạy migration.

## 6. Xác thực quản trị

Luồng của mỗi request `/api/admin/*` (`requireStaff(request, permission)` trong `src/server/auth/staff.ts`):

1. **Xác minh token** (`src/server/auth/verify.ts`) bằng `supabase.auth.getClaims()`:
   - Token lấy từ header `Authorization: Bearer <access_token>`, hoặc từ cookie phiên của `@supabase/ssr`.
   - Project dùng khóa ký bất đối xứng: chữ ký và hạn được kiểm tra bằng JWKS của project. Project dùng khóa đối xứng: Auth server xác minh.
   - **Không dùng `getSession()` làm bằng chứng đăng nhập**, vì hàm này chỉ đọc cookie mà không kiểm tra chữ ký.
   - Claims phải có `role = authenticated`, `aud` chứa `authenticated`, `sub` là UUID, không phải tài khoản ẩn danh.
   - Token sai hoặc không có: **401**.
2. **Đọc `StaffProfile`** theo `sub`. Không có hồ sơ, hoặc `isActive = false`: **403**.
3. **Kiểm tra quyền** của vai trò trong hồ sơ: thiếu quyền thì **403**.
   - Thông báo 403 giống nhau cho cả ba trường hợp; lý do cụ thể chỉ ghi log server.
   - **Vai trò chỉ lấy từ `StaffProfile`**. `user_metadata` (người dùng tự sửa được) và `app_metadata` của token bị bỏ qua hoàn toàn.

Bước 1 đến 3 chạy lại ở **mỗi request**, nên vô hiệu hóa nhân viên hoặc đổi vai trò có hiệu lực ngay ở request kế tiếp, không chờ token hết hạn. Service cũng gọi `authorize()` lần nữa trước mỗi thao tác. Mọi thao tác ghi đều thêm `AuditLog` trong cùng transaction, kèm `requestId`.

### Ma trận quyền

Ma trận đầy đủ, quy tắc phạm vi (Support chỉ thấy lead của mình…) và quy trình: [ADMIN.md mục 2](ADMIN.md#2-ma-trận-quyền). Nguồn sự thật trong mã: `src/server/auth/permissions.ts`.

### Migration `20261120000000_ops_retention`

- **`Lead.anonymizedAt`:** ẩn danh hóa (tên `[đã ẩn danh]`, số `0000000000`, email và nội dung null).
  - CHECK bảo đảm đủ các trường đã thay.
  - Trigger `guard_lead_anonymized` chặn ghi lại thông tin cá nhân.
- **`LeadNote`:** `hwin_app` chỉ có `UPDATE(body)`; trigger `guard_lead_note` chỉ cho đổi thành dấu ẩn danh, không xóa.
- **`AnalyticsEvent`:** `hwin_app` có `DELETE`; trigger `guard_analytics_event` chỉ cho xóa sự kiện cũ hơn 30 ngày, không sửa.
- Phiên chat bị xóa theo retention kéo theo xóa lượt và tin nhắn (khóa ngoại `ON DELETE CASCADE`); `Lead.chatSessionId` chuyển null.

### Migration `20261119000000_qa_fixes`

- **`Lead.clientRequestId`** (unique) và `requestHash`: chống tạo trùng khi gửi lại. Có `clientRequestId` thì phải có `requestHash`.
- **`AnalyticsEvent`:**
  - chỉ có name, productKey, categoryKey, pagePath, createdAt;
  - CHECK: đường dẫn không có query string, khóa đúng định dạng;
  - chỉ thêm (trigger `reject_modification`), RLS chỉ cho `hwin_app`.

### Ràng buộc thêm từ migration `20261118000000_admin_workflow`

- **`ContentIssue`** (cờ dữ liệu):
  - gắn đúng một sản phẩm HOẶC một mục tri thức;
  - `blocking = (kind <> 'MISSING')`;
  - đóng cờ cần `resolution` (từ 5 ký tự), `resolvedById` và `resolvedAt`;
  - trigger `guard_content_issue`: không xóa; cờ đã đóng không sửa và không mở lại.
- **Trigger `block_publication_with_open_issues`** trên `ProductRevision` và `KnowledgeVersion`: không chuyển sang `APPROVED` hay `PUBLISHED` khi còn cờ chặn đang mở.
- **`Lead`:**
  - trạng thái `NEW`, `ASSIGNED`, `CONTACTED`, `CLOSED`;
  - `ASSIGNED` và `CONTACTED` cần người phụ trách;
  - `CONTACTED` cần `contactedById` và `contactedAt`;
  - `CLOSED` cần `closedAt` và `closeReason`.
  - Dữ liệu cũ khi chuyển:
    - `IN_PROGRESS` thành `ASSIGNED` nếu có người phụ trách, không thì `NEW`;
    - `SPAM` thành `CLOSED` với lý do `SPAM`;
    - `CLOSED` cũ thành lý do `RESOLVED`.
- **`LeadNote`:** chỉ thêm (trigger `reject_modification`), nội dung 1 đến 2000 ký tự.
- **`KnowledgeEntry.categoryId`:** phạm vi danh mục. Không được có cả `productId` và `categoryId`.
- **`ChatTurn`:**
  - `toolErrors` (số lần công cụ lỗi);
  - `reviewedAt` / `reviewedById` (đi cùng nhau);
  - `faqEntryId` (FAQ nháp tạo từ câu hỏi).

## 7. Thiết lập lần đầu trên Supabase

Thực hiện một lần. Không có bước nào đưa mật khẩu vào repository.

1. **Chạy migration**: điền `DIRECT_URL` (role `postgres`) vào `.env.local` trên máy chạy migration, rồi chạy `npm run db:migrate:deploy`.
2. **Bật đăng nhập cho `hwin_app`**: mở Supabase SQL Editor, chạy câu lệnh dưới đây với mật khẩu ngẫu nhiên tự tạo. Không lưu câu lệnh có mật khẩu vào repository hay chat.
   ```sql
   ALTER ROLE hwin_app WITH LOGIN PASSWORD '<mật khẩu ngẫu nhiên ≥ 32 ký tự>';
   ```
3. **Điền `DATABASE_URL`** trên Vercel: `postgresql://hwin_app.<project-ref>:<mật khẩu>@<pooler-host>:6543/postgres`.
4. **Kiểm tra Data API**: trong Supabase, mục API → Exposed schemas **không** chứa `app`.
5. **Supabase Auth**: tắt "Allow new users to sign up" để chỉ nhân viên được mời mới có tài khoản. Kể cả khi để bật, tài khoản tự đăng ký vẫn không có `StaffProfile` nên bị 403.

### Tạo admin đầu tiên

Không có mật khẩu mặc định và không có seed tài khoản.

1. Supabase Dashboard → Authentication → Users → **Add user → Create new user**: nhập email, mật khẩu tạm, chọn **Auto Confirm User**. Gửi mật khẩu cho người đó qua kênh riêng. Trang quản trị **chưa có** màn hình nhận lời mời / đặt lại mật khẩu, nên không dùng "Invite user" (OPEN_ISSUES #56).
2. Supabase SQL Editor (role `postgres`), thay email rồi chạy:
   ```sql
   -- Chỉ tạo khi CHƯA có admin nào đang hoạt động; các admin sau được thêm qua quyền staff.manage.
   WITH new_admin AS (
     INSERT INTO app."StaffProfile" (id, email, role, "isActive", "updatedAt")
     SELECT u.id, u.email, 'ADMIN', true, now()
       FROM auth.users u
      WHERE lower(u.email) = lower('admin@example.com')
        AND u.email_confirmed_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM app."StaffProfile" WHERE role = 'ADMIN' AND "isActive")
     RETURNING id, email
   )
   INSERT INTO app."AuditLog" (id, "actorType", action, "entityType", "entityId", metadata)
   SELECT gen_random_uuid(), 'SYSTEM', 'staff.bootstrap_admin', 'StaffProfile', id::text, '{}'::jsonb FROM new_admin
   RETURNING "entityId";
   ```
   Không trả dòng nào nghĩa là: email chưa xác nhận, sai email, hoặc đã có admin.
3. Đăng nhập rồi gọi `GET /api/admin/me` để kiểm tra: phải trả `role: "admin"`.

**Vô hiệu hóa nhân viên:** đặt `isActive = false` và `deactivatedAt = now()` trong `StaffProfile`. Có hiệu lực ngay ở request kế tiếp. Nên khóa thêm tài khoản trong Supabase Auth để thu hồi phiên.

## 8. Kiểm thử

Test chạy trên **PostgreSQL thật** (PGlite, chạy trong tiến trình): áp dụng toàn bộ migration, mô phỏng các role và quyền mặc định của Supabase. Prisma trong test kết nối bằng `SET ROLE hwin_app`, nên mọi truy vấn của service chạy đúng với quyền tối thiểu. Không cần Docker hay database ngoài.

| Yêu cầu | Test |
|---|---|
| Người chưa đăng nhập | `tests/db/auth.test.ts`: mọi route quản trị trả 401 và không đổi dữ liệu |
| Tài khoản không có quyền | `auth.test.ts`: không có hồ sơ, sai vai trò, metadata tự nhận admin đều bị 403 |
| Nhân viên bị vô hiệu hóa | `auth.test.ts`: bị chặn ở request kế tiếp; không được phân công lead |
| Truy cập Data API trực tiếp | `tests/db/security.test.ts`: `anon`/`authenticated` bị từ chối trên mọi bảng; `_prisma_migrations`; RLS chặn khi lỡ cấp quyền |
| Dữ liệu của phiên chat khác | `tests/db/chat-leads.test.ts`: token phiên B không mở phiên A; lịch sử, lượt, lead đều không vượt phiên |
| Xác minh token | `tests/auth-verify.test.ts`: dùng `getClaims`, không dùng `getSession`; từ chối anon, service_role, ẩn danh |
| Lịch sử phiên bản | `tests/db/content.test.ts`: quy trình duyệt, trigger chặn sửa, xóa, đổi người duyệt |

**Giới hạn của môi trường test:** PGlite không phải Supabase. Chưa kiểm tra được Supavisor (pooler), PostgREST thật, schema `auth`, chứng chỉ TLS, và khóa ký JWT thật của project. Các bước này cần kiểm tra khi kết nối project Supabase thật (OPEN_ISSUES).
