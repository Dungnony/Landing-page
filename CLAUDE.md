# Landing page & chatbot — HWIN Group

## Quy tắc bắt buộc trước khi làm việc

Hãy đọc `docs/PROJECT_BRIEF.md`, `docs/API_CONTRACT.md`,
`docs/PROGRESS.md` và `docs/OPEN_ISSUES.md` trước khi sửa mã.
Tiếp tục từ giai đoạn còn thiếu, không khởi tạo lại dự án
hoặc thay đổi kiến trúc đã chốt nếu không có lý do cụ thể.

- Nếu một file trong số trên chưa tồn tại: không tự đoán nội dung, báo cho người dùng và tạo nó từ thông tin đã được người dùng xác nhận (interview / spec).
- Sau mỗi giai đoạn làm xong: cập nhật `docs/PROGRESS.md`; vấn đề chưa giải quyết ghi vào `docs/OPEN_ISSUES.md`.
- Muốn thay đổi kiến trúc hoặc API đã chốt: nêu lý do cụ thể và hỏi người dùng trước, rồi cập nhật `docs/API_CONTRACT.md`.

## Lệnh

- `npm run check`: lint, typecheck, test và build. Chạy trước khi báo một giai đoạn là xong.
- `npm test`: Vitest, không cần database hay dịch vụ ngoài.
- `npm run data:validate`: kiểm tra `data/*.draft.json`.
- Sau khi sửa `prisma/schema.prisma`: `npm run db:generate`, rồi `node scripts/db/migration-diff.mjs` để in SQL còn thiếu (dựng PGlite từ migration hiện có), đưa vào thư mục migration mới. Kiểm tra lại bằng `npm run db:drift`. Không sửa migration đã có.
  Bảng mới phải nằm trong schema `app` (`@@schema("app")`), và migration phải: thu hồi quyền của `anon`/`authenticated`,
  cấp quyền tối thiểu cho `hwin_app`, bật RLS kèm policy cho `hwin_app`. Test `tests/db/security.test.ts` khóa ma trận quyền.
  Prisma không quản lý role/quyền/RLS/trigger/CHECK: viết tay trong migration (xem `prisma/migrations/*_security`).

## Kiến trúc đã chốt

- Contracts API nằm ở `src/lib/contracts.ts` (Zod 4). Sửa contract thì sửa `docs/API_CONTRACT.md` và test trong cùng thay đổi.
- Logic nghiệp vụ chỉ nằm ở `src/server/*`; mỗi module import `server-only`. Route Handler chỉ kiểm tra đầu vào (`parseInput`), gọi service, trả kết quả (`ok`), bọc trong `apiRoute`.
- `src/components` không import `@/server/*` (ESLint chặn).
- Đọc biến môi trường chỉ qua `getEnv()` trong `src/server/config/env.ts`; trạng thái tính năng qua `getFeatures()` / `assertFeature()`.
- Truy vấn sản phẩm công khai PHẢI đi qua `publicProductWhere()` (src/server/catalog/service.ts). Link mua chỉ lấy từ `Product.externalProductUrl`; ảnh và link mua phải qua allowlist `src/lib/allowlist.ts`.
- Cache CDN chỉ cho endpoint công khai (`src/server/public-cache.ts`); thay đổi nội dung công khai phải gọi `purgePublicCache` sau commit.
- Website công khai và chatbot chỉ đọc phiên bản đang xuất bản (`Product.publishedRevisionId`, `KnowledgeEntry.publishedVersionId`) trong danh mục `PUBLISHED`. Sửa nội dung đã duyệt = tạo phiên bản mới.
- Quản trị: mọi route `/api/admin/*` gọi `requireStaff(request, permission)`; vai trò chỉ lấy từ `StaffProfile`, không lấy từ metadata của token. Ma trận quyền: `src/server/auth/permissions.ts` và `docs/DATABASE.md`.
- Thao tác ghi của nhân viên phải gọi `recordAudit()` trong cùng transaction; không ghi thông tin liên hệ của khách vào AuditLog.
- Chatbot chỉ đọc qua 5 công cụ trong `src/server/ai/tools.ts` (registry cố định, không thêm công cụ ghi/SQL/URL). Kết quả là `Evidence` có `evidenceId` theo phiên bản; trước khi dùng lại lịch sử chat phải qua `buildModelHistory()`. Chi tiết: `docs/KNOWLEDGE_PIPELINE.md`.
- Nhập dữ liệu chỉ vào DRAFT qua `src/server/ingestion` (`npm run ingest`); không bao giờ sửa phiên bản đã duyệt/xuất bản.
- Không để promise chạy nền sau khi trả response (ESLint `no-floating-promises`).
- System prompt có phiên bản: `src/server/chat/prompts/system.ts` (+ `examples.ts`, dữ liệu thử). Đổi prompt hoặc ví dụ thì tăng `PROMPT_VERSION` và ghi lịch sử trong `docs/CONVERSATION_GUIDE.md`. Prompt chỉ hỗ trợ; quy tắc kiểm được bằng máy phải nằm ở backend (`grounding.ts`).
- Chat: phiên ẩn danh bằng cookie HttpOnly `hwin_chat`; `src/server/chat/service.ts` điều phối. Output model phải qua `groundOutput()` (giá/tồn kho/khuyến mãi/URL/nguồn) trước khi trả; không thêm đường lui sang model khác hay tự retry (ngoại lệ hẹp duy nhất: chế độ Groq, xem `docs/CHAT.md` mục 5b). Chi tiết: `docs/CHAT.md`.
- Dữ liệu chat luôn lọc theo phiên đã xác thực (`requireChatSession`); tin nhắn đi qua `redactPii` trước khi lưu.
- Test database: `tests/db/*` chạy PGlite với toàn bộ migration, Prisma chạy bằng `SET ROLE hwin_app`. Tài liệu: `docs/DATABASE.md`.
- Mock chỉ chạy khi `APP_ENV` là `local` hoặc `test`. Không thêm đường lui sang mock khi dịch vụ lỗi.
- Tiền là chuỗi thập phân kèm mã tiền tệ; ngày giờ là ISO 8601 UTC, hiển thị bằng `src/lib/format.ts`.
- Next.js 16: `params` trong route và page là Promise. Tài liệu đúng phiên bản nằm ở `node_modules/next/dist/docs`.
