# OPERATIONS

Vận hành sau khi triển khai. Cấu hình và quy trình phát hành: [DEPLOYMENT.md](DEPLOYMENT.md).

## 1. Health check

`GET /api/health` là endpoint công khai, không cache. Nó chỉ trả trạng thái ngắn, **không** có tên biến, giá trị cấu hình hay lỗi chi tiết.

```json
{ "status": "ok|degraded|down", "appEnv": "production", "version": "<commit 12 ký tự>",
  "checks": { "database": "ok", "databaseConnection": "ok", "auth": "ok", "leads": "ok", "chatSessions": "ok", "chat": "ok|unconfigured", "commerce": "ok|disabled" } }
```

| Trạng thái | HTTP | Ý nghĩa |
|---|---|---|
| `ok` | 200 | Mọi thứ hoạt động |
| `degraded` | 200 | Tính năng tùy chọn thiếu hoặc lỗi (chat, commerce). Website vẫn chạy nhờ fallback. |
| `down` | 503 | Thiếu tính năng **bắt buộc** của môi trường (database, đăng nhập, form, phiên chat), hoặc không kết nối được database |

**Giám sát:**
- Đặt uptime monitor (Vercel Monitoring hoặc dịch vụ ngoài) gọi `/api/health` mỗi 1–5 phút.
- Cảnh báo khi HTTP 503 hoặc `status ≠ ok` kéo dài quá 5 phút.

## 2. Log

**Request:**
- Mọi response API có header `x-request-id`. Lỗi trả về cũng có `error.requestId`.
- Khách hoặc nhân viên báo lỗi thì xin mã này rồi tìm trong Vercel → Logs.

**Sự kiện có cấu trúc (JSON):**

| `event` | Khi nào | Nội dung |
|---|---|---|
| `chat.turn` | Mỗi lượt chat | requestId, kind, model, promptVersion, token, latency, số lần gọi công cụ, số lỗi công cụ, ghi chú grounding. **Không có nội dung hội thoại.** |
| `ops.alert` `database_unavailable` | Không kết nối được database (API trả 503 `feature: database`) | requestId, mã lỗi ngắn |
| `ops.alert` `chat_global_budget_exceeded` | Vượt `CHAT_GLOBAL_DAILY_TOKENS` | đã dùng / giới hạn |
| `ops.alert` `config_problem` | Cron phát hiện tính năng bắt buộc thiếu hoặc sai | danh sách `tên:trạng thái` |
| `ops.cron.cleanup` | Mỗi lần cron chạy | trạng thái, số bản ghi đã dọn |

**Không ghi log:**
- nội dung chat, tên, số điện thoại, email của khách;
- token phiên, secret, chuỗi kết nối.

Có test kiểm tra điều này (`tests/db/qa.test.ts`, `tests/resilience.test.ts`).

**Cảnh báo chủ động:**
- Dự án không tự gửi email hay chat cảnh báo.
- Cấu hình Vercel Log Drain, hoặc alert theo truy vấn log, cho `"event":"ops.alert"`.
- Cộng thêm uptime monitor ở mục 1.

## 3. AI: usage, ngân sách, giới hạn

| Lớp | Giới hạn | Cấu hình |
|---|---|---|
| Mỗi lượt | ≤ 4 vòng công cụ, ≤ 8 lần gọi, ≤ 1200 token output mỗi lần gọi, ≤ 25 giây | `CHAT_MAX_*`, `CHAT_TIMEOUT_MS` |
| Mỗi phiên | 30 tin nhắn / giờ; 100.000 token / ngày | `CHAT_SESSION_DAILY_TOKENS` |
| Mỗi IP | 60 tin nhắn / giờ; 20 phiên / giờ | cố định (`src/server/usage/limits.ts`) |
| **Toàn hệ thống** | mặc định **2.000.000 token / ngày** | `CHAT_GLOBAL_DAILY_TOKENS` |

**Khi vượt trần toàn hệ thống:**
- chat trả 503 "tạm ngưng" và mời để lại yêu cầu tư vấn;
- không gọi AI;
- phát log `ops.alert`.

Bộ đếm reset theo ngày, tính từ 00:00 UTC.

**Theo dõi:**
- `/admin/chat` → "Sử dụng và lỗi" (chỉ Admin): lượt, phiên, token, latency p50 / p95, lỗi theo mã, model, phiên bản prompt.
- Đặt thêm **giới hạn chi tiêu trên tài khoản OpenAI** (project riêng cho staging và production; usage limit / budget alert). Đây là lớp chặn cuối nếu cấu hình ứng dụng sai.

**Giới hạn khác:**
- Yêu cầu tư vấn: 5 / IP / 10 phút.
- Analytics: 300 sự kiện / IP / giờ.
- Các bộ đếm nằm trong database (bảng `UsageBucket`), nên áp dụng chung cho mọi instance serverless.

## 4. Tác vụ định kỳ

`GET /api/cron/cleanup`, khai báo trong `vercel.json`, chạy 02:00 giờ Việt Nam mỗi ngày.

- **Xác thực:**
  - `Authorization: Bearer $CRON_SECRET`, so sánh an toàn thời gian;
  - thiếu `CRON_SECRET` thì trả 503 và không chạy; sai thì trả 401.
- **Việc làm:**
  - kiểm tra cấu hình, phát `ops.alert` nếu tính năng bắt buộc có vấn đề;
  - dọn dữ liệu theo retention (mục 5).
- **Giới hạn nền tảng:**
  - `maxDuration = 60` giây; việc dọn chạy theo lô và dừng trước 45 giây, phần còn lại làm ở lần sau;
  - chạy nhiều lần không gây hại;
  - gói Hobby của Vercel chỉ cho mỗi ngày một lần và giờ chạy không chính xác. Gói cao hơn đặt được lịch dày hơn.
- **Chạy tay:** Vercel → Settings → Cron Jobs → Run, hoặc `curl -H "Authorization: Bearer <CRON_SECRET>" https://<domain>/api/cron/cleanup` từ máy người vận hành.

## 5. Thời hạn lưu dữ liệu (retention)

| Dữ liệu | Xử lý | Biến | Mặc định |
|---|---|---|---|
| Phiên chat (lượt, tin nhắn đã che PII) | Xóa phiên không hoạt động quá hạn; lead liên quan được giữ, mất liên kết phiên | `CHAT_RETENTION_DAYS` | 30 ngày |
| Bộ đếm hạn mức, giá đệm | Xóa khi hết hạn | (cố định) | |
| Yêu cầu tư vấn **đã đóng** | **Ẩn danh hóa** tên, số điện thoại, email, nội dung, ghi chú. Giữ trạng thái và nhật ký. Không xóa, không khôi phục được. | `LEAD_RETENTION_DAYS` (≥ 30) | tắt |
| Sự kiện analytics | Xóa; database chỉ cho xóa sự kiện > 30 ngày | `ANALYTICS_RETENTION_DAYS` (≥ 30) | tắt (giữ) |
| Nhật ký thao tác (AuditLog) | Giữ (chỉ thêm, không chứa PII khách) | | |

**Yêu cầu xóa dữ liệu của khách:**
- Admin mở lead → gọi `POST /api/admin/leads/{id}/anonymize`. Chưa có nút trên giao diện (OPEN #57).
- Có nhật ký thao tác; không khôi phục được.
- Phiên chat của khách tự xóa theo `CHAT_RETENTION_DAYS`.

## 6. Backup và diễn tập phục hồi

**Quy trình chi tiết:** DEPLOYMENT.md mục 7.

**Lịch đề xuất:**
- backup logic hằng ngày hoặc hằng tuần (tùy lượng lead), cộng thêm backup của Supabase nếu gói có;
- diễn tập phục hồi hằng tháng;
- backup trước mọi migration production.

Nhật ký diễn tập:

| Ngày | Người làm | File backup | Thời gian khôi phục | Khớp số dòng / migration | Ghi chú |
|---|---|---|---|---|---|
| (chưa có) | | | | | Chưa có database Supabase và `pg_dump` |

## 7. Xoay vòng secret

| Secret | Cách đổi | Ảnh hưởng |
|---|---|---|
| Mật khẩu `hwin_app` | `ALTER ROLE hwin_app PASSWORD …`, cập nhật `DATABASE_URL` trên Vercel, redeploy | Gián đoạn ngắn giữa hai bước. Làm vào giờ thấp điểm. |
| `VISITOR_TOKEN_PEPPER` | Đổi trên Vercel, redeploy | Mọi phiên chat đang mở hết hiệu lực (khách mở phiên mới); bộ đếm theo IP reset |
| `CRON_SECRET` | Đổi trên Vercel, redeploy | Không |
| `OPENAI_API_KEY` | Tạo khóa mới trên OpenAI, đổi trên Vercel, redeploy, thu hồi khóa cũ | Không |
| Khóa WooCommerce | Tạo khóa Read mới, đổi, thu hồi khóa cũ | Giá tạm "xem tại HWIN" nếu sai |
| Khóa Supabase publishable | Supabase → API keys | Phải build lại vì khóa nằm trong bundle |

**Lộ secret:** đổi ngay theo bảng trên → xem log truy cập trong khoảng thời gian bị lộ → ghi sự cố.

## 8. Xử lý sự cố

| Triệu chứng | Kiểm tra | Xử lý |
|---|---|---|
| Health `down`, `databaseConnection: error` | Supabase status; log `database_unavailable` | Chờ Supabase phục hồi. Website hiện "đang cập nhật", form báo lỗi (không báo thành công giả). Kiểm tra mật khẩu `hwin_app` và pooler. |
| Chat báo "chưa khả dụng" | Health `chat`; log `chat_global_budget_exceeded`; trạng thái OpenAI | Tăng `CHAT_GLOBAL_DAILY_TOKENS` nếu hợp lý, hoặc chờ ngày sau. Kiểm tra khóa / hạn mức OpenAI. |
| Giá không hiện | `/api/products/<key>/offer` → `reason` | `not_configured`: kiểm tra biến WooCommerce. `not_linked`: gán ID sản phẩm WooCommerce. `timeout` / `upstream_error`: phía WooCommerce. |
| Nội dung sai trên web hoặc trong chat | `/admin/products`, `/admin/knowledge` | Thu hồi phiên bản; cache xóa ngay |
| Nhân viên nghỉ việc | `/admin/staff` | Khóa tài khoản (có hiệu lực ngay), khóa luôn user trong Supabase Auth |
| Spam form | `/admin/leads` | Đóng với lý do spam; giới hạn 5 / IP / 10 phút đã chặn phần lớn |
| Khách yêu cầu xóa dữ liệu | Mục 5 | Ẩn danh hóa lead |
