# HWIN: website giới thiệu sản phẩm và chatbot tư vấn

Website tiếng Việt giới thiệu sản phẩm Gia dụng và Food của HWIN, kèm chatbot tư vấn có nguồn và form yêu cầu tư vấn.
Khách mua hàng trên trang HWIN; MVP không có giỏ hàng, thanh toán hay đơn hàng.

Tài liệu: [yêu cầu dự án](docs/PROJECT_BRIEF.md) · [hợp đồng API](docs/API_CONTRACT.md) · [database](docs/DATABASE.md) · [pipeline tri thức](docs/KNOWLEDGE_PIPELINE.md) · [chat](docs/CHAT.md) · [hội thoại](docs/CONVERSATION_GUIDE.md) · [tiến độ](docs/PROGRESS.md) · [việc còn mở](docs/OPEN_ISSUES.md) · [vấn đề dữ liệu](docs/DATA_ISSUES.md)

## Trạng thái

Đã có: cấu trúc, contracts, 13 API route (8 công khai, 5 quản trị), database có phiên bản nội dung, xác thực nhân viên bằng Supabase Auth, giới hạn tần suất, kiểm thử trên PostgreSQL thật (PGlite).
**Chưa có:** giao diện sản phẩm, dữ liệu trong database, chatbot (`POST /api/chat` trả 501), giao diện trang quản trị.
**Chưa chạy trên Supabase thật.** Xem [PROGRESS](docs/PROGRESS.md) và [DATABASE](docs/DATABASE.md).

## Yêu cầu

- Node.js 22.18 trở lên (hoặc 24.11 trở lên), npm 10.

## Chạy local

```bash
npm install            # cài thư viện và sinh Prisma client
cp .env.example .env.local
npm run dev            # http://localhost:3000
```

Ứng dụng chạy được ngay cả khi `.env.local` còn trống: trang chủ hiển thị trạng thái từng tính năng, và API của tính năng
chưa cấu hình trả `503 FEATURE_UNAVAILABLE`. Điền dần biến môi trường để bật từng phần.

### Bật database

Làm theo [docs/DATABASE.md mục 7](docs/DATABASE.md#7-thiết-lập-lần-đầu-trên-supabase):
1. `DIRECT_URL` (role `postgres`) rồi `npm run db:migrate:deploy`.
2. Bật đăng nhập cho role `hwin_app` trong SQL Editor, rồi đặt `DATABASE_URL` bằng role này.
3. Tạo admin đầu tiên (không có mật khẩu mặc định).

Bảng nghiệp vụ nằm trong schema `app`. Các role `anon` và `authenticated` của Supabase Data API không có quyền gì trên schema này.
Ứng dụng truy cập database qua Prisma ở phía server, bằng role `hwin_app` với quyền tối thiểu.

## Lệnh

| Lệnh | Việc |
|---|---|
| `npm run dev` | Chạy local |
| `npm run build` / `npm start` | Build và chạy bản production |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript |
| `npm test` | Kiểm thử (Vitest). Test database chạy trên PostgreSQL trong tiến trình (PGlite) với toàn bộ migration; không cần Docker hay dịch vụ ngoài. |
| `npm run check` | Chạy lint, typecheck, test và build |
| `npm run db:validate` | Kiểm tra schema Prisma |
| `npm run preview:db` | Database preview cục bộ (PGlite và dữ liệu nháp thật, tự xuất bản; chỉ chạy với `APP_ENV=local`). Có tài khoản `preview-admin@` / `preview-editor@` / `preview-support@example.invalid` cho trang quản trị khi đặt `ADMIN_LOCAL_PREVIEW=1` (xem docs/ADMIN.md). Chạy kèm `npm run dev` với `DATABASE_URL=postgresql://postgres@127.0.0.1:54329/postgres` |
| `npm run evals:deterministic` / `evals:live` | Đánh giá chatbot (xem evals/README.md, docs/CHATBOT_EVAL_REPORT.md) |
| `npm run release:check-env` / `release:smoke` | Kiểm tra cấu hình môi trường và smoke test sau deploy (docs/DEPLOYMENT.md) |
| `npm run ops:backup` / `ops:restore-check` | Backup và kiểm tra phục hồi (docs/OPERATIONS.md) |
| `npm run ft -- …` / `evals:compare` | Công cụ dataset fine-tuning (chưa dùng) và so sánh model (docs/FINE_TUNING_ASSESSMENT.md) |
| `npm run qa:bundle` | Sau `npm run build`: quét bundle trình duyệt tìm secret / PII |
| `npm run db:drift` | Kiểm tra migration khớp `schema.prisma` (PostgreSQL trong tiến trình, không cần database ngoài) |
| `npm run db:migrate:dev` | Tạo migration mới khi đổi schema (cần `DIRECT_URL`) |
| `npm run db:migrate:deploy` | Áp dụng migration |
| `npm run data:collect` | Thu thập lại dữ liệu nháp từ hwingroup.com |
| `npm run data:validate` | Kiểm tra dữ liệu nháp |
| `npm run ingest` | Xem chênh lệch giữa dữ liệu nháp và database (không ghi). Thêm `-- --apply` để nhập ở DRAFT. Xem [KNOWLEDGE_PIPELINE](docs/KNOWLEDGE_PIPELINE.md). |
| `npm run evals:validate` | Kiểm tra định dạng bộ câu hỏi đánh giá chatbot |
| `npm run evals:live` | Chấm chatbot đang chạy (chưa dùng được vì chatbot chưa triển khai) |

## Cấu trúc

```
src/app          Trang và Route Handlers (mỏng: kiểm tra đầu vào, gọi src/server, trả kết quả)
src/components   Giao diện. Không được import src/server.
src/lib          Contracts (Zod), định dạng ngày giờ và tiền. Dùng được ở cả client và server.
src/server       Chỉ chạy ở server: config, db, auth, catalog, commerce, knowledge, chat, leads
prisma           Schema và migrations
data             Dữ liệu nháp thu thập từ HWIN và snapshot nguồn
scripts/hwin     Script thu thập và kiểm tra dữ liệu
tests            Kiểm thử
evals            Bộ câu hỏi và chương trình đánh giá chatbot
docs             Tài liệu
```

Quy tắc kiến trúc:

- **Logic nghiệp vụ nằm ở `src/server`**, không viết lại trong component hay route. Ví dụ quy tắc "chỉ nội dung published"
  chỉ có ở `src/server/catalog/service.ts`.
- **Module trong `src/server` import `server-only`.** Import chúng vào client component làm build thất bại, và ESLint báo lỗi
  ngay khi một file trong `src/components` import `@/server/*`.
- **Contracts là nguồn sự thật của API.** Route kiểm tra cả dữ liệu vào và dữ liệu trả ra bằng schema trong `src/lib/contracts.ts`.

## Biến môi trường

Danh sách đầy đủ và chú thích nằm trong [.env.example](.env.example).

| Loại | Biến | Ghi chú |
|---|---|---|
| **Công khai** (đóng gói vào trình duyệt) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Chỉ dùng khóa publishable cho Supabase Auth. Không đặt secret key hoặc service_role vào biến `NEXT_PUBLIC_*`. |
| **Secret** (chỉ server) | `DATABASE_URL`, `DIRECT_URL`, `VISITOR_TOKEN_PEPPER`, `OPENAI_API_KEY`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`, `CRON_SECRET` | Chỉ được đọc trong `src/server/config/env.ts`. Không commit, không ghi log, không dán vào chat. |
| Cấu hình | `APP_ENV`, `APP_URL`, `OPENAI_CHAT_MODEL`, `COMMERCE_MODE`, `WOOCOMMERCE_URL`, `OFFER_TTL_SECONDS`, `COMMERCE_TIMEOUT_MS`, `CHAT_*` (giới hạn chat, xem [CHAT.md](docs/CHAT.md)) | Model AI chọn qua `OPENAI_CHAT_MODEL`, không hardcode trong mã. |

Trạng thái tính năng theo cấu hình (`src/server/config/features.ts`):

| Tính năng | Cần |
|---|---|
| `database` | `DATABASE_URL` |
| `leads` | `DATABASE_URL`, `VISITOR_TOKEN_PEPPER` (ít nhất 32 ký tự; dùng để băm IP cho giới hạn tần suất) |
| `auth` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `DATABASE_URL` (đọc StaffProfile) |
| `chatSessions` | `DATABASE_URL`, `VISITOR_TOKEN_PEPPER` (ít nhất 32 ký tự) |
| `chat` | Như `chatSessions`, thêm `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL` |
| `commerce` | `COMMERCE_MODE=woocommerce` cùng 3 biến `WOOCOMMERCE_*` (URL phải là https) |

## Môi trường và dữ liệu thử

- **local, test:** được dùng `COMMERCE_MODE=mock`. Dữ liệu giả luôn mang `dataSource: "mock"`.
- **staging:** không được dùng mock. Dùng database và WooCommerce thử. Trang có banner STAGING, API có header `x-app-env`,
  và bị chặn lập chỉ mục. Cần bật Vercel Deployment Protection để giới hạn người truy cập.
- **production:** không có mock và không có đường lui sang mock. Dịch vụ lỗi thì API trả lỗi, hoặc offer trả
  `unavailable` kèm link sang HWIN.

## Phiên bản

Ghim chính xác trong `package.json` và `package-lock.json`.

| Thành phần | Phiên bản | Ghi chú |
|---|---|---|
| Next.js (App Router, Turbopack) | 16.4.6 | |
| React | 19.3.1 | |
| TypeScript | 6.0.3 | Chưa dùng 7.x vì `typescript-eslint` 8 yêu cầu TypeScript dưới 6.1. |
| Tailwind CSS | 4.3.5 | |
| Zod | 4.6.7 | |
| Prisma, `@prisma/client`, `@prisma/adapter-pg` | 7.10.1 | Bản ổn định. Thẻ `latest` trên npm đang trỏ tới 8.0.0-rc. |
| `@supabase/ssr` / `@supabase/supabase-js` | 0.12.7 / 2.119.0 | |
| OpenAI SDK | 7.57.0 | Responses API, `maxRetries: 0`, `store: false`. |
| Vitest | 5.1.0 | |
| PGlite / pglite-socket | 0.5.16 / 0.2.19 | Chỉ dùng trong test và `db:drift`. |
| tsx | 4.23.15 | Chạy script TypeScript (`npm run ingest`) với điều kiện `react-server`. |
| `@vercel/functions` | 3.11.3 | `attachDatabasePool` cho pool kết nối trên Vercel. |
| ESLint / `eslint-config-next` | 10.15.0 / 16.4.6 | |
