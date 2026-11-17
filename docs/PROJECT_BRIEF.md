# PROJECT BRIEF — Website giới thiệu sản phẩm & chatbot tư vấn HWIN

> Bộ yêu cầu này thay thế các phương án cũ đang mâu thuẫn với nó.

## MỤC TIÊU

Website tiếng Việt gồm:
- Gia dụng: bắt đầu với chảo CIWETE Royal Knight.
- Food: các sản phẩm thuộc danh mục Food của HWIN.
- Trang chi tiết sản phẩm.
- Chatbot tư vấn có nguồn.
- Form yêu cầu tư vấn.
- Trang quản trị tối thiểu.

Khách mua hàng qua trang HWIN.
MVP chưa tạo checkout, thanh toán hoặc đơn hàng mới.

## CÔNG NGHỆ

- Next.js App Router, TypeScript, Tailwind CSS.
- Next.js Route Handlers chạy Node.js.
- PostgreSQL trên Supabase.
- Prisma cho dữ liệu nghiệp vụ.
- Supabase Auth cho nhân viên quản trị.
- Zod cho validation và contracts.
- OpenAI Responses API phía server.
- Hosting mục tiêu: Vercel.

Chọn phiên bản tương thích, lưu lockfile và ghi rõ phiên bản.
Tra tài liệu chính thức khi API hoặc cấu hình phụ thuộc phiên bản.

## GIAO DIỆN

Tham khảo:
https://motionsites.ai/?prompt=outfit-carousel

Giữ ý tưởng ảnh lớn bên trái, bảng thông tin bên phải.
Dùng carousel ảnh nhẹ.
Không mang thương hiệu Nike, người mẫu, giỏ demo,
size thời trang, giá USD hoặc thuật toán 3D sang dự án.

## NGUYÊN TẮC NGHIỆP VỤ

- Dữ liệu lấy từ HWIN ban đầu là draft.
- Chỉ nội dung published được dùng trên website công khai và chatbot.
- Người có thẩm quyền duyệt nội dung; AI không tự duyệt.
- Mỗi thông tin thực tế cần có nguồn.
- Giá, tồn kho và ưu đãi lấy từ commerce adapter.
- Nếu không có dữ liệu hiện hành, dẫn khách đến HWIN.
- Không tự tạo đánh giá, chứng nhận, doanh số hoặc bảo hành.
- Không suy rộng thông tin giữa các sản phẩm.

## NGUYÊN TẮC CHATBOT

- Có ngữ cảnh theo phiên, không chia sẻ giữa các khách.
- Công cụ AI trong MVP chỉ đọc dữ liệu.
- Lưu yêu cầu tư vấn qua form và API riêng.
- Không báo đã gửi, đã đặt hàng hoặc đã chuyển nhân viên
  nếu backend chưa xác nhận thao tác tương ứng.
- Fine-tuning chưa phải điều kiện để MVP hoạt động.

## CÁCH LÀM VIỆC

Chỉ thực hiện giai đoạn đang được yêu cầu.
Tận dụng mã hiện có, không khởi tạo lại tùy tiện.
Khi thiếu cấu hình, dùng trạng thái unavailable,
ghi rõ phụ thuộc và tiếp tục phần độc lập.

Không đưa secret vào chat, client bundle, repository hoặc log.
Không dùng mock âm thầm trong production.

Sau mỗi giai đoạn, cập nhật:
- docs/PROGRESS.md
- docs/OPEN_ISSUES.md
- Các tài liệu kỹ thuật liên quan.

Báo cáo ngắn:
đã làm gì, kiểm tra nào đã chạy, kết quả,
phụ thuộc còn thiếu và bước tiếp theo.
Không báo đã hoàn thành việc chưa thực hiện được.
