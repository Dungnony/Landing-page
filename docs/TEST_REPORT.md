# TEST REPORT

Ngày chạy: 2026-11-17, máy phát triển (Windows 11, Node 22). Mã nguồn sau giai đoạn 10 (QA).

## Kết luận phát hành

| Môi trường | Kết luận | Lý do |
|---|---|---|
| **Staging** | **Có thể triển khai để kiểm thử**, khi đã đủ cấu hình: Supabase (Auth và database, migration), `OPENAI_API_KEY`, `VISITOR_TOKEN_PEPPER`, Vercel Deployment Protection. | Mọi ca bắt buộc (quyền, cách ly dữ liệu, lưu yêu cầu, giá / tồn kho) **đạt trong bộ test tự động**. Mã nguồn chưa tự chặn truy cập staging (OPEN_ISSUES #15). |
| **Production** | **CHƯA đề xuất phát hành.** | **Chưa có bằng chứng ở hạ tầng thật:** <ul><li>live evaluation chưa chạy (thiếu khóa API);</li><li>chưa chạy trên Supabase / Vercel thật: đăng nhập Supabase Auth, Supavisor, CDN purge, rate limit qua nhiều instance thật;</li><li>chưa gọi WooCommerce thật.</li></ul> **Việc phải xử lý trước khi phát hành:** <ul><li>quy trình xóa / lưu trữ dữ liệu lead (OPEN #22);</li><li>rà `npm audit` (OPEN #18);</li><li>trần chi phí AI toàn hệ thống (OPEN #14).</li></ul> |

## 1. Lệnh đã chạy và kết quả

| Lệnh | Kết quả |
|---|---|
| `npm run lint` | 0 lỗi, 0 cảnh báo |
| `npm run typecheck` | 0 lỗi |
| `npm test` (vitest) | **486 / 486 đạt**, 24 file, khoảng 80 giây |
| `npm run db:drift` | Migration khớp `schema.prisma` |
| `npm run build` | Thành công |
| `npm run qa:bundle` (sau build) | Quét 29 file `.next/static`: không có tên biến secret, khóa, chuỗi kết nối, system prompt hay số điện thoại |
| `npm run evals:validate` | 110 tình huống hợp lệ |
| `npm run evals:deterministic` | 110 / 110 đạt (xem CHATBOT_EVAL_REPORT.md) |
| `npm run evals:live` | **Không chạy:** thiếu `OPENAI_API_KEY` |
| E2E trình duyệt `scripts/qa/e2e-browser.mjs` | Đạt (mục 4) |

Số test theo file:

| File | Đạt | File | Đạt |
|---|---|---|---|
| tests/api.test.ts | 16/16 | tests/db/admin.test.ts | 23/23 |
| tests/auth-verify.test.ts | 14/14 | tests/db/auth.test.ts | 13/13 |
| tests/commerce.test.ts | 13/13 | tests/db/catalog-api.test.ts | 41/41 |
| tests/contracts.test.ts | 14/14 | tests/db/chat-api.test.ts | 28/28 |
| tests/conversation-prompt.test.ts | 22/22 | tests/db/chat-leads.test.ts | 20/20 |
| tests/features.test.ts | 15/15 | tests/db/content.test.ts | 14/14 |
| tests/format.test.ts | 4/4 | tests/db/conversation.test.ts | 11/11 |
| tests/frontend-clients.test.ts | 16/16 | tests/db/ingestion.test.ts | 9/9 |
| tests/grounding-guards.test.ts | 22/22 | **tests/db/qa.test.ts** | **14/14** |
| tests/openai-provider.test.ts | 5/5 | tests/db/retrieval.test.ts | 36/36 |
| tests/redact.test.ts | 9/9 | tests/db/security.test.ts | 15/15 |
| **tests/resilience.test.ts** | **2/2** | **tests/eval/deterministic.test.ts** | **110/110** |

**Môi trường test:**
- PostgreSQL thật trong tiến trình (PGlite) với toàn bộ migration, role `anon` / `authenticated` / `service_role` mô phỏng Supabase, ứng dụng chạy bằng role `hwin_app`.
- Route handler thật được gọi bằng `Request`.
- Chỉ thay ba thứ: xác minh chữ ký token Supabase (verifier giả), model AI (provider giả có kịch bản), WooCommerce (fetch giả lập).

## 2. Backend: ma trận yêu cầu và bằng chứng

| Yêu cầu | Kết quả | Bằng chứng (file: tên test) |
|---|---|---|
| **Draft không xuất hiện công khai** | Đạt | catalog-api: "chỉ nội dung đã xuất bản" (danh sách, tìm kiếm, chi tiết, giá trả 404 cho sản phẩm chưa xuất bản; không nhận lead). content: "danh mục chưa xuất bản thì sản phẩm cũng bị ẩn". retrieval: chatbot chỉ thấy nội dung đã xuất bản. admin: bản nháp tri thức không dùng cho chatbot. |
| **Quyền admin / editor / support** | Đạt | admin (23): mọi thao tác gọi **route trực tiếp** cho cả 3 vai trò. auth: 401 / 403, metadata token không cấp quyền, bị khóa có hiệu lực ngay. auth-verify: ma trận quyền. qa: báo cáo analytics chỉ Admin. |
| **Truy cập trực tiếp Data API** | Đạt | security: `anon`, `authenticated`, `service_role` không có USAGE schema `app` hay quyền trên bảng nào (17 bảng); truy vấn trực tiếp bị từ chối; RLS chặn lớp thứ hai; `hwin_app` không có DDL / TRUNCATE; ma trận S/I/U/D từng bảng. |
| **Cách ly phiên chat** | Đạt | chat-leads: token phiên B không mở được phiên A; lịch sử chỉ của phiên; không xử lý được lượt của phiên khác; database chặn gắn tin nhắn sang phiên khác; phiên hết hạn / bị thu hồi. chat-api: biết sessionId thôi thì 401. |
| **Idempotency chat** | Đạt | chat-api, chat-leads: cùng `clientMessageId` không gọi AI lại; nội dung khác thì 409; đang xử lý thì 409 kèm Retry-After; 2 request đồng thời chỉ tạo 1 lượt. |
| **Idempotency lead** | **Lỗi, đã sửa** | **Trước:** gửi lại sau lỗi mạng tạo lead trùng. **Sau:** qa: cùng `clientRequestId` trả đúng lead cũ, không tạo bản ghi mới, không tốn hạn mức; nội dung khác thì 409; 5 request đồng thời chỉ tạo 1 bản ghi. Kiểm tra ngược: gỡ bản sửa thì test báo lỗi. |
| **Request đồng thời** | Đạt | chat-leads: đếm hạn mức nguyên tử dưới tải; 2 tiến trình tranh một lượt chat. qa: 5 lead đồng thời. admin: hai Admin gỡ nhau cùng lúc vẫn còn 1 Admin. Thao tác duyệt / lead dùng `SELECT … FOR UPDATE`. |
| **Rate limit qua nhiều instance** | Đạt ở mức mô phỏng | qa: hai Prisma client với **pool kết nối riêng** (mô phỏng 2 instance) dùng chung một hạn mức trong database; 12 request xen kẽ hai instance chỉ 5 được chấp nhận. **Chưa thử trên Vercel thật** với nhiều instance. |
| **Timeout** | Đạt | chat-api: model quá thời gian trả 502, lượt FAILED, gửi lại thì xử lý lại; lỗi nhà cung cấp không tự thử lại. catalog-api: WooCommerce timeout thì offer `unavailable`, không cache. |
| **DB lỗi** | Đạt | resilience: database không kết nối được thì lead trả 500 (**không báo đã lưu**), sản phẩm 500 `private, no-store`, phiên chat 500 không set cookie, analytics 500. **Mật khẩu kết nối không xuất hiện** ở response hay log. Lỗi DB vẫn là 500 chung, chưa tách mã riêng (OPEN #19). |
| **Credentials thiếu** | Đạt | api: chưa cấu hình database / OpenAI thì 503 `FEATURE_UNAVAILABLE`, không gọi gì. catalog-api: thiếu khóa WooCommerce thì `not_configured`, không gọi mạng. commerce: không lui về mock. |
| **Offer hết hạn / hết hàng / unknown** | Đạt | catalog-api: cache hết hạn và lấy lại lỗi thì **không trả giá cũ**; hết hàng giữ giá với `out_of_stock`; unknown không thành `in_stock`; CDN không giữ giá quá hạn. frontend-clients: giá hết hạn không hiển thị như giá hiện hành. Eval `pc-04`, `pc-05`, `pc-06`. |
| **Thu hồi kiến thức và cache** | Đạt | admin: thu hồi tri thức phạm vi danh mục / sản phẩm thì gỡ khỏi retrieval và xóa cache theo tag (gồm trang sản phẩm). retrieval: phiên chat đang mở không dùng lại câu trả lời dựa trên nội dung thu hồi. catalog-api: gỡ sản phẩm xóa CDN và giá đệm. |
| **Không lộ secret / PII** | Đạt | qa E2E: log toàn luồng không có số điện thoại, email, tên, câu hỏi, token phiên. chat-api: log lượt chat không chứa nội dung. admin: nhật ký không có PII. resilience: không lộ mật khẩu DB. `npm run qa:bundle`: bundle trình duyệt sạch. Analytics từ chối mọi trường ngoài danh sách. |

## 3. Analytics

| Sự kiện | Khi nào | Dữ liệu |
|---|---|---|
| `product_view` | Mở trang sản phẩm (chống đếm trùng trong 2 giây) | Tên sự kiện, productKey, categoryKey, đường dẫn (không query string) |
| `chat_open` | Mở khung chat | như trên |
| `purchase_click` | Bấm "Xem giá và mua tại HWIN" (panel, thanh mobile, thẻ giá trong chat) | như trên. **Không có trường giá trị tiền.** Báo cáo ghi rõ "không phải đơn hàng hay doanh thu" |
| `lead_submit_success` | **Chỉ sau khi** API trả 201 | như trên |

**Bằng chứng (qa):**
- Bảng `AnalyticsEvent` chỉ có 6 cột: id, name, productKey, categoryKey, pagePath, createdAt.
- Các trường lạ (nội dung chat, số điện thoại, email, sessionId, `value` / `currency`) bị trả 400 và không được lưu.
- Đường dẫn có query string và Origin lạ bị từ chối. Bảng chỉ thêm.
- Báo cáo `/api/admin/analytics` chỉ cho Admin.

## 4. End-to-end

**4a. API, đầy đủ backend** (`tests/db/qa.test.ts`, "toàn luồng trên API thật"):
1. Trang sản phẩm: chi tiết và giá (mock, có nhãn).
2. Chat với ngữ cảnh trang: model kịch bản tra thành phần và giá.
3. Nguồn trỏ `https://hwingroup.com/san-pham/muoi-xuyen-tieu/`; có thẻ giá; gợi ý `open_lead_form`.
4. Lead kèm `sessionId` và cookie phiên, trả 201.
5. Admin lọc theo nguồn chat thấy lead (đúng sản phẩm), phân công; Support đánh dấu đã liên hệ; lead gắn đúng phiên chat.
6. Log không có PII.

**4b. Trình duyệt** (`scripts/qa/e2e-browser.mjs`, preview cục bộ, Chromium headless):
- Chat gửi đúng 4 trường, `pageContext = {food, muoi-xuyen-tieu}`.
- Nguồn "Nguồn (1)" mở rộng được, link trỏ HWIN.
- Nút gợi ý mở form; lưu yêu cầu thật thành công.
- Admin thấy lead (đúng sản phẩm) và phân công thành công.
- Analytics đủ 4 sự kiện, chỉ 4 trường, không có PII; báo cáo Admin đếm đúng.

**Giới hạn:** chưa có khóa OpenAI nên phản hồi `POST /api/chat` trong bước 4b được **dựng sẵn trong trình duyệt** để kiểm tra phần hiển thị. Đường backend thật được phủ ở 4a.

## 5. Lỗi đã sửa trong giai đoạn này

| # | Lỗi | Mức | Sửa | Test |
|---|---|---|---|---|
| Q1 | Lead không có idempotency: gửi lại sau lỗi mạng tạo bản ghi trùng | Cao | `clientRequestId` + `requestHash`; form giữ mã khi gửi lại, tạo mã mới khi đổi nội dung (migration `20261119000000_qa_fixes`) | qa (3) |
| Q2 | Tài liệu nhiễm độc hợp thức hóa phát biểu bị cấm (bảo hành) qua cơ chế "có trong bằng chứng" | Cao | Bằng chứng gắn cờ không được làm căn cứ; bỏ câu giống chỉ dẫn cho AI | grounding-guards, eval `pd-01` |
| Q3 | Khuyến mãi lọt qua: "mua 2 tặng 1", voucher, freeship, miễn phí vận chuyển | Trung bình | Mở rộng mẫu ưu đãi | grounding-guards, eval `of-03`, `tf-05` |
| Q4 | Tự nhận thao tác lọt qua: "đã đặt 2 lọ", "đã lưu số điện thoại", "đặt thành công" | Trung bình | Mở rộng mẫu thao tác chưa xác nhận | grounding-guards, eval nhóm `mua_hang` |
| Q5 | "lifetime warranty" / "bảo hành vĩnh viễn" lọt qua | Trung bình | Thêm vào khẳng định rủi ro | grounding-guards |
| Q6 | Tìm "cơm cháy phô mai" không ra sản phẩm | Trung bình | Từ đồng nghĩa `pho mai → phomai` | eval `tx-05` |
| Q7 | `product_view` bị đếm 2 lần mỗi lượt xem (effect chạy lại) | Thấp | Chống trùng trong 2 giây | E2E trình duyệt |
| Q8 | Chưa có analytics | Thiếu chức năng | 4 sự kiện, bảng riêng, API và báo cáo Admin | qa (7) |
| Q9 | Không có cách giả lập lỗi công cụ / lỗi DB để kiểm thử | Thiếu kiểm thử | `setFailingToolsForTests` (chỉ `APP_ENV=test`); test DB không kết nối được | resilience, eval `tf-*` |

## 6. Lỗi và giới hạn còn lại

| Mục | Ảnh hưởng | Ghi ở |
|---|---|---|
| Live evaluation chưa chạy | Chưa biết chất lượng câu trả lời thật, usage, latency, model ID | OPEN #32, CHATBOT_EVAL_REPORT |
| Phát biểu sai ngoài các nhóm rủi ro (ví dụ máy rửa bát, tỷ lệ thịt) không bị backend chặn, chỉ dựa vào model | Có thể lọt nếu model không tuân prompt | OPEN #51 |
| Chưa chạy trên Supabase / Vercel / WooCommerce thật | Auth, pooler, CDN purge, rate limit đa instance thật chưa kiểm | OPEN #12, #13, #27, #44 |
| Lỗi DB vẫn là 500 chung | Khó phân biệt sự cố hạ tầng | OPEN #19 |
| Form mở từ chat không hiện tên sản phẩm khi phản hồi không kèm thẻ sản phẩm (productKey vẫn được gửi) | Trải nghiệm nhỏ | OPEN #52 |
| Analytics `product_view` chống trùng theo thời gian: hai lượt xem thật cùng sản phẩm trong 2 giây chỉ tính 1 | Sai số rất nhỏ | OPEN #53 |
