# TRANG QUẢN TRỊ: hướng dẫn sử dụng và ma trận quyền

Trang quản trị nằm ở `/admin`. Giao diện chỉ là một client của API `/api/admin/*`. Nó không có nguồn dữ liệu riêng: mọi đọc và ghi đi qua cùng service với website, chatbot và pipeline nhập. Server kiểm tra đăng nhập, vai trò và quyền **ở từng request**. Vì vậy ẩn một nút trên giao diện chỉ để gọn, không phải để bảo vệ.

- Chi tiết API: [API_CONTRACT.md](API_CONTRACT.md) mục "Quản trị".
- Xác thực và database: [DATABASE.md](DATABASE.md).

## 1. Đăng nhập

| Môi trường | Cách đăng nhập |
|---|---|
| Staging, production | **Supabase Auth** (email và mật khẩu). Tài khoản tạo trong Supabase (Authentication > Users). Sau đó Admin cấp vai trò ở trang **Nhân viên** bằng User UID. Tài khoản không có hồ sơ nhân viên đang hoạt động sẽ thấy "không có quyền". |
| Máy phát triển, khi chưa có Supabase | **Preview cục bộ.** Chỉ bật khi thỏa đồng thời: `next dev`, `APP_ENV=local`, `ADMIN_LOCAL_PREVIEW=1`, và chưa cấu hình Supabase. Nhập email của một hồ sơ nhân viên có sẵn, không cần mật khẩu. Giao diện luôn hiện nhãn "PREVIEW CỤC BỘ". Bản build production không thể bật chế độ này. |

Chạy preview:

```bash
APP_ENV=local npm run preview:db
# terminal khác, .env.local có:
# APP_ENV=local, DATABASE_URL=postgresql://postgres@127.0.0.1:54329/postgres, ADMIN_LOCAL_PREVIEW=1
npm run dev
```

Tài khoản preview: `preview-admin@example.invalid`, `preview-editor@example.invalid`, `preview-support@example.invalid`.

Lưu ý: preview tự đóng cờ dữ liệu và tự xuất bản để có nội dung xem. Ghi chú đóng cờ nói rõ việc này **chưa** được người duyệt kiểm tra.

## 2. Ma trận quyền

Nguồn sự thật: `src/server/auth/permissions.ts`. Có test khóa đúng ma trận này (`tests/auth-verify.test.ts`).

| Quyền | Cho phép | Admin | Editor | Support |
|---|---|:-:|:-:|:-:|
| `admin.access` | Vào trang quản trị | ✅ | ✅ | ✅ |
| `content.read` | Xem sản phẩm, danh mục, kiến thức (cả bản nháp), nguồn, cờ dữ liệu | ✅ | ✅ | ❌ |
| `content.write` | Soạn và sửa bản nháp; sửa danh mục **chưa** xuất bản; gắn cờ dữ liệu | ✅ | ✅ | ❌ |
| `content.approve` | Duyệt bản nháp | ✅ | ❌ | ❌ |
| `content.publish` | Xuất bản; sửa danh mục đang hiển thị | ✅ | ❌ | ❌ |
| `content.archive` | Thu hồi phiên bản, danh mục | ✅ | ❌ | ❌ |
| `issue.resolve` | Đóng cờ dữ liệu (bắt buộc ghi chú) | ✅ | ❌ | ❌ |
| `lead.read` | Xem yêu cầu tư vấn. Support **chỉ** thấy yêu cầu được phân công cho mình. | ✅ | ❌ | ✅ |
| `lead.read_all` | Xem mọi yêu cầu, lọc theo người phụ trách | ✅ | ❌ | ❌ |
| `lead.assign` | Phân công, bỏ phân công, mở lại yêu cầu đã đóng | ✅ | ❌ | ❌ |
| `lead.update` | Đánh dấu đã liên hệ, đóng, ghi chú (Support: chỉ yêu cầu của mình) | ✅ | ❌ | ✅ |
| `chat.review` | Xem câu hỏi chatbot chưa trả lời được, tạo FAQ nháp, bỏ qua câu hỏi | ✅ | ✅ | ❌ |
| `chat.usage` | Xem số liệu sử dụng và lỗi của chatbot | ✅ | ❌ | ❌ |
| `staff.manage` | Thêm nhân viên, đổi vai trò, khóa / mở khóa | ✅ | ❌ | ❌ |
| `audit.read` | Xem nhật ký thao tác | ✅ | ❌ | ❌ |
| `lead.anonymize` | Ẩn danh hóa yêu cầu theo đề nghị xóa dữ liệu của khách (API; không khôi phục được) | ✅ | ❌ | ❌ |
| `analytics.read` | Xem số liệu analytics (`GET /api/admin/analytics`; purchase_click không phải doanh thu) | ✅ | ❌ | ❌ |

### Quy tắc bổ sung (kiểm tra ở server)

- **Không tự cấp quyền.**
  - Chỉ Admin quản lý nhân viên.
  - Không ai tự đổi vai trò hay tự khóa tài khoản của mình.
  - Luôn còn ít nhất một Admin đang hoạt động, kể cả khi hai Admin gỡ nhau cùng lúc (khóa dòng trong transaction).
- **Đổi vai trò hoặc khóa** có hiệu lực ngay ở request kế tiếp, không chờ token hết hạn.
- **Phạm vi của Support:**
  - Yêu cầu tư vấn không thuộc mình trả 404, như không tồn tại.
  - Lọc theo người khác hoặc "chưa phân công" trả 403.
  - Không có endpoint xuất toàn bộ dữ liệu. Danh sách luôn phân trang, tối đa 100 mục mỗi trang.
- **Mỗi sản phẩm hoặc mục kiến thức chỉ có tối đa một bản nháp đang mở**, để hai người không soạn chồng lên nhau.
- **Request ghi** phải là JSON cùng nguồn. Form HTML từ site khác bị từ chối với 400; Origin lạ bị từ chối với 403.

## 3. Quy trình

### Sản phẩm

1. **Soạn.** Editor mở sản phẩm, bấm "Tạo bản nháp mới" (sao chép từ bản đang xuất bản) rồi sửa.
   - Mỗi thuộc tính cần link nguồn https; có thể kèm trích dẫn.
   - Khóa thuộc tính phải hợp với loại sản phẩm: Food không nhận thông số chảo.
   - Ảnh chỉ lấy từ `hwingroup.com/wp-content/uploads`.
2. **Xem nguồn.** Trang phiên bản cho biết:
   - snapshot nguồn: URL, thời điểm chụp, HTTP, sha256;
   - nguồn của từng thuộc tính;
   - trường còn thiếu. Trường thiếu không chặn xuất bản; chỉ thêm khi có nguồn.
3. **Cờ dữ liệu.**
   - Cờ được tạo từ ba nguồn:
     - báo cáo kiểm tra tự động (`data/checks.auto.json`);
     - thuộc tính có nhiều giá trị mâu thuẫn mà pipeline nhập đã loại ra;
     - chữ giống chỉ dẫn cho AI.
   - Editor gắn thêm cờ thủ công khi phát hiện vấn đề.
   - **Cờ "Mâu thuẫn", "Cần xác minh", "Chữ đáng ngờ" chặn duyệt và xuất bản.** Chặn ở service và ở trigger database, nên request trực tiếp hay script cũng không vượt qua được.
   - Chỉ Admin đóng cờ, và phải ghi chú quyết định (ít nhất 5 ký tự). Database lưu người đóng (người duyệt) và thời điểm.
   - Cờ đã đóng không sửa được và không mở lại được. Phát hiện lại thì tạo cờ mới. Nhập lại dữ liệu không tạo cờ trùng.
4. **So sánh.** Chọn hai phiên bản; server tính chênh lệch từng trường và từng thuộc tính, kèm nguồn.
5. **Duyệt và xuất bản.** Admin duyệt rồi xuất bản. Phiên bản đang xuất bản trước đó tự chuyển sang "đã thu hồi".
6. **Thu hồi.** Website và chatbot gỡ nội dung ngay. Giá đệm bị xóa, cache CDN bị xóa theo tag. Câu trả lời chat cũ dựa trên nội dung này bị loại ở lượt kế tiếp.

### Danh mục

- Danh mục không có phiên bản. Sửa danh mục **đang hiển thị** làm website đổi ngay, nên chỉ Admin được làm.
- **Thu hồi danh mục** gỡ mọi sản phẩm trong danh mục khỏi website và chatbot.

### Kiến thức (FAQ, chính sách, cách dùng, bảo quản…)

- **Phạm vi** có ba loại:
  - **Một sản phẩm:** chatbot chỉ dùng cho sản phẩm đó.
  - **Một danh mục:** dùng cho mọi sản phẩm trong danh mục. Không gắn vào riêng sản phẩm nào, nên không bị coi là thông tin riêng của sản phẩm.
  - **Chung:** dùng khi câu hỏi không gắn sản phẩm, kèm nhóm chính sách tùy chọn (`shipping`…).
- Mỗi phiên bản có nguồn (bắt buộc), mục trong nguồn, người tạo, người duyệt và người xuất bản.
- Vòng đời giống sản phẩm, kể cả việc cờ chặn và thu hồi:
  - thu hồi gỡ khỏi truy xuất của chatbot ngay, vì retrieval đọc trực tiếp database;
  - xóa cache theo các tag `policies`, `catalog` và trang sản phẩm liên quan.

### Yêu cầu tư vấn

| Trạng thái | Ai đặt | Ghi chú |
|---|---|---|
| Mới | Hệ thống, khi khách gửi form | |
| Đã phân công | Admin phân công | Phân công **không** đặt "đã liên hệ" |
| Đã liên hệ | **Chỉ** nhân viên bấm "Tôi đã liên hệ khách" sau khi đã gọi hoặc nhắn bằng kênh của mình | Lưu người xác nhận và thời điểm. Database chặn "đã liên hệ" khi thiếu người xác nhận. |
| Đã đóng | Nhân viên phụ trách hoặc Admin, kèm lý do | Admin mở lại được |

- **Hệ thống không tự gọi, nhắn tin hay gửi email cho khách.** Số điện thoại hiện dạng link `tel:`; nhân viên tự bấm khi muốn gọi.
- **Ghi chú nội bộ** chỉ nhân viên thấy, chỉ thêm (không sửa, không xóa). Thêm ghi chú không đổi trạng thái.
- **Lịch sử** dựng từ nhật ký thao tác.

### Chatbot

- **Câu hỏi chưa trả lời được** được nhóm theo lý do:
  - **thiếu kiến thức:** trợ lý trả `insufficient_data`;
  - **mơ hồ:** trợ lý hỏi lại (`clarify`);
  - **lỗi công cụ / hệ thống:** lượt lỗi, hoặc công cụ trả lỗi trong lượt.
- **Câu hỏi đã được che thông tin cá nhân** khi lưu. Khi hiển thị, server che lại lần nữa và cắt còn tối đa 500 ký tự. Không hiển thị mã phiên hay các lượt khác của khách.
- **"Tạo FAQ nháp"** tạo một mục FAQ ở trạng thái **nháp**:
  - câu trả lời do nhân viên viết từ nguồn, và link nguồn là bắt buộc;
  - server từ chối nếu câu trả lời trùng nguyên văn câu trả lời của trợ lý AI;
  - FAQ **không bao giờ** tự duyệt hay tự xuất bản; Admin phải duyệt và xuất bản như mọi nội dung khác.
- **"Bỏ qua":** đánh dấu đã xem, có thể ghi lý do.
- **Sử dụng và lỗi** (chỉ Admin) chỉ gồm số liệu và mã lỗi chuẩn hóa, không có nội dung hội thoại:
  - số lượt và số phiên;
  - token vào / ra;
  - độ trễ trung bình và p95;
  - lỗi theo mã;
  - lượt theo loại câu trả lời, model và phiên bản prompt.

## 4. Nhật ký (AuditLog)

**Các thao tác được ghi:**
- tạo, sửa, duyệt, xuất bản, thu hồi phiên bản (sản phẩm, kiến thức);
- tạo mục kiến thức;
- sửa, xuất bản, thu hồi danh mục;
- gắn và đóng cờ;
- phân công, đánh dấu đã liên hệ, đóng, mở lại, ghi chú lead;
- tạo FAQ từ câu hỏi, bỏ qua câu hỏi;
- tạo và sửa nhân viên;
- mỗi lần pipeline nhập ghi dữ liệu.

**Không chép PII đầy đủ:**
- Nhật ký **không** chứa tên, số điện thoại, email hay nội dung yêu cầu của khách.
- Không chứa nội dung ghi chú lead (chỉ mã và độ dài) hay ghi chú đóng cờ (chỉ độ dài).
- Có test kiểm tra điều này.

**Lưu trữ:**
- Nhật ký chỉ thêm, không sửa hay xóa được (trigger và quyền database).
- Mỗi dòng có `requestId` để tra log server.

## 5. Kiểm thử các vai trò

Mọi kiểm tra gọi **route handler trực tiếp bằng request**, không qua giao diện, trên PostgreSQL thật (PGlite, role `hwin_app`). Chỉ bước xác minh chữ ký token Supabase được thay bằng verifier giả.

| File | Nội dung |
|---|---|
| `tests/db/admin.test.ts` (23) | **Sản phẩm:** Editor soạn, sửa nháp, gắn cờ; Editor không duyệt, xuất bản, thu hồi hay đóng cờ; Support không đọc nội dung. **Cờ:** chặn duyệt và xuất bản; đóng cờ cần ghi chú; trigger chặn cả SQL trực tiếp; cờ đã đóng không mở lại được. **So sánh** phiên bản, nguồn, trường thiếu, một nháp mỗi sản phẩm. **Thu hồi** gỡ khỏi API công khai và xóa cache theo tag. **Danh mục:** Editor không sửa danh mục đang hiển thị; thu hồi danh mục gỡ sản phẩm. **Kiến thức:** phạm vi danh mục, sản phẩm, chung; thu hồi gỡ khỏi retrieval. **Lead:** Support chỉ thấy lead của mình (lead khác trả 404); phân công và ghi chú không tự đặt "đã liên hệ"; database chặn "đã liên hệ" thiếu người xác nhận; ghi chú chỉ thêm; phân trang không trùng, không sót; nhật ký không có PII. **Chatbot:** nhóm lý do, che PII, FAQ nháp không xuất bản, không chép câu trả lời AI; usage chỉ cho Admin, không có nội dung hội thoại. **Nhân viên:** Editor không tự cấp quyền; Admin không tự đổi vai trò hay tự khóa; luôn còn một Admin. **Chống CSRF.** **Preview cục bộ** không tồn tại ngoài `next dev`. |
| `tests/db/auth.test.ts` | Chưa đăng nhập trả 401; không có hồ sơ, bị khóa hoặc thiếu quyền trả 403 với cùng thông báo; metadata trong token không cấp quyền |
| `tests/db/ingestion.test.ts` | Pipeline nhập tạo cờ từ báo cáo kiểm tra; nhập lại không trùng; cờ đã đóng giữ nguyên |
| `tests/auth-verify.test.ts` | Ma trận quyền |

**Kiểm tra ngược:**
- Bỏ giới hạn "Support chỉ thấy lead của mình": 3 test báo lỗi.
- Tắt trigger chặn xuất bản: 1 test báo lỗi.
