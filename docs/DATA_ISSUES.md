# DATA ISSUES — Mâu thuẫn và dữ liệu còn thiếu

> Khảo sát ngày 2026-11-16 (UTC), nguồn và hash xem [SOURCE_REGISTER.md](SOURCE_REGISTER.md).
> Phần phát hiện tự động nằm ở `data/checks.auto.json` (sinh lại mỗi lần chạy script).
> File này là phân tích của người/BA dựa trên snapshot; **khi chạy lại script và hash nguồn đổi, phải rà lại file này.**
> Mọi dữ liệu đang ở trạng thái **draft**. Giá/tồn kho dưới đây là **giá khảo sát**, không phải giá hiện hành.

Mức độ: 🔴 chặn publish · 🟠 cần xác nhận trước khi chatbot dùng · 🟡 chất lượng nội dung

---

## 1. Chảo CIWETE Royal Knight: 24 cm hay 20 cm 🔴

| Vị trí trên trang | Nội dung |
|---|---|
| Tiêu đề H1, JSON-LD, URL | "CHẢO INOX CIWETE ROYAL KNIGHT **24CM**" |
| Ảnh duy nhất (alt, tên file) | "CHAO inox 24cm" / `CHAO-inox-24cm.jpg` |
| Đoạn mở đầu phần Mô tả | "Chảo Inox Ciwete Royal Knight **20cm** màu vàng đồng là sản phẩm gia dụng cao cấp…" |
| Thông số (mô tả ngắn + Mô tả) | "Kích thước: 20cm, 24cm, 28cm", tức kích thước của **cả dòng sản phẩm** |
| Giá | Chỉ có 1 mức 639.000 ₫, **không có biến thể** chọn size |

**Kết luận nháp:** tiêu đề, URL và ảnh cùng chỉ 24 cm. Câu "20cm" nhiều khả năng là nội dung chép từ trang 20 cm, nhưng **chưa được xác nhận**. Giá 639.000 ₫ chưa được xác nhận là giá của size 24 cm.
**Cần HWIN xác nhận:** size thực của SKU này, giá đó áp dụng cho size nào, và trang có bán size 20/28 cm hay không.
**Tạm thời:** chỉ hiển thị "24 cm" và không dùng câu mô tả có "20cm". Thông số "20cm, 24cm, 28cm" ghi là "các kích thước của dòng sản phẩm", không ghi là của sản phẩm này.

## 2. Giá ứng với quy cách nào (Food) 🔴

Không trang Food nào có biến thể (WooCommerce simple product). Giá trên trang và giá trên danh mục khớp nhau, nhưng **không trang nào ghi rõ giá áp dụng cho bao nhiêu gói/lọ**.

| Sản phẩm | Giá khảo sát | Tồn kho (JSON-LD) | Quy cách nguồn nêu | Vấn đề |
|---|---|---|---|---|
| Bò Xuyên Tiêu | 339.000 ₫ | InStock | Bảng thuộc tính: "Trọng lượng: 200g" | Không có quy cách đóng gói, không rõ 1 gói hay nhiều gói |
| Cơm nướng cháy cạnh vị phomai | 115.000 ₫ | InStock | "Trọng lượng thực: 200g", "Túi zip" | Không ghi số túi |
| Cơm Vàng Nội Ơi 300gr | 445.000 ₫ | InStock | "Khối lượng tịnh: 300gr", "Quy cách đóng gói: Túi 300gr" | Cần xác nhận 445.000 ₫ là giá 1 túi 300gr hay combo |
| Lợn Đen Khói Mơ | 265.000 ₫ | **OutOfStock** | "Trọng lượng: Loại 200g hoặc 500g" | **Hai quy cách, một giá**, không biết giá của loại nào |
| Muối Xuyên Tiêu | 48.000 ₫ | InStock | "trọng lượng phổ biến là lọ 100gr" | "Phổ biến" không phải xác nhận khối lượng của SKU này |

JSON-LD có `priceValidUntil: 2027-12-31` ở mọi sản phẩm. Đây là giá trị cấu hình chung của web, **không chứng minh giá còn hiệu lực**.
**Tạm thời:** website và chatbot không nêu giá như giá hiện hành. Theo PROJECT_BRIEF, giá lấy từ commerce adapter; nếu không có dữ liệu thì dẫn khách sang trang HWIN.

## 3. Khối lượng: đã xác nhận và chỉ mô tả chung 🟠

| Sản phẩm | Giá trị | Mức độ tin cậy | Nguồn |
|---|---|---|---|
| Cơm Vàng Nội Ơi | 300gr | **Có nhãn rõ**: "Khối lượng tịnh", khớp tiêu đề và quy cách | mô tả ngắn + Mô tả |
| Cơm nướng cháy cạnh phomai | 200g | **Có nhãn rõ**: "Trọng lượng thực" | mô tả ngắn + Mô tả |
| Bò Xuyên Tiêu | 200g | Có nhãn "Trọng lượng" trong bảng thuộc tính, **không ghi là khối lượng tịnh** | tab Thông tin bổ sung |
| Lợn Đen Khói Mơ | 200g hoặc 500g | **Mô tả chung**, không xác định được SKU | Mô tả, mục THÀNH PHẦN |
| Muối Xuyên Tiêu | ~100gr | **Mô tả chung** ("phổ biến là") | mô tả ngắn + Mô tả |

## 4. Bảo hành 🔴 (chảo) / 🟠 (chung)

- Trang chảo **không có thông tin bảo hành**. Không được tự tạo nội dung bảo hành.
- `chinh-sach-kiem-tra-hang-hoa` viết "xử lý theo **Chính sách đổi trả và bảo hành hiện hành**". Tuy nhiên trang Hỗ trợ và 4 trang chính sách đã cho **không liên kết tới trang nào như vậy**. Script không tự tạo URL cho trang này.
- `chinh-sach-giao-hang` có câu "Hỗ trợ đổi trả hoặc bồi thường theo quy định", không nêu cụ thể.
- **Tạm thời:** chatbot trả lời "chưa có thông tin bảo hành, vui lòng liên hệ HWIN".

## 5. Giao hàng, đổi trả, bảo quản 🟠

**Giao hàng** (`chinh-sach-giao-hang`, `ho-tro`):
- Giao toàn quốc qua GHTK, J&T Express, Vietnam Post.
- Nội thành Hà Nội 1–2 ngày, ngoại thành 2–3 ngày, tỉnh khác 3–7 ngày **làm việc**, tính từ khi đơn được xác nhận. Thời gian có thể thay đổi.
- Phí ship "thông báo cụ thể khi đặt hàng". **Không có biểu phí, không có điều kiện miễn phí ship.**
- Khi lỗi do khách, khách có thể phải chịu phí vận chuyển lại.

**Đổi trả / hoàn tiền:** **không tìm thấy trang chính sách đổi trả riêng.** Thông tin chỉ có ở 3 nơi: tóm tắt `ho-tro#doi-tra`, mục 4 `chinh-sach-thanh-toan` và mục 6 `chinh-sach-kiem-tra-hang-hoa`.
- Được áp dụng khi: lỗi nhà sản xuất, giao sai sản phẩm hoặc số lượng, hư hỏng khi vận chuyển.
- Cần video/ảnh lúc mở kiện và thông tin đơn hàng. Hoàn tiền 1–3 ngày làm việc sau khi xác nhận đủ điều kiện.
- **Thiếu:** thời hạn yêu cầu đổi trả (số ngày), quy định riêng cho thực phẩm (đã mở bao bì, hàng cần bảo quản lạnh), ai chịu phí gửi trả.
- Kiểm hàng khi nhận: chỉ kiểm tra bên ngoài, **không mở niêm phong, không dùng thử**.

**Bảo quản (theo từng sản phẩm, không suy rộng sang sản phẩm khác):**

| Sản phẩm | Nguồn có nêu |
|---|---|
| Bò Xuyên Tiêu | **Không có** hướng dẫn bảo quản, cách dùng chỉ ghi "hâm nóng trong vài phút" trong đoạn văn |
| Cơm nướng cháy cạnh | **Không có** hướng dẫn bảo quản; "sử dụng ngay sau khi mở túi" |
| Cơm Vàng Nội Ơi | Nơi khô ráo, thoáng mát; đóng kín sau khi mở |
| Lợn Đen Khói Mơ | Chưa mở: nhiệt độ thường 5–7 ngày, ngăn mát tối đa 2 tháng. Sau khi mở: bọc kín, để ngăn đông. "Lên tới 06 tháng trong ngăn đông" |
| Muối Xuyên Tiêu | "Để ở nơi thoáng mát" |

**Hạn sử dụng:** **không sản phẩm nào ghi HSD cụ thể.** Cơm Vàng ghi "xem trên bao bì", Muối ghi "không sử dụng khi hết hạn trên bao bì". Với Lợn Đen, "Thời hạn bảo quản 06 tháng ngăn đông" là **thời gian bảo quản, không phải HSD**, và không được hiển thị như HSD.

## 6. Quốc gia thương hiệu khác nơi sản xuất 🟠

- **Chảo:** "Thương hiệu: Ciwete – Mỹ" là quốc gia của **thương hiệu**. Trang **không nêu nơi sản xuất/xuất xứ hàng hóa**. Ô meta "Thương hiệu: Mỹ" là taxonomy của WooCommerce, dùng tên quốc gia làm thuật ngữ. Không được hiển thị "Xuất xứ: Mỹ" hay "Sản xuất tại Mỹ". (Thẻ sản phẩm tương tự trên cùng trang có trường "Xuất xứ", nhưng đó là sản phẩm khác, không được suy rộng.)
- **Food:** cả 5 sản phẩm có meta "Thương hiệu: Việt Nam", cũng là taxonomy quốc gia, **không phải tên thương hiệu và không phải nơi sản xuất**. Thương hiệu thực tế theo nội dung:
  - Vua Đỉnh Vị: có nhãn rõ ở Cơm nướng, Cơm Vàng, Lợn Đen.
  - Bò Xuyên Tiêu: chỉ có trong câu văn ("thương hiệu Masterchef", "công thức của MasterChef Phạm Tuấn Hải"), **không có nhãn Thương hiệu**.
  - Muối Xuyên Tiêu: chỉ có tên gọi "Muối Xuyên Tiêu Chef Hải", **không có nhãn Thương hiệu**.
- Không sản phẩm nào nêu **nhà sản xuất / nơi sản xuất**. Chỉ Cơm nướng ghi "Đơn vị phân phối: Hwin".

## 7. Thành phần và chất gây dị ứng 🔴

- **Không coi danh sách nào là đầy đủ.** Cơm Vàng ghi rõ "các thành phần **chính**". Các sản phẩm khác không xác nhận đó là danh sách đầy đủ.
- **Bò Xuyên Tiêu: không có danh sách thành phần**, chỉ có câu "Nguyễn liệu từ thịt bò mông tươi" (lỗi chính tả trong nguồn).
- **Không nguồn nào nhắc đến chất gây dị ứng.** Không được suy ra là "không chứa chất gây dị ứng". Chatbot phải trả lời "nguồn chưa có thông tin, vui lòng xem bao bì hoặc liên hệ HWIN".

## 8. Tuyên bố cần bằng chứng trước khi publish 🟠

Các câu dưới đây có trong nguồn nhưng là tuyên bố về chứng nhận, sức khỏe hoặc độc quyền. Theo brief, không được tự tạo chứng nhận. Các câu này cũng **không được publish** khi chưa có bằng chứng và chưa được người có thẩm quyền duyệt:

| Sản phẩm | Câu trong nguồn |
|---|---|
| Bò Xuyên Tiêu | "Đạt tiêu chuẩn ISO 22000 vệ sinh an toàn thực phẩm" (chưa có chứng chỉ) |
| Lợn Đen Khói Mơ | "Không sử dụng chất bảo quản"; "Thành phần thịt lợn: 99%" |
| Cơm nướng cháy cạnh | "không hề ngấy dầu, bảo vệ sức khỏe người tiêu dùng"; "quà ăn vặt an toàn cho bé"; "đạt chuẩn vệ sinh an toàn thực phẩm"; "chính hãng 100%… mức giá tốt nhất"; "ưu đãi độc quyền" |
| Muối Xuyên Tiêu | "gia vị chấm và rắc độc quyền" |
| Chảo | "Tay cầm… cách nhiệt tốt", nhưng chính trang này cũng khuyên "nên sử dụng dụng cụ bảo vệ tay khi chảo nóng" |

## 9. Ảnh 🟠

14 ảnh, đều lấy từ gallery của **chính trang sản phẩm đó**, trạng thái `pending_review`, `contentVerified: false`. Kích thước đọc từ thuộc tính HTML, chưa tải ảnh về để đo.

| Sản phẩm | Số ảnh | Ghi chú |
|---|---|---|
| Chảo | 1 (1200×1200) | Chỉ có 1 ảnh, **không có** ảnh cấu tạo đáy, size khác hay bao bì. Không tạo thêm. |
| Bò Xuyên Tiêu | 4 | Ảnh 2–3 là webp tên file dạng mã hash, alt chung chung ("Ảnh 2/3"), **cần người xem nội dung** |
| Cơm nướng cháy cạnh | 4 | |
| Cơm Vàng Nội Ơi | 3 | Alt ảnh 1 bị gõ sai ("VUAQ"); ảnh 3 tên file `com-chay-thu-cong` có thể là ảnh minh họa chung, cần xác nhận |
| Lợn Đen Khói Mơ | 1 | |
| Muối Xuyên Tiêu | 1 | |

**Cần xác nhận quyền sử dụng lại ảnh của HWIN trên website mới.**

## 10. Chất lượng nội dung 🟡

- Lỗi chính tả trong nguồn: "Nguyễn liệu" (Bò), "TẠO SAO" (Cơm nướng), "THÀNH PHÂN" (Muối), alt "VUAQ" (Cơm Vàng).
- Tên không thống nhất: "LỢN ĐEN KHÓI MƠ" (tiêu đề) và "Lợn Đen Khói Mơ Tây Bắc" (nhãn Tên sản phẩm).
- Tên công ty: "CÔNG TY CỔ PHẦN TẬP ĐOÀN HWIN" (giao hàng) và "… TẬP ĐOÀN HWIN GROUP" (kiểm tra hàng hóa); địa chỉ viết theo hai cách khác nhau.
- Trang thanh toán có **số tài khoản ngân hàng**. Khuyến nghị: chatbot không đọc lại số tài khoản, mà dẫn khách sang trang chính thức của HWIN, để tránh rủi ro thông tin cũ hoặc bị giả mạo.

## 11. Phạm vi và giới hạn của lần thu thập

- Danh mục Food: 5 sản phẩm ở trang 1, **không phát hiện phân trang**.
- Gia dụng: chỉ thu chảo CIWETE Royal Knight 24cm theo yêu cầu, không quét danh mục Gia dụng.
- Đã đọc cả 4 trang chính sách được chỉ định, cộng thêm `chinh-sach-kiem-tra-hang-hoa` được **tìm thấy qua liên kết trong trang Hỗ trợ**.
- Tổng 13 request, đều HTTP 200, không có nguồn nào không đọc được, không có lỗi mã hóa ký tự.

## Bảng dữ liệu còn thiếu theo sản phẩm

✅ có nhãn rõ · ⚠️ có nhưng mơ hồ / chỉ trong văn bản · ❌ không có

| Thuộc tính | Chảo | Bò | Cơm nướng | Cơm Vàng | Lợn Đen | Muối |
|---|---|---|---|---|---|---|
| Thương hiệu | ✅ Ciwete | ⚠️ văn bản | ✅ | ✅ | ✅ | ⚠️ văn bản |
| Nơi sản xuất | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Chất liệu / Thành phần | ✅ | ❌ | ⚠️ chưa rõ đủ | ⚠️ "chính" | ⚠️ | ⚠️ |
| Kích thước / Khối lượng | 🔴 xung đột | ⚠️ | ✅ | ✅ | ⚠️ 2 loại | ⚠️ "phổ biến" |
| Quy cách | — | ❌ | ⚠️ | ✅ | ❌ | ⚠️ |
| Hương vị | — | ❌ | ⚠️ văn bản | ⚠️ văn bản | ⚠️ "Đặc trưng: Tẩm ướp gia vị Tây Bắc" | ✅ |
| Loại bếp | ✅ | — | — | — | — | — |
| Cách dùng | ⚠️ chỉ gợi ý món | ⚠️ văn bản | ✅ | ✅ | ✅ | ✅ |
| Bảo quản | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ |
| Hạn sử dụng | — | ❌ | ❌ | ⚠️ "xem bao bì" | ❌ | ❌ |
| Bảo hành | ❌ | — | — | — | — | — |
| Dị ứng | — | ❌ | ❌ | ❌ | ❌ | ❌ |
