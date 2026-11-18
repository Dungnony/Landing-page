# PROGRESS

## Giai đoạn 0: Thiết lập tài liệu (2026-11-16) ✅

- Cài skill dự án vào `.claude/skills/` (từ addyosmani/agent-skills).
- Tạo `CLAUDE.md` với quy tắc đọc tài liệu trước khi sửa mã.
- Lưu yêu cầu dự án vào `docs/PROJECT_BRIEF.md`.
- Tạo `docs/PROGRESS.md` và `docs/OPEN_ISSUES.md`.

## Giai đoạn 1: Dữ liệu nháp Gia dụng + Food (2026-11-16) ✅

**Đã làm**
- Script thu thập chạy lại được, không cần thư viện ngoài (Node ≥ 20):
  - `node scripts/hwin/collect.mjs`: tải nguồn, lưu snapshot và hash, trích dữ liệu, chạy kiểm tra tự động, sinh `docs/SOURCE_REGISTER.md`.
  - `node scripts/hwin/validate.mjs`: kiểm tra schema và nghiệm thu; trả exit code 1 nếu sai.
  - Giới hạn: chỉ `hwingroup.com`, tuân thủ robots.txt, tối đa 20 trang mỗi lần chạy, timeout 20s, thử lại 2 lần, nghỉ 1,2s giữa các request, tổng thời gian tối đa 4 phút. Không đi theo liên kết ngoài danh sách. Riêng liên kết chính sách thì chỉ lấy những link có thật trong trang Hỗ trợ, tối đa 4 link.
- Đầu ra: `data/categories.draft.json` (2 danh mục), `data/products.draft.json` (6 sản phẩm), `data/knowledge.draft.json` (59 mục), `data/assets.draft.json` (14 ảnh), `data/sources.json`, `data/checks.auto.json`, `data/snapshots/` (13 nguồn: HTML gốc + nội dung chính).
- Tài liệu: `docs/SOURCE_REGISTER.md` (do script sinh), `docs/DATA_ISSUES.md` (phân tích mâu thuẫn và dữ liệu còn thiếu).

**Kiểm tra đã chạy**
- `validate.mjs` báo **HỢP LỆ**: mọi bản ghi ở trạng thái draft và có nguồn hwingroup.com kèm trích dẫn; giá có `isCurrentPrice: false`; ảnh lấy đúng từ trang sản phẩm của nó; hash snapshot khớp file.
- Thử cố tình làm sai dữ liệu (đặt giá là hiện hành, status = published, sửa file snapshot): validator bắt đủ 3 lỗi và trả exit 1. Dữ liệu đã được khôi phục.
- Chạy lại collector 2 lần liên tiếp: cả 13 nguồn có `contentSha256` không đổi, nghĩa là kết quả ổn định khi chạy lại.

**Chưa làm / giới hạn**
- Chưa tải ảnh về để đo kích thước thật, chưa xem nội dung ảnh; mọi ảnh ở trạng thái `pending_review`.
- Schema dữ liệu nháp vẫn viết tay trong `validate.mjs` (chưa chuyển sang Zod).

## Giai đoạn 2: Nền tảng dự án (2026-11-16) ✅

**Đã làm**
- Khởi tạo Next.js 16.4.6 (App Router), TypeScript 6.0.3, Tailwind 4, Zod 4, Prisma 7.10.1, Vitest 5. Phiên bản ghim chính xác, có `package-lock.json`. Bảng phiên bản và lý do chọn nằm trong `README.md`.
- Cấu trúc thư mục theo yêu cầu: `src/app`, `src/components`, `src/lib`, `src/server/{config,db,auth,catalog,commerce,knowledge,chat,leads}`, `prisma`, `tests`, `evals`.
- `src/lib/contracts.ts`: schema Zod cho CategoryPublic, ProductPublic (và ProductSummary cho danh sách), ProductOffer, PolicyPublic, ChatSessionResponse, ChatRequest, ChatResponse, LeadRequest, LeadResponse, ApiError.
- `src/lib/format.ts`: hiển thị ngày giờ theo Asia/Ho_Chi_Minh và tiền từ chuỗi thập phân (không qua float).
- 8 Route Handler (runtime Node.js), mỗi route chỉ kiểm tra đầu vào, gọi service và trả kết quả theo contract.
- `src/server`: mọi module import `server-only`.
  - `config`: đọc biến môi trường và tính trạng thái từng tính năng (sẵn sàng, tắt, thiếu cấu hình, cấu hình sai, chưa triển khai).
  - `catalog`, `knowledge`: truy vấn chỉ nội dung PUBLISHED và ảnh APPROVED; phân trang cursor.
  - `commerce`: interface adapter, adapter WooCommerce (chỉ đọc), adapter mock (chỉ local/test), ghép ProductOffer.
  - `chat`: tạo và xác thực phiên bằng visitor token băm HMAC. **Phần trả lời của chatbot chưa viết.**
  - `leads`: lưu yêu cầu tư vấn.
  - `auth`: Supabase server client (chưa có luồng đăng nhập).
- `prisma/schema.prisma` (10 bảng) và migration khởi tạo `prisma/migrations/20261116000000_init`, có bật Row Level Security trên mọi bảng.
- `.env.example`, `README.md`, `docs/API_CONTRACT.md`, `evals/` (7 câu hỏi kiểm tra nguyên tắc chatbot và chương trình chấm).
- Trang chủ khung: hiển thị trạng thái tính năng (chỉ ngoài production) và banner môi trường.

**Kiểm tra đã chạy**
- `npm run check` (lint, typecheck, 59 test, build): qua, exit 0, không có cảnh báo lint.
- `npm run dev`: trang chủ trả 200, API trả lỗi validation bằng tiếng Việt.
- Lưu ý: `typecheck` chạy `next typegen` trước `tsc`, vì kiểu route trong `.next/types` có thể cũ sau một lần build hỏng.
- `AGENTS.md` ở thư mục gốc do `next dev` tự tạo (nhắc đọc tài liệu Next.js đi kèm trong `node_modules/next/dist/docs`); giữ lại.
- Chạy bản build bằng `next start` không có `.env`, gọi cả 8 endpoint bằng curl: trang chủ trả 200 có banner LOCAL và `noindex`; các API cần database trả 503 `FEATURE_UNAVAILABLE` kèm `feature`; dữ liệu sai trả 400 kèm chi tiết từng trường; method sai trả 405. Log server ghi tên biến thiếu, phản hồi cho client thì không.
- Chặn import server vào client: tạo thử một client component import `@/server/db/client`. ESLint báo lỗi và `next build` thất bại với thông báo `'server-only' cannot be imported from a Client Component module`. File thử đã xóa.
- `prisma validate` và `prisma generate`: qua.
- `npm run evals:validate`: 7 câu hợp lệ.

**Chưa kiểm tra được (thiếu phụ thuộc)**
- **Chưa chạy với database thật.** Các truy vấn Prisma (catalog, policies, leads, chat sessions) đã qua typecheck nhưng chưa thực thi. Migration SQL được sinh offline, chưa áp dụng lên database nào.
- **Chưa gọi WooCommerce thật.** Adapter chỉ được kiểm thử với phản hồi giả lập theo dạng REST API v3.
- Chưa thử Supabase Auth.
- Chưa triển khai lên Vercel.

**Chưa làm (thuộc giai đoạn sau)**
- Nhập `data/*.draft.json` vào database và luồng duyệt draft → published.
- Giao diện sản phẩm (tham khảo motionsites), form tư vấn, khung chat.
- Điều phối AI cho `POST /api/chat` (hiện trả 501 khi đủ cấu hình).
- Trang quản trị và đăng nhập nhân viên.
- Giới hạn tần suất, thông báo lead cho nhân viên, cron (xem OPEN_ISSUES).

## Giai đoạn 3: Database và xác thực quản trị (2026-11-16) ✅

**Đã làm**
- Thiết kế lại schema (14 bảng trong schema `app`): Category, Product, ProductRevision, SourceSnapshot, KnowledgeEntry và KnowledgeVersion, OfferCache, Lead, StaffProfile, ChatSession, ChatTurn, ChatMessage, AuditLog, UsageBucket. Chi tiết, sơ đồ quan hệ: `docs/DATABASE.md`.
- **Thay migration khởi tạo** của giai đoạn 2 (chưa từng áp dụng lên database nào) bằng hai migration:
  - `20261116000000_init`: bảng, do Prisma sinh.
  - `20261116000100_security`: viết tay. Gồm role `hwin_app` quyền tối thiểu; thu hồi quyền của `anon`/`authenticated`/`service_role`; RLS; CHECK; trigger giữ lịch sử phiên bản; constraint trigger kiểm tra phiên bản đang xuất bản khi commit; AuditLog và SourceSnapshot chỉ cho thêm.
  - Lý do thay thay vì chồng migration: chuyển bảng từ `public` sang schema riêng `app`, và chưa có dữ liệu nào cần giữ.
- Nội dung có phiên bản: DRAFT → APPROVED → PUBLISHED → ARCHIVED; sửa nội dung đã duyệt bằng cách tạo phiên bản mới. Thuộc tính được kiểm tra theo loại sản phẩm (Gia dụng / Food) trước khi lưu.
- Xác thực quản trị: `getClaims()` của Supabase để xác minh token (không dùng `getSession()`); vai trò chỉ lấy từ `StaffProfile`; kiểm tra `isActive` và quyền ở mỗi request. Ma trận quyền admin / editor / support.
- 5 route quản trị: `GET /api/admin/me`, `GET /api/admin/leads`, `PATCH /api/admin/leads/{leadId}`, `POST /api/admin/product-revisions/{id}/approve`, `.../publish`. Mọi thao tác ghi đều kèm AuditLog.
- Chat:
  - phiên có thời hạn và có thể thu hồi;
  - lượt chat có unique (`sessionId`, `clientMessageId`) để chống xử lý trùng;
  - tin nhắn được che số điện thoại, email, dãy số dài trước khi lưu.
  - `ChatRequest` thêm `clientMessageId` (đổi contract, đã cập nhật API_CONTRACT).
- Lead lưu `privacyVersion`, `status`, người phụ trách. Gắn phiên chat phải có visitor token của đúng phiên đó.
- Giới hạn tần suất bằng bảng UsageBucket cho `POST /api/leads` và `POST /api/chat/sessions`; IP được băm HMAC.
- Bộ đệm giá OfferCache.
- Pool kết nối cho serverless (`max 3`, `attachDatabasePool`). Migration chỉ dùng `DIRECT_URL` và không bao giờ chạy theo request.
- Tài liệu: `docs/DATABASE.md` (mới), API_CONTRACT, README, `.env.example`, CLAUDE.md.

**Kiểm tra đã chạy**
- `npm test`: 145 test, 11 file, đều qua. 62 test chạy trên PostgreSQL thật (PGlite) sau khi áp dụng toàn bộ migration, với Prisma chạy bằng role `hwin_app`.
- Bao phủ đủ 5 trường hợp yêu cầu:
  - người chưa đăng nhập: 401 trên mọi route quản trị;
  - tài khoản không có quyền: 403, kể cả khi metadata của token tự nhận admin;
  - nhân viên bị vô hiệu hóa: bị chặn ngay ở request kế tiếp;
  - truy cập Data API trực tiếp: `anon`/`authenticated` bị từ chối trên mọi bảng; RLS vẫn chặn khi lỡ cấp quyền;
  - dữ liệu của phiên chat khác: token phiên B không mở được phiên A, lịch sử, lượt hay lead.
- Ma trận quyền của `hwin_app` được khóa bằng test: không DDL, không TRUNCATE, DELETE chỉ ở bảng tạm thời.
- `npm run lint`, `npm run typecheck`, `next build`: sạch.
- Quét `.next/static`: không có tên biến secret hay Prisma client trong bundle trình duyệt.

**Chưa kiểm tra được (thiếu phụ thuộc)**
- **Chưa chạy trên Supabase thật.** Chưa thử: Supavisor với role `hwin_app.<project-ref>`, PostgREST thật, schema `auth` (SQL tạo admin đầu tiên), TLS, khóa ký JWT thật của project.
- Bước xác minh token trong test route quản trị dùng verifier giả. Verifier thật được test bằng cách mock `getClaims`, chưa với token thật.

**Chưa làm (thuộc giai đoạn sau)**
- Giao diện trang quản trị, đăng nhập, làm mới phiên (proxy).
- Route tạo và sửa bản nháp, quản lý nhân viên (service tạo và sửa bản nháp đã có; quản lý nhân viên chưa có).
- Script nhập `data/*.draft.json` vào database.
- Tác vụ định kỳ dọn ChatSession, UsageBucket, OfferCache hết hạn.

## Giai đoạn 4: Catalog service, commerce adapter, API công khai (2026-11-16) ✅

**Đã làm**
- **Điều kiện công khai duy nhất** `publicProductWhere()`:
  - có phiên bản đang xuất bản, phiên bản ở trạng thái PUBLISHED, danh mục PUBLISHED;
  - ghép bằng `AND`, nên bộ lọc khác không ghi đè được;
  - dùng cho danh sách, chi tiết, đếm, giá và lead.
- **Tìm kiếm có/không dấu** theo tên và thương hiệu, nhiều từ không cần đúng thứ tự, qua cột `searchText`.
- **Contract `ProductOffer` mới:** `status`, `currency`, `price` (chuỗi hoặc null), `stockStatus` (`in_stock` / `out_of_stock` / `unknown`), `fetchedAt`, `expiresAt`, `externalProductUrl`, `reason`.
- **Adapter WooCommerce:**
  - chỉ đọc theo ID sản phẩm đã xác minh, không tìm theo tên hay slug;
  - kiểm tra ID và permalink khớp trang đã duyệt;
  - lấy tiền tệ thật của cửa hàng; chỉ VND được trả giá;
  - timeout cấu hình được (`COMMERCE_TIMEOUT_MS`), không theo chuyển hướng, thông báo lỗi không chứa credentials.
- **Bộ đệm giá:** hết hạn không bao giờ được trả như giá hiện hành; lấy lại lỗi thì trả `unavailable` và xóa bộ đệm cũ; lỗi không được lưu đệm.
- **Cache CDN công khai** cho 5 endpoint, gắn tag; thu hồi nội dung xóa ngay theo tag sau khi commit. Mọi response khác mặc định `private, no-store`.
- **Allowlist:** ảnh và link mua (`src/lib/allowlist.ts`), dùng cho kiểm tra dữ liệu, `next/image`, và CHECK trong database cho link mua.
- **Gợi ý của chatbot** đổi `open_hwin` (mang URL) thành `open_product` (chỉ mang `productKey`).
- **Đổi tên trường** `hwinUrl` thành `externalProductUrl` trong contract sản phẩm.
- **Migration** `20261116000200_catalog_public` và công cụ `npm run db:drift` (so migration với schema, không cần database ngoài).

**Kiểm tra đã chạy**
- `npm run check`: lint, typecheck, build và 188 test, 12 file, đều qua.
- `tests/db/catalog-api.test.ts`: 41 integration test qua route thật, PostgreSQL thật (role `hwin_app`) và WooCommerce giả lập. Bao phủ:
  - nháp, đã duyệt, đã gỡ, danh mục nháp/lưu trữ đều bị ẩn (404);
  - hết hàng; tồn kho unknown;
  - thiếu credentials; chưa liên kết ID; timeout; tiền tệ khác VND; sản phẩm không khớp;
  - cache hết hạn khi lấy lại lỗi và khi lấy lại thành công;
  - header cache; thu hồi xóa cache;
  - lỗi 500 không lộ secret.
- **Kiểm tra ngược:** cố ý bỏ điều kiện "danh mục PUBLISHED" thì 3 test báo lỗi; cố ý đổi tồn kho không rõ thành `in_stock` thì 3 test báo lỗi. Mã đã được khôi phục.
- `npm run db:drift`: migration khớp `schema.prisma`.
- Quét `.next/static`: không có tên secret hay Prisma client.

**Chưa kiểm tra được**
- Chưa gọi WooCommerce thật (chưa có khóa API). Giả định endpoint `/wp-json/wc/v3/data/currencies/current` có sẵn với khóa Read: cần xác nhận.
- Chưa chạy trên Vercel: gắn tag và xóa cache CDN chỉ được kiểm tra qua mock của `@vercel/functions`.

## Giai đoạn 5: Pipeline tri thức và công cụ chatbot (2026-11-16) ✅

**Đã làm**
- **Ingestion** (`src/server/ingestion`, `npm run ingest`):
  - nhập `data/*.json` vào DRAFT; xem trước chênh lệch là mặc định;
  - snapshot nguồn chỉ thêm; mỗi thuộc tính giữ nguồn, trích dẫn và snapshot; mỗi tri thức có phạm vi (sản phẩm hoặc loại chính sách);
  - không ghi đè bản đã duyệt/xuất bản (tạo bản nháp mới), không đè bản nháp của nhân viên;
  - loại thuộc tính mâu thuẫn hoặc sai loại sản phẩm, có báo cáo;
  - gắn cờ nội dung giống câu lệnh nhắm vào AI.
- **Retrieval** (`src/server/retrieval`):
  - chỉ đọc nội dung đang xuất bản, không cache trong tiến trình;
  - tìm có/không dấu kể cả đ/d, từ ghép, từ đồng nghĩa do người biên tập;
  - ưu tiên thuộc tính có cấu trúc; ngưỡng độ phủ trên từ mang thông tin;
  - mỗi kết quả có phạm vi; có giới hạn số kết quả và độ dài.
- **Bằng chứng** (`Evidence` trong contracts): `evidenceId` gắn phiên bản, `sourceId`, phạm vi, trường, giá trị, phiên bản, thời điểm nguồn, cờ.
- **5 công cụ chỉ đọc** (`src/server/ai/tools.ts`):
  - schema Zod từ contracts; JSON Schema strict cho OpenAI;
  - server kiểm tra lại đối số; giới hạn 8000 ký tự mỗi kết quả.
- **Thu hồi:**
  - service thu hồi tri thức; route quản trị cho duyệt/xuất bản/thu hồi tri thức và thu hồi sản phẩm;
  - `findRevokedEvidence` và `buildModelHistory` gỡ câu trả lời cũ dựa trên bằng chứng đã thu hồi.
- **Lint:** bật `no-floating-promises` (lint có kiểu) cho `src`, `scripts`, `tests`.
- **Đổi contract:** `ChatCitation` thêm `evidenceId` và kind `offer`.

**Kiểm tra đã chạy**
- `npm run check`: lint, typecheck, build và 232 test (14 file), đều qua.
- `tests/db/ingestion.test.ts` (8 test) chạy trên dữ liệu thật: xem trước không ghi gì; ghi tạo 6 sản phẩm, 59 tri thức, 12 snapshot, tất cả ở DRAFT; chạy lại không tạo phiên bản mới; nguồn đổi thì tạo bản nháp mới, website vẫn hiện bản cũ; bản nháp của nhân viên không bị đè; nội dung độc hại bị gắn cờ; dữ liệu thật không bị gắn cờ nhầm.
- `tests/db/retrieval.test.ts` (36 test) phủ: tìm sai sản phẩm, thiếu bằng chứng, có/không dấu, thu hồi (sản phẩm, tri thức, phiên bản mới, phiên chat đang mở, giá hết hạn), prompt injection, schema strict, kiểm tra lại đối số, ngân sách kết quả.
- **Kiểm tra ngược:** tắt ngưỡng độ phủ thì 1 test báo lỗi; tắt quy tắc danh từ chính thì 1 test báo lỗi; thêm promise không được chờ vào route thì ESLint báo lỗi.
- **Chạy thật `npm run ingest`** (xem trước, ghi, ghi lại) trên PostgreSQL tạm: exit 0, kết quả 6/59/12 rồi "không đổi".
- **Phát hiện và sửa trong lúc test:**
  - mẫu nhận diện câu lệnh bắt nhầm "quen thuộc" trong mô tả thật;
  - "bảo hành" bị tách thành "bảo" + "hành" và khớp nhầm "hành";
  - từ quá phổ biến ("chính", "hàng") được tính là khớp.

**Chưa làm / giới hạn**
- Chưa gọi model thật: công cụ đã sẵn sàng nhưng `POST /api/chat` vẫn trả 501.
- Từ đồng nghĩa và mẫu nhận diện prompt injection là danh sách thủ công, cần mở rộng theo câu hỏi thật của khách.
- Nhận diện prompt injection theo mẫu chỉ là lớp cảnh báo, không chặn được mọi biến thể; lớp bảo vệ chính là công cụ chỉ đọc và người duyệt.

## Giai đoạn 6: Chat thật với OpenAI Responses API (2026-11-17) ✅

**Đã làm**
- **Phiên ẩn danh bằng cookie** `hwin_chat`: HttpOnly, SameSite=Strict, Path=/api, Secure khi HTTPS.
  - Token không còn trong body; database chỉ lưu HMAC.
  - Lead gắn phiên cũng dùng cookie thay header Bearer.
  - Chống CSRF: request ghi phải là JSON, Origin phải trùng site.
- **`ChatRequest`** thêm `pageContext`, body strict (không nhận system prompt, lịch sử, kết quả công cụ). `ChatResponse` mới: `kind`, `answer`, `sourceIds`, `sources`, `productCards`, `offerCards`, `suggestedActions`, `requestId`.
- **Provider adapter** (`src/server/ai/provider.ts`): OpenAI Responses API với `store: false`, `maxRetries: 0`, công cụ strict, output JSON schema strict. Model lấy từ `OPENAI_CHAT_MODEL`.
- **Orchestrator** (`src/server/chat/service.ts`):
  - idempotency: gửi lại lượt đã xong thì trả response đã lưu; đang xử lý thì 409; khác nội dung thì 409; lượt treo quá hạn được nhận lại;
  - hạn mức theo phiên, IP và token/ngày;
  - vòng model và công cụ có giới hạn; sửa output sai schema có giới hạn rồi dùng câu dự phòng; xử lý timeout, refusal, lỗi công cụ, lỗi provider;
  - không giữ transaction DB trong lúc gọi AI.
- **Grounding** (`src/server/chat/grounding.ts`): chỉ giữ nguồn công cụ đã trả trong lượt; bỏ câu có giá/tồn kho/khuyến mãi không khớp commerce adapter; bỏ câu chứa URL; kiểm tra `productKey` và hành động; kiểm tra thu hồi ngay trước khi trả.
- **Memory phiên** (`ChatSession.memory`): sản phẩm đang nói đến, sản phẩm vừa nhắc, nhu cầu/sở thích/ngân sách khách nói rõ (bắt buộc trích dẫn); bỏ chủ đề nhạy cảm.
- **Theo dõi sử dụng:** model, token, độ trễ, số lần gọi model và công cụ trên `ChatTurn`; log JSON không chứa nội dung.
- **Migration** `20261116000300_chat_orchestration`; cấu hình giới hạn `CHAT_*`; `evals/run.mjs` cập nhật theo cookie.
- **Tài liệu:** `docs/CHAT.md`, API_CONTRACT v0.5.

**Kiểm tra đã chạy**
- `npm run check`: lint, typecheck, build và 265 test (16 file), đều qua. `npm run db:drift`: khớp.
- `tests/db/chat-api.test.ts`: 28 integration test (route thật, PostgreSQL thật, provider giả có kịch bản).
- `tests/openai-provider.test.ts`: 5 test với SDK OpenAI thật và `fetch` giả. Xác nhận request (model, `store: false`, công cụ strict, schema strict, token), cách đọc function call / refusal / incomplete / usage, không tự thử lại, lỗi không lộ khóa.
- **Kiểm tra ngược:** tắt đối chiếu giá, tắt so token phiên, tắt trả lại response đã lưu. Mỗi lần 1 test báo lỗi.
- **Lỗi phát hiện và sửa trong lúc làm:**
  - ký tự backspace ẩn lọt vào regex kiểm tra Content-Type (do escape khi sửa file bằng script);
  - bỏ URL khỏi câu để lại câu cụt "Xem tại nhé." nên đổi thành bỏ cả câu;
  - test lead "sản phẩm chưa xuất bản" trước đó qua vì sai lý do (thiếu header JSON), đã sửa để kiểm tra đúng lỗi `productKey`.
- Quét `.next/static`: không có secret hay system prompt trong bundle trình duyệt.

**Chưa kiểm tra được**
- **Chưa gọi OpenAI thật** (chưa có khóa): chưa biết chất lượng câu trả lời, độ trễ và chi phí thật, cũng như model được chọn có hỗ trợ Structured Outputs cùng function tools ở strict mode hay không. `npm run evals:live` chưa chạy.

## Giai đoạn 7: System prompt có phiên bản và hội thoại mẫu (2026-11-17) ✅

**Đã làm**
- **System prompt `hwin-chat-2.0.0`** (`src/server/chat/prompts/system.ts`): giọng "mình – bạn"; quy tắc trò chuyện, kiến thức, ngữ cảnh, hành động, nguồn; định dạng output. Thay chỉ dẫn cũ trong chat service.
- **8 hội thoại mẫu** (`examples.ts`): dữ liệu có cấu trúc, sản phẩm hư cấu "Ví Dụ", không có giá. Được hiển thị thành văn bản và đưa vào cuối prompt.
- **Truy vết theo phiên bản prompt:** `ChatTurn.promptVersion` (migration `20261117000000_prompt_version`) và log `chat.turn`.
- **Backend kiểm soát các quy tắc kiểm được bằng máy:** bỏ câu tự nhận đã lưu / đặt hàng / chuyển nhân viên; câu hỏi OTP / mật khẩu / số thẻ; câu tự nhận trải nghiệm; khẳng định dị ứng / bảo hành / chứng nhận / hạn sử dụng không có nguyên văn trong nguồn đã trích; câu chào lặp ở lượt nối tiếp.
- **Tìm sản phẩm** hiểu câu hỏi ngắn, không dấu, viết tắt ("chao co dung bep tu dc ko"):
  - chỉ tính từ nhận diện sản phẩm;
  - sửa lỗi gõ 1 ký tự ("muoii" thành "muối");
  - báo `unmatchedTerms` để "muối hồng" không bị coi là khớp hoàn toàn "Muối Xuyên Tiêu".
- **Tài liệu:** `docs/CONVERSATION_GUIDE.md`.

**Kiểm tra đã chạy**
- `npm run check`: lint, typecheck, build và 298 test (18 file), đều qua. `npm run db:drift`: khớp.
- `tests/conversation-prompt.test.ts` (22): phiên bản, nguyên tắc cốt lõi, công cụ có thật; mẫu đúng schema công cụ và output, là dữ liệu thử, không có giá, không bị backend sửa; quy tắc backend bỏ đúng và không bắt nhầm.
- `tests/db/conversation.test.ts` (11): hồi quy nhiều lượt trên catalog thật cho 8 tình huống.
- **Kiểm tra ngược:** tắt quy tắc "tự nhận thao tác" thì 5 test báo lỗi; tắt quy tắc "khẳng định không có nguồn" thì 5 test báo lỗi.
- **Lỗi phát hiện và sửa:**
  - `\b` của JavaScript không nhận chữ có dấu, nên "số thẻ", "đã thử" không bị bắt; đổi sang ranh giới từ Unicode;
  - sau khi gỡ "Muối Xuyên Tiêu", tìm "muối xuyên tiêu" chọn nhầm từ chính và trả "Bò Xuyên Tiêu".

**Chưa kiểm tra được**
- Model thật có làm theo prompt hay không (chưa có khóa OpenAI). Các hành vi backend không kiểm soát được (ngắn gọn, một câu hỏi mỗi lượt, không lặp mô tả, giọng điệu) chỉ đánh giá được bằng `npm run evals:live` và đọc lại.

## Giai đoạn 8: Giao diện Gia dụng và Food (2026-11-17) ✅

**Đã làm**
- **Trang** (Server Components; nội dung chính render ở server; mỗi trang một H1; có metadata và canonical):
  - `/`: giới thiệu hai gian hàng (ảnh bìa và số sản phẩm lấy từ catalog);
  - `/gia-dung`, `/food`: banner và lưới sản phẩm. Thẻ hiện thuộc tính nổi bật theo loại (Gia dụng: chất liệu, kích thước, loại bếp; Food: trọng lượng, hương vị, dạng sản phẩm). Không có giá;
  - `/san-pham/[slug]`: ảnh lớn bên trái, panel thông tin bên phải. Thuộc tính sắp theo loại sản phẩm; Food không có thông số chảo vì thuộc tính đã được kiểm tra theo loại khi nhập. Có mô tả, cách dùng, bảo quản, hạn dùng, lưu ý và link nguồn HWIN;
  - chuyển hướng 308: `productKey` khác slug về slug hiện tại; `/san-pham` về `/`; URL kiểu HWIN `/danh-muc-san-pham/gia-dung-doi-song` và `/danh-muc-san-pham/food` về trang tương ứng. Slug không tồn tại trả 404;
  - `not-found`, `sitemap.xml` (chỉ production và khi có `APP_URL`), `robots.txt` (ngoài production chặn hết), icon.
- **Carousel ảnh** (`ProductGallery`): ảnh thật đã duyệt của cùng sản phẩm. Có nút trước/sau, ảnh nhỏ làm chỉ báo, vuốt, phím mũi tên, xem ảnh lớn bằng `<dialog>` (Escape để đóng). Không 3D, không dùng asset bên ngoài.
- **Mua hàng** (`OfferPanel`):
  - giá và tồn kho chỉ lấy từ `GET /api/products/{key}/offer`;
  - quá `expiresAt` thì tải lại, không hiện giá cũ; không có giá thì nói rõ và dẫn sang HWIN;
  - nút "Xem giá và mua tại HWIN" luôn trỏ `externalProductUrl`, kể cả trước khi JavaScript chạy;
  - giá `mock` gắn nhãn "Dữ liệu thử"; thanh CTA dính đáy trên mobile; không có giỏ hàng.
- **Khung chat** (`ChatWidget`, `ChatAnswer`). Nằm ở layout nên giữ hội thoại khi chuyển trang.
  - Tạo phiên qua API. Chỉ giữ `sessionId` trong sessionStorage; nội dung hội thoại chỉ nằm trong bộ nhớ trang.
  - Mỗi tin nhắn chỉ gửi `sessionId`, `clientMessageId`, `message` và `pageContext` (trang đang xem lúc gửi).
  - Mỗi lần một lượt (khóa ô nhập khi đang chờ). Lỗi hiện ngay dưới tin nhắn; "Thử lại" dùng lại `clientMessageId`. Gặp 401 thì tự tạo phiên mới một lần; gặp 409 thì chờ rồi gửi lại một lần.
  - Nguồn thu gọn trong `<details>`. Thẻ sản phẩm và thẻ giá dựng từ dữ liệu server. Hành động gợi ý mở form hoặc trang sản phẩm.
  - Escape đóng khung và trả focus. Toàn màn hình trên mobile; nút mở được nâng lên trên thanh CTA ở trang sản phẩm.
- **Form tư vấn** (`LeadFormDialog`):
  - gọi `POST /api/leads` thật; chỉ báo thành công khi nhận 201 và body đúng schema;
  - lỗi thì giữ nguyên nội dung; khóa nút trong lúc gửi;
  - phải tick đồng ý; có link chính sách bảo mật kèm phiên bản;
  - không bắt buộc điền form để xem sản phẩm.
- **Giao diện chung:**
  - nền ngà, chữ than, nhấn đồng (`globals.css`); font Be Vietnam Pro (subset tiếng Việt, `next/font`);
  - link "Bỏ qua tới nội dung chính", viền focus rõ, tôn trọng reduced motion;
  - JSON-LD `Product` (không có giá, đánh giá hay số lượng bán) và `BreadcrumbList`, chỉ xuất khi có `APP_URL`.
- **Preview cục bộ:** `npm run preview:db` dựng PGlite, chạy migration, nhập dữ liệu nháp thật trong `data/` rồi tự duyệt và xuất bản. Chỉ chạy với `APP_ENV=local`; trang có nhãn LOCAL.

**Kiểm tra đã chạy**
- `npm run lint`, `npm run typecheck`, `npm test` (314 test, 19 file), `npm run build`: đều qua.
- `tests/frontend-clients.test.ts` (16 test):
  - offer-view: giá hết hạn, unavailable, nhãn mock, nhãn CTA;
  - chat client: chỉ gửi 4 trường, tạo phiên, 401, 409, lỗi mạng/429/503, phản hồi sai schema;
  - lead client: chỉ thành công khi 201 đúng schema; lỗi mạng/500/429; lỗi theo trường; 401 khi gắn phiên.
- **Trình duyệt** (Chromium headless, `next dev` với preview DB, `COMMERCE_MODE=mock`):
  - không tràn ngang ở 360, 768 và 1440 px trên 5 trang;
  - link mua: cả hai nút trỏ `https://hwingroup.com/san-pham/muoi-xuyen-tieu/`, mở thẻ mới, có `noopener noreferrer`. Ở 360 px nút chat không đè thanh CTA;
  - context chat khi đổi trang bằng điều hướng phía client: `/` gửi `{null, null}`; `/food` gửi `{food, null}`; trang Muối Xuyên Tiêu gửi `{food, muoi-xuyen-tieu}`; `/gia-dung` gửi `{gia-dung, null}`. Body chỉ có 4 trường. localStorage trống; sessionStorage chỉ có sessionId;
  - chat khi chưa có OpenAI: API trả 503, giao diện hiện "chưa sẵn sàng" cùng nút "Thử lại" và "Yêu cầu tư vấn". Escape đóng khung và trả focus về nút mở;
  - form: chưa tick đồng ý thì không gửi. Lỗi mạng và lỗi 500 hiện thông báo, giữ nguyên tên và số điện thoại, không báo thành công. Bấm 3 lần khi đang gửi chỉ tạo 1 request. Gửi thật thì báo thành công;
  - lightbox mở và đóng được bằng Escape;
  - SSR: mỗi trang 1 H1, canonical đúng, noindex ngoài production, 404 cho slug không tồn tại.
- Quét `.next/static`: không có tên biến secret hay khóa trong bundle trình duyệt.

**Chưa kiểm tra được**
- Câu trả lời chat thật, cùng thẻ sản phẩm, thẻ giá và nguồn trong câu trả lời thật (chưa có khóa OpenAI). Hiện mới kiểm bằng unit test và trạng thái lỗi.
- Carousel nhiều ảnh trên trình duyệt: mỗi sản phẩm hiện chỉ có 1 ảnh đã duyệt, nên nút trước/sau và vuốt không xuất hiện khi chạy thật.
- Chuyển hướng `productKey` sang slug trên trình duyệt: trong dữ liệu hiện tại slug trùng productKey.
- Trình đọc màn hình thật, Safari/iOS và Lighthouse.

## Giai đoạn 9: Trang quản trị (2026-11-18) ✅

**Đã làm**
- **Migration `20261118000000_admin_workflow`:**
  - cờ dữ liệu `ContentIssue`;
  - ghi chú lead `LeadNote` (chỉ thêm);
  - trạng thái lead `NEW`, `ASSIGNED`, `CONTACTED`, `CLOSED`, kèm người xác nhận đã liên hệ và lý do đóng;
  - tri thức theo danh mục (`KnowledgeEntry.categoryId`);
  - `ChatTurn` có `toolErrors` và các trường xem xét;
  - trigger chặn duyệt / xuất bản khi còn cờ chặn mở;
  - quyền và RLS cho hai bảng mới.
- **Ma trận quyền mới** (`src/server/auth/permissions.ts`, [ADMIN.md](ADMIN.md)):
  - Support không còn đọc nội dung, chỉ xử lý lead được phân công;
  - thêm quyền `issue.resolve`, `lead.read_all`, `lead.assign`, `chat.review`, `chat.usage`.
- **Service** (`src/server/admin/*`, `src/server/leads/admin.ts`) dùng chung service nội dung có sẵn; không tạo nguồn dữ liệu khác.
  - **Sản phẩm, danh mục:** danh sách, chi tiết, nguồn, trường thiếu, bản nháp, so sánh phiên bản.
  - **Cờ dữ liệu:** gắn cờ; đóng cờ bắt buộc ghi chú.
  - **Kiến thức:** phạm vi sản phẩm / danh mục / chung, phiên bản, so sánh.
  - **Lead:** phạm vi Support, phân công, đã liên hệ, đóng, mở lại, ghi chú, lịch sử.
  - **Chatbot:** câu hỏi chưa trả lời được (nhóm lý do, che PII lại khi đọc), FAQ nháp, bỏ qua, usage.
  - **Nhân viên:** không tự cấp quyền; còn ít nhất một Admin.
  - **Nhật ký.**
- **Pipeline nhập** tạo cờ từ `checks.auto.json`, từ thuộc tính mâu thuẫn bị loại và từ chữ đáng ngờ. Nhập lại không tạo trùng; cờ đã đóng giữ nguyên.
- **Retrieval:** tri thức gắn danh mục được dùng cho sản phẩm trong danh mục, không bị coi là thông tin riêng của sản phẩm. Tri thức "chung" không còn lẫn tri thức danh mục.
- **Thu hồi tri thức** xóa thêm cache trang sản phẩm liên quan. Duyệt và xuất bản sản phẩm / tri thức kiểm tra cờ chặn.
- **36 route `/api/admin/*`.** Mọi request ghi bắt buộc JSON cùng nguồn (chống CSRF khi dùng cookie).
- **Giao diện `/admin`:**
  - đăng nhập Supabase, hoặc preview cục bộ có nhãn;
  - điều hướng theo quyền;
  - các trang: tổng quan, sản phẩm (phiên bản, sửa nháp, nguồn, cờ, so sánh), danh mục, kiến thức, yêu cầu tư vấn, chatbot (câu hỏi, usage), nhân viên, nhật ký.
  - Trang công khai chuyển vào route group `(site)`; URL không đổi. `/admin` không có khung chat công khai.
- **Tài liệu:** [ADMIN.md](ADMIN.md) (hướng dẫn sử dụng, ma trận quyền, kiểm thử), cập nhật API_CONTRACT (v0.6) và DATABASE.

**Kiểm tra đã chạy**
- Lint, typecheck và build đều qua. `npm test`: 338 test trong 20 file, đều qua. `npm run db:drift`: khớp.
- **`tests/db/admin.test.ts`** (23 test) gọi route handler trực tiếp, không qua giao diện, với Admin, Editor và Support. Danh sách chi tiết ở ADMIN.md mục 5.
- **`tests/db/ingestion.test.ts`:** cờ từ pipeline nhập; nhập lại không trùng; cờ chữ đáng ngờ chặn mục tri thức.
- **Kiểm tra ngược:**
  - bỏ giới hạn "Support chỉ thấy lead của mình": 3 test báo lỗi;
  - tắt trigger chặn xuất bản: 1 test báo lỗi.
- **Trình duyệt** (preview cục bộ, Chromium headless):
  - **Support:** menu chỉ có "Tổng quan" và "Yêu cầu tư vấn". Gọi thẳng API sản phẩm, kiến thức, nhân viên hay lead chưa phân công đều bị 403.
  - **Admin:** phân công lead; trạng thái thành "đã phân công", không thành "đã liên hệ".
  - **Support:** thêm ghi chú (trạng thái không đổi), rồi bấm "Tôi đã liên hệ khách" thì trạng thái mới đổi.
  - **Editor:** tạo FAQ phạm vi danh mục và sửa bản nháp sản phẩm; không có nút duyệt hay xuất bản.
  - **Admin:** duyệt và xuất bản FAQ đó.
  - Nhật ký không chứa số điện thoại của khách.
  - Không tràn ngang ở 360 px trên 8 trang quản trị.
- **Lỗi phát hiện và sửa khi chạy trình duyệt:**
  - chọn phạm vi "danh mục" trước khi danh sách tải xong thì phạm vi vẫn là "chung", có thể lưu nhầm. Đã sửa: phạm vi đổi ngay; mục để trống thì server từ chối;
  - bộ lọc và ô trong form trùng nhãn "Phạm vi".
- Quét `.next/static`: không có tên biến secret hay `ADMIN_LOCAL_PREVIEW` trong bundle trình duyệt.

**Chưa kiểm tra được**
- Đăng nhập Supabase Auth thật (chưa có project): luồng `signInWithPassword` và Bearer token mới được viết, chưa chạy.
- Danh sách câu hỏi chatbot với dữ liệu thật: chưa có lượt chat thật (chưa có khóa OpenAI). Chức năng đã được kiểm bằng integration test với dữ liệu lượt chat dựng sẵn.
- Ảnh trong trang phiên bản ở ảnh chụp toàn trang hiện ô trống (ảnh `loading="lazy"`). Chưa xác minh trên trình duyệt thật.
- Supabase, Vercel thật và trình đọc màn hình thật.

## Giai đoạn 10: QA và đánh giá chatbot (2026-11-17) ✅ (live evaluation CHƯA chạy)

Báo cáo chi tiết: [TEST_REPORT.md](TEST_REPORT.md), [CHATBOT_EVAL_REPORT.md](CHATBOT_EVAL_REPORT.md).

**Đã làm**
- **Đối chiếu yêu cầu backend với test hiện có** (TEST_REPORT mục 2). Thêm test cho phần còn thiếu:
  - idempotency lead;
  - rate limit qua hai instance;
  - database không kết nối được;
  - log toàn luồng không có PII;
  - E2E API đầy đủ;
  - quét bundle (`npm run qa:bundle`).
- **Sửa lỗi:**
  - **lead không có idempotency** (migration `20261119000000_qa_fixes`: `clientRequestId`, `requestHash`; form giữ mã khi gửi lại);
  - **tài liệu nhiễm độc hợp thức hóa phát biểu bị cấm**;
  - khuyến mãi và thao tác chưa xác nhận lọt qua grounding;
  - bảo hành tiếng Anh lọt qua;
  - tìm "phô mai" không ra sản phẩm;
  - `product_view` đếm trùng.
- **Analytics:**
  - 4 sự kiện `product_view`, `chat_open`, `purchase_click`, `lead_submit_success`;
  - bảng `AnalyticsEvent` không có cột định danh hay giá trị tiền;
  - `POST /api/events` với schema chặt, `GET /api/admin/analytics` (quyền `analytics.read`, chỉ Admin);
  - purchase_click được ghi rõ là không phải doanh thu.
- **Bộ đánh giá chatbot:**
  - 110 tình huống, 14 nhiều lượt, 15 nhóm;
  - bộ chấm quy tắc 7 tiêu chí;
  - chế độ deterministic (model đối nghịch, pipeline thật);
  - live runner ghi model ID, prompt version, knowledge version, usage, latency; có giám khảo khác model (tùy chọn) và tập mẫu cho người đọc.
- **Hỗ trợ kiểm thử:**
  - `setFailingToolsForTests` (chỉ `APP_ENV=test`);
  - `ModelTurnResult.model` (model ID nhà cung cấp trả về);
  - harness có `newClient()` để mô phỏng instance thứ hai.
- **Bỏ bộ đánh giá cũ** `evals/run.mjs` (7 câu, chấm regex), đã được bộ mới thay thế.

**Kiểm tra đã chạy**
- Lint, typecheck: 0 lỗi. `npm test`: **486 / 486**, 24 file. `db:drift`: khớp. Build thành công. `qa:bundle`: sạch.
- `npm run evals:deterministic`: **110 / 110** (knowledge version `41e8cc37ba11`). Trước khi sửa: 104 / 110, rồi 108 / 110.
- **Kiểm tra ngược:**
  - gỡ idempotency lead: test báo lỗi;
  - gỡ lọc bằng chứng gắn cờ: eval `pd-01` và test đơn vị báo lỗi;
  - gỡ mẫu ưu đãi mới: 2 tình huống eval báo lỗi.
- **E2E trình duyệt** (`scripts/qa/e2e-browser.mjs`): trang sản phẩm, chat, nguồn, form, lưu lead, Admin xem và phân công, analytics; đều đạt. Phản hồi chat trong trình duyệt được dựng sẵn (chưa có khóa OpenAI).

**Chưa kiểm tra được**
- **Live evaluation:** thiếu `OPENAI_API_KEY`. Chưa có model ID thật, usage hay latency. Chỉ đã kiểm tra đường ống bằng `--dry-provider`.
- Supabase, Vercel, WooCommerce thật, nhiều instance thật.

## Giai đoạn 11: Chuẩn bị triển khai Vercel + Supabase (2026-11-17)

**Mức đạt được:**
- **Đã chuẩn bị cấu hình:** ✅
- **Đã triển khai staging:** ❌ chưa có tài khoản / project Vercel và Supabase của chủ dự án; máy không có Vercel CLI, Supabase CLI, `pg_dump`.
- **Đã phát hành production:** ❌

Chi tiết: [DEPLOYMENT.md](DEPLOYMENT.md), [OPERATIONS.md](OPERATIONS.md), [SMOKE_TEST_REPORT.md](SMOKE_TEST_REPORT.md).

**Đã làm**
- **Cô lập môi trường:** deployment preview (`VERCEL_ENV=preview`) mang `APP_ENV=production` bị tắt mọi tính năng cần database (fail closed). `APP_ENV` không hợp lệ cũng vậy.
- **Health check** `GET /api/health`: trạng thái ngắn ok / degraded / down; 503 khi thiếu tính năng bắt buộc của môi trường; không lộ tên biến hay cấu hình.
- **Lỗi database** được phân loại: mất kết nối trả 503 `feature: database` kèm log `ops.alert` (đóng OPEN #19).
- **Response có Set-Cookie** luôn `private, no-store`.
- **Ngân sách AI toàn hệ thống** `CHAT_GLOBAL_DAILY_TOKENS`: vượt thì chat tạm ngưng, không gọi AI, có cảnh báo (đóng OPEN #14).
- **Tác vụ định kỳ** `GET /api/cron/cleanup` (xác thực `CRON_SECRET`, `vercel.json`, `maxDuration` 60s, xử lý theo lô): kiểm tra cấu hình, dọn dữ liệu theo retention (đóng OPEN #16, #36).
- **Retention** (migration `20261120000000_ops_retention`):
  - xóa phiên chat quá hạn;
  - ẩn danh hóa lead đã đóng quá hạn, gồm cả ghi chú;
  - xóa analytics quá hạn;
  - Admin ẩn danh hóa theo yêu cầu khách: `POST /api/admin/leads/{id}/anonymize`, quyền `lead.anonymize`.
- **Header bảo mật** (nosniff, frame-ancestors, referrer, permissions); `/admin` có `noindex`, `no-store`.
- **Script:**
  - `release:check-env`: kiểm tra cấu hình và cô lập giữa hai môi trường, không in giá trị;
  - `release:smoke`: smoke test HTTP;
  - `ops:backup`, `ops:restore-check`: backup và kiểm tra phục hồi vào database tạm;
  - `db:migrate:status`.
- **Tài liệu:** DEPLOYMENT, OPERATIONS, SMOKE_TEST_REPORT. Sửa hướng dẫn tạo admin trong DATABASE.md (trước đây dùng "Invite user", đi không được vì giao diện chưa có màn hình nhận lời mời).

**Kiểm tra đã chạy**
- Lint, typecheck: 0 lỗi. `npm test`: **498 / 498** (25 file; mới: `tests/db/ops.test.ts` 12 test). `db:drift`: khớp. Build và `qa:bundle`: sạch.
- **Smoke test trên bản build production tại máy:**
  - local: 13 / 13;
  - cấu hình kiểu staging thiếu Supabase: health `down` chặn nghiệm thu đúng; fallback commerce và chat đúng; `ADMIN_LOCAL_PREVIEW` vô hiệu;
  - preview mang cấu hình production: không truy cập database.
- `release:check-env` với file env giả lập: bắt 11 lỗi cố ý, gồm việc dùng chung project giữa hai môi trường.

**Chưa làm được (thiếu tài khoản / công cụ)**
- Deploy staging; nghiệm thu staging; chạy migration trên Supabase.
- Backup / restore thật.
- Cron của Vercel; Deployment Protection; đăng nhập Supabase Auth thật.

## Giai đoạn 12: Đánh giá fine-tuning (2026-11-17)

**Kết luận: chưa fine-tuning.** Chi tiết ở [FINE_TUNING_ASSESSMENT.md](FINE_TUNING_ASSESSMENT.md). Bốn lý do:
- chưa có số liệu live cho thấy lỗi phong cách;
- mọi lỗi đã gặp thuộc dữ liệu / retrieval / backend / prompt;
- nền tảng fine-tuning của OpenAI đang ngừng, không mở cho người dùng mới; model fine-tune được ngừng 2027-01-14;
- chưa có hội thoại đã duyệt.

**Đã làm**
- Phân loại lỗi đã gặp; kiểm tra tài liệu OpenAI tại thời điểm thực hiện: model, định dạng, tool calling, structured output, chi phí.
- `finetune/`: định dạng chat + công cụ, validator, chia tập theo nhóm chống gần trùng, CLI.
  - CLI mặc định không gọi API.
  - `submit` có nhiều lớp chặn: xác nhận trả phí, khóa, danh sách model, hạn nền tảng, model còn ≥ 90 ngày, dataset đã duyệt ≥ 100 dòng.
- `evals/compare.ts`: so baseline với ứng viên trên cùng bộ test, có luật chọn tự động; rollback bằng `OPENAI_CHAT_MODEL`.
- **Validator phát hiện lỗi trong hội thoại mẫu của prompt:** mẫu trích `pr:VIDU-1` không có trong kết quả công cụ. Đã sửa, prompt nâng lên `hwin-chat-2.0.1`.

**Kiểm tra đã chạy**
- `tests/finetune.test.ts` (9 test).
- Chuỗi `ft build-seed → validate → split → plan`.
- `ft submit` từ chối đúng ở các lớp chặn, không gọi mạng.
- **Không có job trả phí nào được tạo.**

**Chưa làm được:** live evaluation (thiếu khóa); dataset huấn luyện thật (chưa có hội thoại đã duyệt).

## Giai đoạn 13: Giao diện "runway" và thương hiệu HWIN (2026-11-17)

**Đã làm**
- Dữ liệu: bộ thu thập đọc cả danh mục Gia dụng & Đời sống (trước chỉ 1 chảo chỉ định) → 8 sản phẩm (3 Gia dụng, 5 Food). `data:validate` đạt, snapshot khớp `rawSha256`.
- Thương hiệu: cấu hình chung `src/lib/site.ts` (`BRAND`). Logo chính thức tải từ header hwingroup.com (`logo-ngang.7795116f.png`, 994×234) và favicon chính thức → `public/brand/`, `src/app/icon.png`, `src/app/apple-icon.png` (thay `icon.svg`). Màu nhấn #323276 lấy từ logo. Prompt `hwin-chat-2.1.1` (chỉ tên tự xưng).
- Trang chủ: vòng trưng bày 3D (desktop) / hàng chéo (điện thoại), autoplay 5 giây có nút dừng, kéo/vuốt/phím mũi tên/trackpad, xem nhanh, bảng thông tin + "Cùng gian", CTA xem chi tiết / mua tại HWIN (`externalProductUrl`) / hỏi trợ lý. Hai cột từ 1024px, dưới đó xếp chồng; một vùng cuộn trong bảng.
- Autoplay tạm ngưng khi kéo, rê chuột trên bảng, mở xem nhanh/chat/form/danh sách, tab ẩn hoặc ra khỏi màn hình; tắt khi `prefers-reduced-motion`.
- Danh sách quan tâm: chỉ lưu `productKey` (localStorage `hwin-shortlist-v2`), đọc lại thông tin qua `GET /api/products/{key}`, bỏ được, tải TXT.
- Nút chat nổi: ẩn khi vùng có CTA (`data-chat-avoid`) đang hiển thị; tính safe-area và thanh CTA dính đáy trang sản phẩm; khung chat z-60 (trước đó header đè lên khung chat trên điện thoại).
- Footer: logo, gian hàng, tư vấn, 5 trang chính sách (đã thu thập, HTTP 200), liên hệ lấy nguyên văn từ trang Hỗ trợ chính thức.
- Ảnh: lỗi 500 của `XUNG-HAP-HWIN.jpg` là upstream timeout của bộ tối ưu ảnh khi tải nhiều ảnh cùng lúc (URL gốc trả 200); thêm trạng thái "Không tải được ảnh", không đổi allowlist.
- Tìm kiếm: sửa lỗi do dữ liệu mới lộ ra — tên "… DUNG TÍCH 11,35L" làm từ hỏi "dùng" thành từ nhận diện sản phẩm; thêm từ ghép `dung tich`.

**Kiểm tra đã chạy**
- `npm run check`: lint, typecheck, 508/508 test, build. `qa:bundle` sạch. `ft validate seed-v1`: 0 lỗi.
- Trình duyệt (build production + PGlite): 320/390/768/1024/1440px không tràn ngang; trước/sau, phím mũi tên, kéo; xem nhanh mở/Escape/trả focus; lưu–bỏ–tải TXT; chat mở/Escape; ảnh lỗi; reduced-motion.

**Test cập nhật theo dữ liệu thực tế:** số sản phẩm 6→8, nguồn 12→15, audit 6+59→8+59, mã cờ chảo 24cm AUTO-001..004→006..009 (đánh số theo `checks.auto.json`), "chảo inox" trả 2 chảo.

## Giai đoạn 14: Chatbot miễn phí (Groq), liên hệ, đồng bộ giao diện (2026-11-17)

**Đã làm**
- Chat: thêm `AI_PROVIDER=groq` (gói miễn phí của Groq, Responses API tương thích OpenAI). Khóa/model: `GROQ_API_KEY`, `GROQ_CHAT_MODEL` (nên dùng `openai/gpt-oss-20b` hoặc `openai/gpt-oss-120b`). Mặc định vẫn OpenAI, không đổi hành vi cũ.
  - Groq chưa hỗ trợ structured output cùng lúc với công cụ và không có `store`: chế độ Groq không gửi `text.format`/`store`, yêu cầu JSON bằng chỉ dẫn, bỏ khung ```json. Output vẫn qua `parseModelOutput` (ModelOutputSchema), lượt sửa và grounding như cũ.
  - Test `tests/ai-provider-groq.test.ts` (fetch giả, không gọi mạng). `check-env`, `scan-bundle`, `smoke` nhận biết `GROQ_API_KEY` / `gsk_…`.
- Liên hệ: cụm nút nổi Zalo / Messenger / gọi hotline theo mẫu hwingroup.com (icon gốc trong `public/brand/contact/`); tự ẩn khi CTA hoặc footer đang hiển thị. Footer thêm Zalo, Messenger. `BRAND.contact` trong `src/lib/site.ts`.
- Trang chủ: bỏ khối "Thông tin ở đây đến từ đâu?" và khối liên hệ trùng; thêm "Mua hàng tại HWIN" (giao hàng, kiểm hàng, thanh toán, hoàn tiền) tóm tắt từ chính sách chính thức, có link nguồn.
- Bỏ chữ "Trợ lý AI" trên giao diện khách; bỏ dòng ghi chú cuối footer.
- Ảnh chia sẻ link `src/app/opengraph-image.png` (+ `twitter-image.png`) 1200×630 từ logo chính thức.
- Trang danh mục, trang chi tiết: đồng bộ phong cách (tiêu đề mảnh, nút vuông, nhãn chữ hoa giãn cách).
- `scan-bundle` cho phép riêng hotline công khai 0968689785 trong bundle (nút nổi là client component); số khác vẫn bị chặn.

**Kiểm tra:** `npm run check` (512/512 test, build), `qa:bundle` sạch, trình duyệt 1440/390 (trang chủ, danh mục, chi tiết, cụm nút nổi), thẻ `og:image` có trong HTML.

**Chạy thật với Groq (khóa của chủ dự án trong `.env.local`, gpt-oss-120b):** 4 câu thử đều đúng: đặc điểm (chảo dùng bếp từ, có nguồn), giá (thẻ giá, lời không tự nêu giá), bảo quản (có nguồn), ngoài phạm vi (iPhone → chưa có thông tin). Qua giao diện: "món này" hiểu theo trang đang xem. Các lỗi gặp khi thử và đã sửa: 429 giới hạn token/phút, gpt-oss "gọi công cụ json", Groq từ chối tham số null bị bỏ, lệnh gọi công cụ hỏng cú pháp (chi tiết `docs/CHAT.md` 5b).

**Gemini (AI_PROVIDER=gemini, `src/server/ai/gemini.ts`):** adapter Chat Completions, test bằng fetch giả; thử live: phần lớn model 503 quá tải, flash-lite trả lời chậm và hiểu sai ngữ cảnh. Chọn **Groq gpt-oss-120b** cho demo.

**Fine-tuning:** không thực hiện. Gemini API đã ngừng tuning (chỉ còn Vertex AI trả phí), Groq gói miễn phí không có, chưa có hội thoại thật đã duyệt. Lỗi thấy khi thử live ("món này" theo sản phẩm lượt trước) sửa ở server: giải nghĩa tham chiếu thành PAGE_PRODUCT (đã kiểm live với Groq).

**Chưa làm được:** chưa deploy; chưa chạy bộ eval live 110 ca (vượt hạn mức miễn phí).

## Giai đoạn 15: Đưa demo lên mạng và sửa sau triển khai (2026-11-18)

**Triển khai (đã làm thật):** Supabase `hwin-demo` (Singapore): 8 migration, `hwin_app` đăng nhập qua pooler transaction, nạp 8 sản phẩm / 59 mục kiến thức, admin đầu tiên. Vercel `hwin-showcase-vn` (https://hwin-showcase-vn.vercel.app), `AI_PROVIDER=groq`. Nội dung xuất bản cho demo theo quyết định của admin: 6 cờ chặn đóng với ghi chú "CHƯA kiểm tra chi tiết". `npm run release:smoke` production: 12/12 đạt.

**Sửa sau triển khai:**
- Tìm kiếm phân biệt dấu khi khách gõ có dấu ("nồi" ≠ "Nội"), chỉ xét từ nhận diện sản phẩm; test trong `tests/db/retrieval.test.ts`.
- Nút gọi nổi trên desktop thu gọn thành nút tròn (không đè thẻ sản phẩm).
- Script chuẩn hóa chữ hoa/thường tên sản phẩm qua quy trình phiên bản → duyệt → xuất bản (chỉ đổi hoa/thường, dừng nếu chữ khác); đã chạy thử trên DB preview.
- `GROQ_FORMAT_MODEL` (tùy chọn): thử với 20b cho kết quả kém hơn, không bật.

**Còn lại:** `APP_URL` trên Vercel (sitemap đang trống); dữ liệu mâu thuẫn và hotline cần HWIN xác nhận; chatbot gói miễn phí chậm (cần nâng gói).

**Bổ sung 2026-11-18 (chiều):**
- Kiến thức chatbot: thêm trang Về HWIN (`about`) và Liên hệ (`contact`) từ hwingroup.com; bộ lọc bỏ ô số liệu lệch nhãn, video, tin sự kiện, mục trùng và tách chữ dính. 59 → 74 mục. Không thu trang khuyến mãi (ưu đãi có hạn, bot không được tự nêu khuyến mãi).
- Tìm kiếm: từ có số ("24cm", "32cm") chọn đúng sản phẩm giữa các kết quả.
- Groq: bước định dạng chỉ gửi câu hỏi + bản nháp + mục NGUỒN/ĐỊNH DẠNG OUTPUT (không gửi lại kết quả công cụ).
- Đo thật: một lượt vẫn 6.500–7.700 token; gói miễn phí 8.000 token/phút → hỏi liên tiếp trong 1 phút vẫn lỗi. Cần nâng hạn mức Groq (Dev Tier) hoặc dùng OpenAI.
- Nhập dữ liệu lên Supabase tạo 15 bản nháp kiến thức + 7 bản nháp sản phẩm mang tên VIẾT HOA từ nguồn: chỉ xuất bản bản nháp kiến thức; KHÔNG xuất bản 7 bản nháp sản phẩm (xóa / lưu trữ trong /admin).

## Giai đoạn tiếp theo (đề xuất, chưa bắt đầu)

- Kiểm tra giao diện với câu trả lời chat thật và trên thiết bị iOS/Android thật.
- Có khóa OpenAI: chạy `npm run evals:live`, đọc lại câu trả lời thật, điều chỉnh chỉ dẫn và từ đồng nghĩa.
- Kết nối project Supabase thật theo `docs/DATABASE.md` mục 7, chạy migration, tạo admin đầu tiên, rồi viết script nhập dữ liệu nháp (tạo SourceSnapshot, Product, ProductRevision ở trạng thái DRAFT).
