# SOURCE REGISTER

> File này được sinh tự động bởi `scripts/hwin/collect.mjs` lúc 2026-11-16T13:33:06.135Z. Không sửa tay; chạy lại script để cập nhật.
> Bản đầy đủ (kèm `rawSha256`, log truy cập) nằm ở `data/sources.json`.

- Phạm vi: chỉ host `hwingroup.com`, tuân thủ robots.txt, tối đa 20 trang/lần chạy, timeout 20s, thử lại 2 lần, nghỉ 1200ms giữa các request.
- Số trang đã tải lần này: 13.
- `contentSha256`: SHA-256 của nội dung chính đã trích (file `.main.txt`), dùng để phát hiện nguồn thay đổi. `rawSha256` (HTML gốc) thay đổi theo mỗi lần tải do nonce/cache nên không dùng để so sánh.
- Toàn bộ dữ liệu trích từ các nguồn dưới đây có trạng thái **draft**. Giá/tồn kho là **giá khảo sát tại thời điểm tải**, không phải giá hiện hành.
- Liên kết chính sách được phát hiện trong trang Hỗ trợ (không tự tạo URL): https://hwingroup.com/chinh-sach-kiem-tra-hang-hoa/.

| ID nguồn | Loại | URL | HTTP | Đọc được | Thời điểm lấy (UTC) | contentSha256 (16 ký tự đầu) | Snapshot | So với lần trước |
|---|---|---|---|---|---|---|---|---|
| `robots:robots.txt` | robots | https://hwingroup.com/robots.txt | 200 | có | 2026-11-16T13:32:38.146Z | `913cdea97f1559ad` | data/snapshots/robots__robots.txt.main.txt | không đổi |
| `category:food` | category | https://hwingroup.com/danh-muc-san-pham/food/ | 200 | có | 2026-11-16T13:32:39.778Z | `19b5978ae31dbf96` | data/snapshots/category__food.main.txt | không đổi |
| `product:chao-inox-ciwete-royal-knight-24cm` | product | https://hwingroup.com/san-pham/chao-inox-ciwete-royal-knight-24cm/ | 200 | có | 2026-11-16T13:32:41.432Z | `3b62d557dd980dd0` | data/snapshots/product__chao-inox-ciwete-royal-knight-24cm.main.txt | không đổi |
| `product:bo-xuyen-tieu` | product | https://hwingroup.com/san-pham/bo-xuyen-tieu/ | 200 | có | 2026-11-16T13:32:43.353Z | `665797abeb90290c` | data/snapshots/product__bo-xuyen-tieu.main.txt | không đổi |
| `product:com-nuong-chay-canh-vi-phomai-vua-dinh-vi` | product | https://hwingroup.com/san-pham/com-nuong-chay-canh-vi-phomai-vua-dinh-vi/ | 200 | có | 2026-11-16T13:32:46.511Z | `be5f6f3c2890a4f8` | data/snapshots/product__com-nuong-chay-canh-vi-phomai-vua-dinh-vi.main.txt | không đổi |
| `product:com-vang-noi-oi-300gr-vua-dinh-vi` | product | https://hwingroup.com/san-pham/com-vang-noi-oi-300gr-vua-dinh-vi/ | 200 | có | 2026-11-16T13:32:48.215Z | `a9717f9614d95032` | data/snapshots/product__com-vang-noi-oi-300gr-vua-dinh-vi.main.txt | không đổi |
| `product:lon-den-khoi-mo-vua-dinh-vi` | product | https://hwingroup.com/san-pham/lon-den-khoi-mo-vua-dinh-vi/ | 200 | có | 2026-11-16T13:32:50.330Z | `c2fe62da2cdff3e0` | data/snapshots/product__lon-den-khoi-mo-vua-dinh-vi.main.txt | không đổi |
| `product:muoi-xuyen-tieu` | product | https://hwingroup.com/san-pham/muoi-xuyen-tieu/ | 200 | có | 2026-11-16T13:32:52.296Z | `3dbd04478923065e` | data/snapshots/product__muoi-xuyen-tieu.main.txt | không đổi |
| `policy:ho-tro` | policy (support) | https://hwingroup.com/ho-tro/ | 200 | có | 2026-11-16T13:32:54.069Z | `149b6e003cc56927` | data/snapshots/policy__ho-tro.main.txt | không đổi |
| `policy:chinh-sach-giao-hang` | policy (shipping) | https://hwingroup.com/chinh-sach-giao-hang/ | 200 | có | 2026-11-16T13:32:55.802Z | `9f9b9642fe870d41` | data/snapshots/policy__chinh-sach-giao-hang.main.txt | không đổi |
| `policy:chinh-sach-thanh-toan` | policy (payment) | https://hwingroup.com/chinh-sach-thanh-toan/ | 200 | có | 2026-11-16T13:33:00.462Z | `d7fff3e1d627824f` | data/snapshots/policy__chinh-sach-thanh-toan.main.txt | không đổi |
| `policy:chinh-sach-bao-mat-thong-tin` | policy (privacy) | https://hwingroup.com/chinh-sach-bao-mat-thong-tin/ | 200 | có | 2026-11-16T13:33:02.120Z | `df6c47852c1f26b1` | data/snapshots/policy__chinh-sach-bao-mat-thong-tin.main.txt | không đổi |
| `policy:chinh-sach-kiem-tra-hang-hoa` | policy (discovered:chinh-sach-kiem-tra-hang-hoa) | https://hwingroup.com/chinh-sach-kiem-tra-hang-hoa/ | 200 | có | 2026-11-16T13:33:04.891Z | `9d0215a2c3d64677` | data/snapshots/policy__chinh-sach-kiem-tra-hang-hoa.main.txt | không đổi |
