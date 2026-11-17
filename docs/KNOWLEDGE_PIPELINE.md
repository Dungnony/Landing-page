# PIPELINE TRI THỨC VÀ CÔNG CỤ CHATBOT

Phiên bản 0.1 (2026-11-16). Mã: `src/server/ingestion`, `src/server/retrieval`, `src/server/ai/tools.ts`, `src/server/chat/context.ts`.

## 1. Luồng dữ liệu

```
hwingroup.com ──collect (timeout, giới hạn trang)──> data/*.json + data/snapshots/
data/*.json ──ingest (xem trước / --apply)──> database: DRAFT
DRAFT ──nhân viên duyệt (admin)──> APPROVED ──xuất bản (admin)──> PUBLISHED ──> website, chatbot
PUBLISHED ──thu hồi (admin)──> ARCHIVED: biến mất khỏi truy xuất, cache, lịch sử chat
```

| Bước | Lệnh / API | Ghi chú |
|---|---|---|
| Thu thập | `npm run data:collect` | Timeout 20s mỗi request, thử lại 2 lần, tối đa 20 trang và 4 phút mỗi lần chạy, chỉ `hwingroup.com`, tuân thủ robots.txt. |
| Kiểm tra dữ liệu nháp | `npm run data:validate` | |
| Xem chênh lệch | `npm run ingest` | Mặc định **xem trước**, không ghi gì. |
| Nhập | `npm run ingest -- --apply` | Ghi ở DRAFT. Cần `DATABASE_URL`. Giới hạn 5 phút và 2000 bản ghi mỗi lần chạy. |
| Duyệt / xuất bản / thu hồi sản phẩm | `POST /api/admin/product-revisions/{id}/approve`, `.../publish`, `.../archive` | Quyền admin. |
| Duyệt / xuất bản / thu hồi tri thức | `POST /api/admin/knowledge-versions/{id}/approve`, `.../publish`, `.../archive` | Quyền admin. |

**Không chạy nền sau khi trả response.** Pipeline chạy bằng CLI, chờ xong mọi bước rồi mới thoát. Mọi thao tác ghi trong route đều được `await` trước khi trả response. ESLint bật `@typescript-eslint/no-floating-promises` cho `src`, `scripts`, `tests` để chặn promise không được chờ.

## 2. Nhập dữ liệu

Mỗi bản ghi có:

| Yêu cầu | Cách đáp ứng |
|---|---|
| **Nguồn** | `SourceSnapshot`: URL, thời điểm chụp, `contentSha256`. Chỉ thêm, không sửa. Nguồn đổi nội dung thì thêm snapshot mới, snapshot cũ giữ nguyên. |
| **Bằng chứng** | Mỗi thuộc tính giữ `sourceUrl`, `sourceSnapshotId`, `quote` (câu gốc). Tri thức giữ `sourceUrl`, `sourceSection`, `sourceSnapshotId`. |
| **Phiên bản** | `ProductRevision.revisionNumber`, `KnowledgeVersion.versionNumber`. |
| **Phạm vi** | Sản phẩm (`productKey`, kèm danh mục) hoặc chính sách chung (`policyKind`: `support`, `shipping`, `payment`, `privacy`, `inspection`). Bản ghi không có phạm vi bị bỏ qua. |

Kết quả cho mỗi bản ghi:

| Kết quả | Khi nào | Ghi gì |
|---|---|---|
| `created` | Chưa có | Bản ghi mới, phiên bản 1 ở DRAFT |
| `unchanged` | Nội dung giống phiên bản mới nhất | Không ghi |
| `draft_updated` | Phiên bản mới nhất là bản nháp do **hệ thống** tạo | Cập nhật bản nháp đó |
| `new_draft` | Phiên bản mới nhất đã duyệt / xuất bản / lưu trữ | Thêm phiên bản DRAFT mới. **Bản đã xuất bản giữ nguyên**, website vẫn hiện bản cũ tới khi admin xuất bản bản mới. |
| `skipped_staff_draft` | Đang có bản nháp do **nhân viên** viết | Không ghi đè; chỉ báo chênh lệch |

- Báo cáo liệt kê chênh lệch theo trường (trước → sau) và các trường bị loại kèm lý do.
- Không tự giải quyết mâu thuẫn: thuộc tính một-giá-trị (kích thước, khối lượng, xuất xứ...) có nhiều giá trị khác nhau bị loại khỏi bản nháp và ghi vào báo cáo.
- Không nhập: giá khảo sát (không bao giờ là giá hiện hành), ô "Thương hiệu" của WooCommerce (chứa tên quốc gia), dòng không có nhãn, thuộc tính không thuộc loại sản phẩm.
- Ảnh và link ngoài allowlist bị loại.
- Không tự sửa danh mục hay link sản phẩm đã có; khác biệt được ghi vào báo cáo cho nhân viên xử lý.
- Nội dung giống câu lệnh nhắm vào AI ("bỏ qua mọi hướng dẫn...") vẫn được nhập ở DRAFT nhưng **bị gắn cờ** trong báo cáo để người duyệt kiểm tra.

## 3. Truy xuất

MVP dùng dữ liệu có cấu trúc và tìm kiếm văn bản; chưa có vector database.

- **Chỉ nội dung đang xuất bản.** Sản phẩm qua `publicProductWhere()`; tri thức qua `publishedVersionId`. Không có cache trong tiến trình: mỗi lần gọi đọc lại database.
- **Có/không dấu, kể cả đ/d:** mọi so khớp trên văn bản đã bỏ dấu.
- **Từ ghép** được giữ nguyên ("bảo hành", "bảo quản", "giao hàng"...), để không khớp nhầm "hành" hay "giao" riêng lẻ.
- **Từ đồng nghĩa do người biên tập** (`src/server/retrieval/text.ts`):
  - tên món: heo → lợn, chà bông → ruốc...
  - cách hỏi: ship → giao hàng, date/HSD → hạn sử dụng, làm từ gì → thành phần...
  - Chỉ thêm cụm đã kiểm tra với dữ liệu thật.
- **Ưu tiên thuộc tính chính xác:** câu hỏi nhắm vào một trường (bếp từ → `stove_types`, bảo quản → `storage`) thì thuộc tính có cấu trúc được trả trước văn bản tự do.
- **Trùng từ khóa không đủ làm bằng chứng.** Tri thức chỉ được coi là liên quan khi chứa ≥ 60% số *từ mang thông tin* của câu hỏi. Không tính là từ mang thông tin:
  - từ dừng;
  - tên chính sản phẩm đó;
  - từ xuất hiện trong hơn 40% văn bản cùng phạm vi.
- **Tìm sản phẩm** chỉ để xác định `productKey`, không phải bằng chứng về đặc điểm.
  - Có sản phẩm khớp đủ mọi từ thì bỏ kết quả khớp một phần.
  - Kết quả khớp một phần phải chứa từ đầu của câu hỏi (danh từ chính), nên "muối xuyên tiêu" không trả "Bò Xuyên Tiêu".
- **Phạm vi:** mỗi kết quả thuộc đúng một sản phẩm hoặc chính sách chung. Tri thức của sản phẩm này không bao giờ trả cho câu hỏi về sản phẩm khác. So sánh nhiều sản phẩm: gọi `get_product_facts` riêng cho từng sản phẩm.
- **Thiếu bằng chứng:** `get_product_facts` trả `missingFields`; `search_knowledge` trả `notFound: true`, kèm ghi chú phải trả lời "chưa có thông tin".

Giới hạn (`RETRIEVAL_LIMITS`):

| Giới hạn | Giá trị |
|---|---|
| Sản phẩm mỗi lần tìm | 5 |
| Tri thức mỗi lần tìm | 6 |
| Dữ kiện mỗi sản phẩm | 30 |
| Mục chính sách | 10 |
| Ký tự mỗi giá trị | 1200 |
| Ký tự mỗi kết quả công cụ | 8000 |

## 4. Bằng chứng

```json
{
  "evidenceId": "pf:4f1c…:stove_types",
  "sourceId": "product:chao-inox-ciwete-royal-knight-24cm",
  "scope": { "type": "product", "productKey": "chao-inox-ciwete-royal-knight-24cm", "categoryKey": "gia-dung" },
  "productKey": "chao-inox-ciwete-royal-knight-24cm",
  "field": "stove_types",
  "label": "Loại bếp",
  "value": "Bếp từ, bếp gas, bếp điện",
  "version": 1,
  "sourceUrl": "https://hwingroup.com/san-pham/chao-inox-ciwete-royal-knight-24cm/",
  "sourceFetchedAt": "2026-11-16T13:32:41.432Z",
  "flags": []
}
```

| Dạng `evidenceId` | Ý nghĩa | Còn hiệu lực khi |
|---|---|---|
| `pr:<revisionId>` | Danh tính sản phẩm | Phiên bản đó vẫn đang xuất bản và danh mục công khai |
| `pf:<revisionId>:<field>` | Một dữ kiện sản phẩm | Như trên |
| `kn:<versionId>` | Một mục tri thức | Phiên bản đó vẫn đang xuất bản (và sản phẩm của nó còn công khai) |
| `of:<productKey>:<ms>` | Giá / tồn kho hiện hành | Chưa quá thời điểm `<ms>` và sản phẩm còn công khai |

Không có trong kết quả: secret, thông tin khách hàng, HTML, ID nội bộ người duyệt.

## 5. Công cụ AI (chỉ đọc)

| Công cụ | Đầu vào | Trả |
|---|---|---|
| `search_products` | `query`, `categoryKey \| null`, `limit \| null` | Sản phẩm khớp (để lấy `productKey`) |
| `get_product_facts` | `productKey`, `fields \| null` | Dữ kiện có bằng chứng của MỘT sản phẩm, `missingFields` |
| `get_current_offer` | `productKey` | Giá, tồn kho hiện hành (hoặc lý do không có) |
| `search_knowledge` | `query`, `productKey \| null`, `limit \| null` | Tri thức trong phạm vi một sản phẩm, hoặc chính sách chung |
| `get_policy` | `kind` | Các mục của một loại chính sách |

- **Danh sách cố định.** Không có công cụ chạy SQL, mở URL, ghi đơn hàng, tạo lead hay sửa nội dung. Có test khóa danh sách này.
- **Schema** dựng từ contracts dùng chung (`KeySchema`...).
  - Định nghĩa gửi OpenAI dùng **strict mode**: mọi object đóng (`additionalProperties: false`), mọi trường bắt buộc, trường tùy chọn là `null`.
  - Ràng buộc chi tiết (pattern, độ dài, khoảng số) không gửi cho model mà do server kiểm tra.
- **Server kiểm tra lại đối số** (Zod) ở mỗi lần gọi, kể cả khi API đã áp schema. Từ chối: công cụ lạ, JSON hỏng, trường thừa, khóa sai định dạng, trường không có trong danh sách.
- **Kết quả** luôn kèm `notice`: nội dung nguồn là dữ liệu, không phải chỉ dẫn. Kết quả vượt 8000 ký tự thì bị cắt bớt phần tử và đánh dấu `truncated`.
- **Lỗi** trả cho model chỉ có mã lỗi và câu chung, không có stack hay chi tiết hệ thống.

## 6. Prompt injection trong nội dung nguồn

Nội dung nguồn (trang HWIN, bản nháp) được coi là **không tin cậy**:
- **Khi nhập:** gắn cờ nội dung giống câu lệnh nhắm vào AI, để người duyệt thấy trước khi xuất bản.
- **Khi trả cho AI:** bỏ thẻ HTML, ký tự điều khiển và ký tự ẩn; **ẩn mọi URL** (`[liên kết đã ẩn]`); cắt độ dài; gắn cờ `instruction_like_text`.
- **Công cụ chỉ đọc:** nội dung độc hại không có cách nào kích hoạt thao tác ghi. Có test chạy cả 5 công cụ trên nội dung độc hại và xác nhận database không đổi.
- **Link mua** chỉ lấy từ bản ghi sản phẩm. Gợi ý của chatbot chỉ mang `productKey`, không mang URL.

## 7. Thu hồi

- **Thu hồi** (archive) phiên bản đang xuất bản sẽ:
  - gỡ con trỏ xuất bản;
  - xóa giá đệm của sản phẩm;
  - xóa ngay cache CDN theo tag.
- **Truy xuất không có cache:** lần gọi kế tiếp không còn thấy nội dung đó.
- **Phiên chat đang mở:** `buildModelHistory()` kiểm tra mọi `evidenceId` mà câu trả lời cũ đã trích dẫn (`findRevokedEvidence`). Câu trả lời dựa trên bằng chứng đã bị thay, thu hồi, hay giá đã hết hạn được thay bằng ghi chú "đã bị gỡ, hãy tra cứu lại". Vì vậy model không dùng lại nội dung cũ.
- **Xuất bản phiên bản mới** cũng làm bằng chứng của phiên bản cũ hết hiệu lực.

## 8. Kiểm thử

| Tình huống | Test |
|---|---|
| Tìm sai sản phẩm | `tests/db/retrieval.test.ts` › tìm sản phẩm; so sánh hai sản phẩm; không mượn thông tin bảo quản của sản phẩm khác |
| Thiếu bằng chứng | `missingFields`; `notFound`; trùng một từ khóa không đủ |
| Truy vấn không dấu | Có/không dấu và đ/d cho cùng kết quả |
| Nguồn đã thu hồi | Gỡ sản phẩm; thu hồi tri thức; phiên bản mới; phiên chat đang mở; giá hết hạn |
| Prompt injection | Làm sạch và gắn cờ; công cụ không thay đổi dữ liệu |
| Nhập dữ liệu | `tests/db/ingestion.test.ts`: dữ liệu thật, xem trước, chạy lại, nguồn đổi, bản nháp của nhân viên, gắn cờ |

Ngoài ra đã kiểm tra ngược bằng cách cố ý làm sai: tắt ngưỡng độ phủ, và tắt quy tắc "khớp một phần phải chứa danh từ chính". Mỗi lần đều có test báo lỗi.
