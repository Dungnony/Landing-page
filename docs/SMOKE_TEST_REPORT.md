# SMOKE TEST REPORT

## Trạng thái

| Mức | Trạng thái | Bằng chứng |
|---|---|---|
| Đã chuẩn bị cấu hình | ✅ | Code, `vercel.json`, script, tài liệu; smoke test trên bản build production **tại máy** (dưới đây) |
| Đã triển khai staging | ❌ **Chưa** | Chưa có project Vercel / Supabase; không có Vercel CLI / Supabase CLI |
| Đã phát hành production | ❌ **Chưa** | |

**Phạm vi.** Mọi kết quả dưới đây chạy trên **máy phát triển**:
- ứng dụng: `next build` + `next start` (NODE_ENV=production), cổng 3100;
- database: PostgreSQL trong tiến trình (PGlite), đủ migration, role `hwin_app`; dữ liệu là catalog công khai trong `data/` (`npm run preview:db`);
- secret: giá trị ngẫu nhiên tạo tại chỗ, dùng một lần.

Kết quả **không** thay cho smoke test trên staging thật: chưa kiểm được Supabase Auth, Supavisor, CDN của Vercel, Deployment Protection, Cron của Vercel.

Ngày chạy: 2026-11-17. Lệnh: `node scripts/release/smoke.mjs <url> --expect-env <env> [--write-lead]`.

## Lượt A: `APP_ENV=local`, commerce `mock`, chưa có Supabase và OpenAI

**13 / 13 đạt.**

| Kiểm tra | Kết quả | Chi tiết |
|---|---|---|
| Health: không lộ cấu hình, đúng môi trường | ĐẠT | `degraded`: database ok, kết nối ok; auth, chat `unconfigured`; commerce ok |
| Trang `/`, `/gia-dung`, `/food`: 1 H1, không lộ secret, noindex | ĐẠT | 415 / 69 / 48 ms (lần đầu có khởi động lạnh) |
| Danh sách sản phẩm công khai | ĐẠT | 6 sản phẩm; mọi link mua là `https://hwingroup.com/san-pham/…` |
| Trang sản phẩm và ảnh tối ưu | ĐẠT | `/_next/image` trả `image/jpeg` |
| Giá | ĐẠT | `available`, `mock` (chỉ được phép ở local), stock `unknown` |
| Chat | ĐẠT | 503: giao diện báo chưa khả dụng (chưa có khóa OpenAI) |
| API quản trị không đăng nhập | ĐẠT | 6 endpoint trả 401 / 503, cache private; đăng nhập preview không tồn tại trong bản build |
| Cron không có secret | ĐẠT | 401 |
| Analytics từ chối PII | ĐẠT | trường `phone` bị 400 |
| Header bảo mật | ĐẠT | nosniff, referrer-policy, frame-options; không có `x-powered-by` |
| Form lưu thật (`SMOKE TEST`) | ĐẠT | 201; gửi lại cùng `clientRequestId` trả cùng `leadId` |

Cron có secret đúng: `{"status":"degraded","alerts":[],"retention":{"counts":{…0…},"complete":true}}`.

## Lượt B: `APP_ENV=staging`, chưa có Supabase / OpenAI, commerce `disabled`, cố tình đặt `ADMIN_LOCAL_PREVIEW=1`

**11 / 12. Kết quả mong đợi là chặn nghiệm thu.**

| Kiểm tra | Kết quả | Chi tiết |
|---|---|---|
| Health | **TRƯỢT (đúng)** | `down`: `auth: unconfigured`. Staging bắt buộc có đăng nhập, nên smoke test thoát với mã 1 và chặn nghiệm thu. |
| Trang, sản phẩm, ảnh, link mua | ĐẠT | |
| Giá | ĐẠT | `unavailable (not_configured)`; trang hiện **"Xem giá và mua tại HWIN"** |
| Chat | ĐẠT | Tạo phiên 201; chat 503 "chưa khả dụng" |
| API quản trị, cron, analytics, header | ĐẠT | `ADMIN_LOCAL_PREVIEW=1` **không có tác dụng** trong bản build production (đăng nhập preview trả 404) |
| robots.txt | ĐẠT | `Disallow: /` |

## Lượt C: giả lập deployment preview mang cấu hình production (`VERCEL_ENV=preview`, `APP_ENV=production`)

| Kiểm tra | Kết quả |
|---|---|
| `/api/health` | `down`; database, auth, leads, chatSessions, chat đều `misconfigured` |
| `GET /api/products` | 503 `feature: database`: **không truy cập database** |
| `POST /api/leads` | 503, không lưu |
| Trang chủ | 200, hiển thị thông báo "đang cập nhật" (không lỗi trắng) |

## Kiểm tra độc lập khác (cùng ngày)

| Lệnh | Kết quả |
|---|---|
| `npm run lint` / `typecheck` | 0 lỗi |
| `npm test` | 498 / 498 đạt (25 file), gồm `tests/db/ops.test.ts` (12) cho health, chặn preview, cron, retention, ẩn danh hóa, ngân sách AI, Set-Cookie |
| `npm run db:drift` | khớp |
| `npm run build` + `npm run qa:bundle` | sạch |
| `release:check-env` với file env **giả lập** | Cấu hình staging hợp lệ: 0 lỗi. Cấu hình production sai cố ý: 11 lỗi được bắt, gồm: <ul><li>khóa service_role ở biến công khai;</li><li>cổng 5432, user postgres;</li><li>`mock`;</li><li>`ADMIN_LOCAL_PREVIEW`;</li><li>dùng chung project / pepper với staging.</li></ul> |
| `ops:backup`, `ops:restore-check` | **Chưa chạy:** máy chưa có `pg_dump` / `pg_restore`, chưa có database Supabase |

## Sau khi có staging

Chạy lại theo DEPLOYMENT.md mục 8, rồi thêm một mục ở đây gồm: ngày, commit (`version` trong health), URL, kết quả từng dòng, checklist thủ công.
