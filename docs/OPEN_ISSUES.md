# OPEN ISSUES

Chi tiết về dữ liệu sản phẩm nằm trong [DATA_ISSUES.md](DATA_ISSUES.md).

## Cần người dùng hoặc HWIN

| # | Vấn đề | Ảnh hưởng | Cần ai |
|---|--------|-----------|--------|
| 2 | Commerce: chưa có khóa WooCommerce REST API của HWIN (chỉ cần quyền Read), và chưa xác nhận HWIN cho phép dùng. Hiện chỉ có giá khảo sát ngày 2026-11-16. | `COMMERCE_MODE=disabled`: offer trả `unavailable`, giao diện dẫn khách sang HWIN. | Người dùng / HWIN |
| 3 | Các mâu thuẫn 🔴 trong DATA_ISSUES (chảo 24/20 cm, giá ứng với quy cách nào, thành phần/dị ứng, bảo hành). | Chưa được publish các sản phẩm liên quan. | HWIN xác nhận |
| 4 | Chưa xác định ai là admin (người duyệt và xuất bản), ai là editor, ai là support. Vai trò và ma trận quyền đã có (DATABASE.md mục 6). | Chặn luồng duyệt draft → published. | Người dùng |
| 5 | Chưa có cấu hình: Supabase project (`DATABASE_URL` với role `hwin_app`, `DIRECT_URL` với role `postgres`, URL và khóa publishable), `VISITOR_TOKEN_PEPPER`, `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL`, Vercel project. Các bước: DATABASE.md mục 7. | Các tính năng tương ứng trả 503. Điền vào `.env.local`, không dán vào chat. | Người dùng |
| 7 | Nơi nhận yêu cầu tư vấn: hiện chỉ lưu database, chưa gửi email hay thông báo cho nhân viên. | Lead có thể không ai xem cho tới khi có trang quản trị. | Người dùng |
| 8 | Quyền sử dụng lại ảnh và nội dung mô tả của HWIN trên website mới. | Chặn publish ảnh và mô tả. | Người dùng / HWIN |
| 9 | Không tìm thấy trang "Chính sách đổi trả và bảo hành" (được nhắc trong chính sách kiểm tra hàng hóa). | Chatbot không trả lời được về thời hạn đổi trả hay bảo hành. | HWIN |
| 10 | Thư mục dự án chưa là git repo. Cần quyết định có commit `data/snapshots/` (~2 MB HTML gốc) hay không. `.gitignore` đã có. | Chưa có lịch sử thay đổi. | Người dùng |
| 11 | Dự án nằm trong thư mục OneDrive: `node_modules` và `.next` (hàng chục nghìn file) sẽ bị đồng bộ, có thể làm chậm máy hoặc gây lỗi khóa file khi build. | Nên chuyển dự án ra ngoài OneDrive hoặc loại hai thư mục này khỏi đồng bộ. | Người dùng |

## Kỹ thuật, xử lý ở giai đoạn sau

| # | Vấn đề | Ảnh hưởng | Giai đoạn |
|---|--------|-----------|-----------|
| 6 | Trang tham khảo motionsites.ai (outfit-carousel) render bằng JavaScript nên công cụ đọc web không lấy được nội dung. Giao diện làm theo mô tả trong yêu cầu: nền ngà, chữ than, nhấn đồng, ảnh lớn trái, panel phải, carousel nhẹ. | Có thể lệch cảm giác so với trang tham khảo. Người dùng cần xem lại giao diện. | Người dùng / UI |
| 12 | Migration và truy vấn đã chạy trên PostgreSQL kiểm thử (PGlite), **chưa chạy trên Supabase thật**. Chưa kiểm tra: Supavisor với role `hwin_app.<project-ref>`, PostgREST thật, schema `auth`, khóa ký JWT thật. | Có thể còn lỗi chỉ lộ ra trên Supabase. | Kết nối database |
| 13 | Adapter WooCommerce chưa gọi API thật. Cần xác nhận với cửa hàng: khóa Read đọc được `/products/{id}` và `/data/currencies/current`; permalink trả về khớp `externalProductUrl`. | Cần kiểm tra trước khi bật `COMMERCE_MODE=woocommerce` ở production. | Commerce |
| 15 | Staging chưa được bảo vệ truy cập trong mã; hiện dựa vào Vercel Deployment Protection (chưa cấu hình). | Staging phải được bảo vệ trước khi dùng. | Triển khai |
| 18 | `npm audit` báo 8 lỗ hổng mức moderate trong thư viện phụ thuộc gián tiếp. Chưa rà từng mục. | Cần rà trước khi phát hành. | Trước khi phát hành |
| 20 | Schema dữ liệu nháp trong `scripts/hwin/validate.mjs` vẫn viết tay, chưa dùng Zod. | Hai nơi định nghĩa cấu trúc dữ liệu nháp khi viết script nhập. | Nhập dữ liệu |
| 21 | TLS tới Supabase: `pg` coi `sslmode=require` như kiểm tra chứng chỉ đầy đủ, có thể cần cấu hình CA của Supabase. Chưa thử. | Ứng dụng có thể không kết nối được, hoặc bị cấu hình tắt kiểm tra chứng chỉ cho nhanh. | Kết nối database |
| 22 | Xóa dữ liệu cá nhân: đã có ẩn danh hóa lead theo `LEAD_RETENTION_DAYS` và theo yêu cầu khách (`POST /api/admin/leads/{id}/anonymize`). Chủ dự án chưa quyết định thời hạn lưu; bản backup cũ vẫn chứa dữ liệu trước khi ẩn danh. | Cần chính sách lưu trữ chính thức trước khi thu thập lead thật. | Người dùng |
| 23 | Duyệt "bốn mắt" (người duyệt khác người viết) chưa bật: admin có thể tự viết rồi tự duyệt. | Tùy quy mô đội. | Người dùng |
| 24 | Che thông tin cá nhân trong chat chỉ nhận diện email, số điện thoại, dãy số dài; không nhận diện họ tên, địa chỉ viết tự do. | Tin nhắn có thể còn tên và địa chỉ. Giao diện chat nên nhắc khách để lại liên hệ qua form. | Chatbot / UI |
| 26 | Chưa có quy trình và giao diện để nhân viên xác minh rồi gán `wooCommerceProductId` cho từng sản phẩm. Chưa gán thì offer trả `not_linked`. | Website không hiện giá cho tới khi gán. | Trang quản trị |
| 27 | Cache CDN và xóa theo tag (`addCacheTag`, `dangerouslyDeleteByTag`) chưa được kiểm tra trên Vercel thật. Danh mục chưa có service đổi trạng thái nên chưa có lệnh xóa cache khi đổi danh mục (hiện phải sửa bằng SQL; cache tự hết hạn sau 60 giây). | Nội dung bị gỡ có thể còn hiện tối đa 60 giây nếu lệnh xóa không chạy. | Triển khai / Trang quản trị |
| 28 | Tìm kiếm dùng `contains` trên `searchText`, chưa có index trigram. Retrieval cho chatbot đọc tối đa 500 dòng mỗi lần tìm và chấm điểm trong bộ nhớ. Đủ cho vài chục đến vài trăm sản phẩm. | Chậm hoặc bỏ sót nếu catalog lớn. | Khi catalog lớn |
| 29 | Từ đồng nghĩa, từ ghép, từ dừng và mẫu nhận diện prompt injection là danh sách thủ công (`src/server/retrieval/text.ts`, `untrusted.ts`). | Câu hỏi dùng cách nói chưa có trong danh sách có thể không tìm thấy. Cần biên tập theo log câu hỏi thật (sau khi có chatbot). | Chatbot |
| 30 | Pipeline nhập chạy bằng CLI và chưa có khóa chống chạy đồng thời. | Hai lần chạy `--apply` cùng lúc có thể cùng tạo phiên bản mới; ràng buộc unique `revisionNumber` sẽ chặn một trong hai, lần đó báo lỗi. Chỉ nên có một người chạy. | Vận hành |
| 31 | Cờ dữ liệu từ pipeline nhập đã hiện trong trang quản trị. Báo cáo chênh lệch của từng lần nhập vẫn chỉ xem qua CLI hoặc `--report`. | Người duyệt phải dùng terminal để xem chênh lệch nhập. | Trang quản trị |
| 32 | **Chưa gọi OpenAI thật.** Cần xác nhận model chọn cho `OPENAI_CHAT_MODEL` hỗ trợ function tools strict cùng `text.format` json_schema strict trong một request, và chạy `npm run evals:live`. | Có thể phải chỉnh schema hoặc chỉ dẫn khi chạy thật. | Người dùng (cấp khóa) / Chatbot |
| 33 | Với model reasoning và `store: false`, adapter bỏ mục reasoning khi nối các vòng công cụ (không dùng `reasoning.encrypted_content`). | Model mất phần suy luận giữa các vòng công cụ; câu trả lời có thể kém hơn. | Chatbot |
| 34 | Đối chiếu giá trong văn bản dựa trên nhận diện số tiền (639.000đ, 48k, 1,5 triệu, "giá 48000"). Cách viết lạ (ví dụ "bốn mươi tám nghìn" bằng chữ) không bị bắt. | Giá viết bằng chữ có thể lọt qua. Thẻ giá luôn đúng vì do server dựng. | Chatbot |
| 35 | Mỗi trình duyệt giữ một cookie phiên; tạo phiên mới thì ghi đè cookie cũ (phiên cũ không mở lại được). | Có chủ ý: hội thoại cũ không khôi phục được sau khi tạo phiên mới. | UI |
| 37 | Quy tắc giọng điệu (ngắn gọn, một câu hỏi mỗi lượt, không lặp mô tả, xưng hô theo khách) chỉ nằm trong prompt, backend không kiểm tra được. | Có thể lệch khi đổi model. Cần đọc lại `evals:live` mỗi khi đổi prompt hoặc model. | Chatbot |
| 39 | Hội thoại mẫu làm system prompt dài thêm 5441 ký tự (toàn bộ prompt khoảng 9.000 ký tự) ở mỗi lần gọi model. | Tăng token đầu vào. Cân nhắc rút gọn hoặc dùng prompt caching khi có số liệu thật. | Chatbot |
| 40 | Một số ảnh sản phẩm của HWIN có sẵn chữ khuyến mãi (ví dụ "SALE 11.11" trên ảnh chảo). Website dùng nguyên ảnh nguồn. | Khách có thể hiểu là đang giảm giá dù offer không xác nhận. Nên chọn ảnh không có chữ khuyến mãi khi duyệt ảnh. | Duyệt nội dung |
| 41 | `shortDescription` của một số sản phẩm là chuỗi thông số dài, lặp lại bảng thuộc tính. Nhãn nguồn có lỗi chính tả ("THÀNH PHÂN"). Trang chi tiết đang cắt mô tả ngắn còn 4 dòng. | Trình bày chưa gọn. Cần biên tập khi duyệt nội dung. | Duyệt nội dung |
| 42 | Mỗi sản phẩm hiện chỉ có 1 ảnh đã duyệt, nên carousel nhiều ảnh chưa được kiểm tra trên trình duyệt thật. Đã có mã và đã kiểm tra lightbox. | Cần kiểm tra lại khi có thêm ảnh. | UI |
| 43 | Thiếu `APP_URL` thì canonical và OG dùng URL mặc định của Next, và JSON-LD bị bỏ. | Phải đặt `APP_URL` đúng domain trên production. | Triển khai |
| 44 | Đăng nhập trang quản trị bằng Supabase Auth chưa chạy với project thật. Chưa có quên mật khẩu, MFA hay giới hạn số lần đăng nhập sai ngoài mặc định của Supabase. | Cần thử trước khi dùng thật. Nên bật MFA cho Admin trong Supabase. | Người dùng / Triển khai |
| 45 | Preview cục bộ (`ADMIN_LOCAL_PREVIEW=1`) cho đăng nhập bằng email không cần mật khẩu. Chỉ bật trong `next dev`, `APP_ENV=local` và khi chưa cấu hình Supabase; bản build production không bật được. | Không đặt biến này ở staging hay production. Đã ghi trong ADMIN.md. | Vận hành |
| 46 | Lead của nhân viên bị khóa vẫn gắn với họ cho tới khi Admin phân công lại; chưa có cảnh báo. | Yêu cầu có thể bị bỏ sót. | Trang quản trị |
| 47 | Chưa có xuất dữ liệu (CSV) cho Admin: cố ý chưa làm để tránh lộ PII. | Nếu cần, phải thiết kế riêng: ghi nhật ký, giới hạn trường, chỉ Admin. | Người dùng |
| 48 | Chưa có giao diện tạo sản phẩm hoặc danh mục mới, sửa `externalProductUrl` hay gán `wooCommerceProductId`. Sản phẩm mới vẫn vào qua pipeline nhập. | Thêm sản phẩm ngoài nguồn HWIN vẫn phải làm thủ công. | Trang quản trị |
| 49 | Câu hỏi chatbot chưa trả lời được chỉ dựa trên `kind` của câu trả lời và lỗi. Câu trả lời sai mà vẫn trả `answer` không xuất hiện ở đây. | Cần đánh giá chất lượng riêng (evals, phản hồi của khách). | Chatbot |
| 50 | Danh sách sản phẩm và kiến thức trong trang quản trị chưa phân trang (tối đa 500 / 1000 mục). | Đủ cho catalog hiện tại. | Khi catalog lớn |
| 51 | Grounding chỉ chặn phát biểu theo nhóm (giá, tồn kho, ưu đãi, bảo hành, dị ứng, hạn sử dụng, chứng nhận, URL, thao tác, OTP, trải nghiệm). Phát biểu sai khác (ví dụ "rửa được bằng máy rửa bát", tỷ lệ thịt) và nội dung thực tế kèm `kind` khác `answer` phụ thuộc vào model. | Chỉ đo được bằng live evaluation; bộ tình huống đã có mẫu cấm cho các trường hợp này. | Chatbot |
| 52 | Form mở từ hành động gợi ý của chat không hiện tên sản phẩm khi phản hồi không kèm thẻ sản phẩm (productKey vẫn được gửi). | Trải nghiệm nhỏ. | UI |
| 53 | Chống đếm trùng `product_view` theo thời gian (2 giây): hai lượt xem thật liên tiếp cùng sản phẩm trong 2 giây chỉ tính 1. Analytics không có định danh người dùng nên không đếm được người dùng duy nhất. | Sai số nhỏ; có chủ ý vì quyền riêng tư. | Analytics |
| 54 | Lead gửi trước khi có `clientRequestId` (client cũ) vẫn có thể bị trùng khi gửi lại. `clientRequestId` không bắt buộc để tương thích. | Chỉ ảnh hưởng client cũ. | Leads |
| 55 | "miễn phí vận chuyển" bị coi là ưu đãi chưa xác nhận và bị bỏ khỏi câu trả lời, kể cả khi sau này chính sách giao hàng thật có miễn phí. | Cần nới quy tắc nếu HWIN công bố chính sách miễn phí vận chuyển. | Chatbot |
| 56 | Trang quản trị chưa có màn hình nhận lời mời / đặt lại mật khẩu của Supabase Auth. Tạo nhân viên bằng "Create new user" kèm mật khẩu tạm; đổi mật khẩu trong dashboard Supabase. Chưa bắt buộc MFA. | Vận hành tài khoản thủ công. | Trang quản trị |
| 57 | Ẩn danh hóa lead theo yêu cầu khách mới có API, chưa có nút trên giao diện. | Admin phải gọi API. | Trang quản trị |
| 58 | Backup / restore chưa chạy thật (máy chưa có `pg_dump`, chưa có database Supabase). Chưa xác nhận gói Supabase có backup / PITR. | Phải diễn tập trước khi phát hành production. | Người dùng / Vận hành |
| 59 | Chưa triển khai staging: chưa có tài khoản Vercel / Supabase. Chưa kiểm được Supavisor, Auth thật, CDN purge, Cron của Vercel, Deployment Protection, nhiều instance thật. | Chặn phát hành production. | Người dùng |
| 60 | Bộ đếm ngân sách AI toàn hệ thống reset theo ngày UTC (07:00 giờ Việt Nam), không theo ngày Việt Nam. | Chỉ ảnh hưởng thời điểm reset. | Chatbot |
| 61 | Cảnh báo vận hành chỉ là log JSON (`ops.alert`); chưa nối kênh thông báo (email, chat). | Cần Log Drain / uptime monitor của chủ dự án. | Vận hành |
| 62 | Fine-tuning không khả dụng / không nên dùng (nền tảng OpenAI đang ngừng, không mở cho người dùng mới; model fine-tune được ngừng 2027-01-14). Công cụ dataset đã sẵn sàng nhưng chưa có hội thoại đã duyệt. | Tối ưu bằng dữ liệu, prompt, retrieval và chọn model qua cấu hình (FINE_TUNING_ASSESSMENT mục 4). | Chatbot |
| 63 | Chưa xác nhận model sẽ dùng hỗ trợ đồng thời công cụ strict và `text.format` json_schema strict (đặc biệt nếu là model fine-tuned). | Phải thử bằng live evaluation trước khi chọn. | Chatbot |
| 64 | Bộ tối ưu ảnh Next đôi khi timeout khi tải nhiều ảnh hwingroup.com cùng lúc (máy chủ nguồn chậm). Đã có trạng thái thay thế, chưa có cache ảnh riêng. | Theo dõi trên staging; cân nhắc tự lưu ảnh đã duyệt. | Website |
| 65 | Tìm kiếm: gõ CÓ dấu đã phân biệt "nồi"/"Nội" (2026-11-18, `accentConsistent`); gõ KHÔNG dấu ("noi") vẫn ra cả hai và bot hỏi lại. | Chấp nhận; cần từ điển nếu muốn phân biệt khi không dấu. | Chatbot |
| 66 | Ảnh sản phẩm HWIN là ảnh quảng cáo vuông (có chữ "SALE 11.11"), không phải ảnh tách nền; chương trình khuyến mãi trên ảnh có thể hết hạn. | HWIN cung cấp ảnh sản phẩm sạch cho trang demo. | Cần HWIN |
| 70 | Gemini (2026-11-17): gemini-3.8/3.5-flash liên tục 503 quá tải, chỉ `gemini-3.1-flash-lite` dùng được; model này hiểu sai "món này" (trả lời theo sản phẩm của lượt trước thay vì PAGE_PRODUCT), nêu danh mục không có ("chăm sóc cá nhân"), một lượt quá 55 giây. Gói miễn phí của Google có thể dùng nội dung để cải thiện dịch vụ. | Dùng Groq gpt-oss-120b cho demo; thử lại gemini-3.8-flash khi hết quá tải; dùng gói trả phí cho khách thật. | Chatbot |
| 71 | Nhập lại dữ liệu nguồn tạo bản nháp sản phẩm mang tên VIẾT HOA (nguồn chưa đổi) khác tên đã chuẩn hóa trên web. | Không xuất bản các bản nháp đó; lâu dài: bộ nhập bỏ qua khác biệt chỉ về chữ hoa/thường. | Dữ liệu |
| 72 | Chatbot gói miễn phí Groq: mỗi lượt 6.500–7.700 token, hạn mức 8.000 token/phút → chỉ ~1 câu/phút; câu thứ 2–3 liên tiếp báo "tạm thời không phản hồi" / "phản hồi quá lâu". | Nâng Groq Dev Tier (trả theo mức dùng) hoặc AI_PROVIDER=openai. | Chatbot |
| 67 | Groq gói miễn phí (8.000 token/phút) chỉ đủ cho demo một người, hỏi thưa: 13–22 giây/lượt; hỏi dồn dập sẽ gặp "tạm thời không phản hồi". gpt-oss đôi khi sai dấu tên riêng ("Nội Ổi"). Chưa chạy bộ eval live đầy đủ (110 ca sẽ vượt hạn mức). | Nâng Dev Tier hoặc OpenAI cho chạy thật; chạy `npm run evals:live` khi có hạn mức. | Chatbot |
| 68 | Trang HWIN không thống nhất: nút "Gọi miễn phí 0968.689.785" lại quay 0977.383.567; email trang Hỗ trợ là CeoHwinGroup@gmail.com, các trang chính sách ghi hwingroup.hn@gmail.com. Website demo dùng 0968.689.785 và email trang Hỗ trợ. | HWIN xác nhận số / email chính thức. | Cần HWIN |
| 69 | Trên điện thoại, cụm nút liên hệ nổi ẩn khi bảng sản phẩm hoặc footer hiển thị (để không che CTA), nên ít khi thấy ở trang chủ. (Desktop: nút gọi đã thu gọn thành nút tròn, rê chuột mới hiện số — 2026-11-18.) | Xem lại khi có nội dung chính thức. | Website |

## Đã đóng

| # | Vấn đề | Kết quả |
|---|--------|---------|
| 1 | `docs/API_CONTRACT.md` chưa tồn tại. | Đã viết ở giai đoạn 2. |
| 25 | Chưa có route và giao diện soạn nháp, quản lý nhân viên. | Đã làm ở giai đoạn 9 (trang quản trị). |
| 14 | Đã có hạn mức cho leads, phiên chat và tin nhắn chat (phiên, IP, token/ngày). Chưa có trần chi phí toàn hệ thống (mọi phiên cộng lại) theo ngày. | Giai đoạn 11: `CHAT_GLOBAL_DAILY_TOKENS`. |
| 16 | Chưa có tác vụ định kỳ (bảo vệ bằng `CRON_SECRET`) dọn ChatSession, UsageBucket, OfferCache hết hạn. `hwin_app` đã có quyền DELETE trên ba bảng này. | Giai đoạn 11: `/api/cron/cleanup` + `CRON_SECRET`. |
| 19 | Lỗi kết nối database lúc chạy hiện trả 500 `INTERNAL_ERROR`, chưa phân biệt với lỗi lập trình. | Giai đoạn 11: 503 `feature: database` + `ops.alert`. |
| 36 | Chưa có tác vụ dọn ChatSession/ChatTurn/ChatMessage hết hạn (đã ghi ở #16); bảng chat giờ lưu thêm response và memory. | Giai đoạn 11: retention phiên chat. |
| 38 | Bộ đánh giá chỉ có 7 câu. | Giai đoạn 10: 110 tình huống, chế độ deterministic và live (CHATBOT_EVAL_REPORT.md). |
| 17 | Giá chưa được lưu đệm. | Đã có OfferCache ở giai đoạn 3. |
