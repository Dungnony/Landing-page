# API CONTRACT

Phiên bản 0.8 (2026-11-17). Nguồn sự thật là các schema Zod trong [`src/lib/contracts.ts`](../src/lib/contracts.ts).
Khi tài liệu này và mã khác nhau, mã đúng; hãy sửa tài liệu trong cùng thay đổi.

## Trạng thái triển khai

| Endpoint | Trạng thái |
|---|---|
| `GET /api/categories`, `GET /api/products`, `GET /api/products/{productKey}`, `GET /api/policies` | Đã viết, có cache CDN công khai và thu hồi theo tag. Integration test trên PostgreSQL kiểm thử (PGlite). **Chưa chạy trên Supabase/Vercel thật.** |
| `GET /api/products/{productKey}/offer` | Đã viết, có bộ đệm OfferCache. Adapter WooCommerce kiểm thử bằng phản hồi giả lập, **chưa gọi WooCommerce thật** (chưa có khóa API). |
| `POST /api/chat/sessions`, `POST /api/leads` | Đã viết, có giới hạn tần suất. Đã chạy trên PostgreSQL kiểm thử. |
| `POST /api/chat` | Đã viết với OpenAI Responses API. Integration test bằng provider giả; **chưa gọi OpenAI thật** (chưa có khóa). |
| `/api/admin/*` (sản phẩm, danh mục, cờ dữ liệu, kiến thức, lead, chatbot, nhân viên, nhật ký) | Đã viết. Integration test gọi route trực tiếp với từng vai trò, verifier giả. Giao diện `/admin` đã chạy thử bằng preview cục bộ. **Chưa thử với Supabase Auth thật.** |

Database chưa có dữ liệu: nhập `data/*.draft.json` thuộc giai đoạn sau. Mô hình dữ liệu và quyền: [DATABASE.md](DATABASE.md).

## Quy ước chung

- **Định dạng:** JSON, UTF-8. Request có body phải gửi `Content-Type: application/json`, tối đa 16 KB.
- **Tên trường:** camelCase.
- **Ngày giờ:** chuỗi ISO 8601 UTC, kết thúc bằng `Z` (ví dụ `2026-11-16T13:32:06.779Z`). Giao diện đổi sang giờ `Asia/Ho_Chi_Minh` bằng `formatDateTime()` trong `src/lib/format.ts`.
- **Tiền:** chuỗi thập phân không âm (ví dụ `"639000"`) đi kèm mã tiền tệ, không phải số. Không tính tiền bằng float; hiển thị bằng `formatMoney()`. MVP chỉ phục vụ `VND`.
- **Khóa:** `categoryKey`, `productKey`, `policyKey` là slug chữ thường, số và gạch ngang (ví dụ `muoi-xuyen-tieu`), tối đa 120 ký tự.
- **Nội dung công khai:** API chỉ trả sản phẩm có phiên bản đang xuất bản, trong danh mục `PUBLISHED`. Nháp, đã duyệt chưa xuất bản, đã lưu trữ đều không xuất hiện; chi tiết và giá của chúng trả 404. Mọi truy vấn công khai đi qua một điều kiện chung (`publicProductWhere`).
- **Trường công khai:** mỗi endpoint chọn tường minh các trường trong contract; không trả ID nội bộ, ID WooCommerce, người duyệt hay dữ liệu nội bộ khác.
- **URL:** ảnh chỉ từ `https://hwingroup.com/wp-content/uploads/…`, link mua chỉ là trang `https://hwingroup.com/san-pham/…` (allowlist `src/lib/allowlist.ts`). Link mua lấy từ bản ghi sản phẩm, không bao giờ nhận từ client hay AI.
- **Trường lạ:** request body và query string có trường không định nghĩa sẽ bị từ chối (400).
- **Tham số rỗng:** tham số query rỗng (`?category=&query=`) được coi như không gửi.
- **Runtime:** mọi route chạy Node.js (`runtime = 'nodejs'`).

### Header phản hồi

| Header | Ý nghĩa |
|---|---|
| `x-request-id` | Mã yêu cầu, trùng với `error.requestId`. Dùng để tra log. |
| `cache-control` | Mặc định `private, no-store`. Chỉ endpoint công khai đặt cache CDN, xem mục Cache. |
| `x-app-env` | Chỉ có ngoài production: `local`, `test` hoặc `staging`. |
| `x-robots-tag: noindex, nofollow` | Chỉ có ngoài production. |

## Lỗi

Mọi lỗi dùng chung một dạng (`ApiError`):

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dữ liệu gửi lên không hợp lệ.",
    "requestId": "6ca64d02-0e4c-4d7f-925e-195dc90d9e70",
    "details": [{ "path": "limit", "message": "..." }]
  }
}
```

| `code` | HTTP | Khi nào |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Body, query hoặc tham số đường dẫn sai. Có `details` theo từng trường. |
| `UNAUTHORIZED` | 401 | Thiếu hoặc sai visitor token; phiên chat không tồn tại, hết hạn hoặc bị thu hồi. Với `/api/admin/*`: chưa đăng nhập hoặc token Supabase không hợp lệ. |
| `FORBIDDEN` | 403 | `/api/admin/*`: đã đăng nhập nhưng không có hồ sơ nhân viên, bị vô hiệu hóa hoặc thiếu quyền. Thông báo giống nhau cho cả ba trường hợp. |
| `NOT_FOUND` | 404 | Không có tài nguyên, hoặc tài nguyên chưa published. |
| `CONFLICT` | 409 | Thao tác không hợp với trạng thái hiện tại (ví dụ xuất bản phiên bản chưa duyệt) hoặc bị một thao tác đồng thời chen ngang. |
| `RATE_LIMITED` | 429 | Vượt hạn mức. Có header `Retry-After` (giây). Xem mục Giới hạn tần suất. |
| `INTERNAL_ERROR` | 500 | Lỗi không lường trước. Chi tiết chỉ nằm trong log server. |
| `NOT_IMPLEMENTED` | 501 | Dành sẵn; hiện không endpoint nào trả mã này. |
| `UPSTREAM_ERROR` | 502 | Model hết thời gian hoặc nhà cung cấp AI lỗi. |
| `FEATURE_UNAVAILABLE` | 503 | Tính năng thiếu cấu hình, cấu hình sai hoặc đang tắt. Có `feature`. |

- Trong `EvidenceScope` của công cụ chatbot có thêm loại `category` (tri thức gắn cho cả danh mục).
- **Database không kết nối được:** 503 `FEATURE_UNAVAILABLE` với `feature: database` (không còn là 500), kèm log `ops.alert`.
- `feature` nhận một trong: `database`, `auth`, `leads`, `chatSessions`, `chat`, `commerce`.
- `auth` cần `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` và `DATABASE_URL`. `leads` và `chatSessions` cần `DATABASE_URL` và `VISITOR_TOKEN_PEPPER`.
- Thông báo lỗi không chứa tên biến môi trường hay giá trị cấu hình; các chi tiết đó chỉ ghi ở log server.
- Method không được hỗ trợ trả 405 mặc định của Next.js (body rỗng, không theo dạng `ApiError`).
- Khi dịch vụ lỗi, API trả lỗi hoặc trạng thái `unavailable`. **Không endpoint nào tự chuyển sang dữ liệu giả.**

## Cache

| Endpoint | `cache-control` | Tag CDN |
|---|---|---|
| `GET /api/categories`, `GET /api/products` | `public, max-age=0, s-maxage=60, must-revalidate` | `catalog` |
| `GET /api/products/{productKey}` | như trên | `catalog`, `product:{productKey}` |
| `GET /api/products/{productKey}/offer` | `s-maxage` = thời gian còn lại tới `expiresAt`, tối đa 60; không có `expiresAt` thì `private, no-store` | `catalog`, `product:{productKey}` |
| `GET /api/policies` | như danh mục | `policies` |
| Mọi response lỗi, `POST`, `/api/chat*`, `/api/leads`, `/api/admin/*` | `private, no-store` | |

- Cache CDN chỉ chứa dữ liệu công khai: các endpoint trên không đọc cookie, header `Authorization` hay phiên.
- Trình duyệt luôn hỏi lại (`max-age=0`); không dùng `stale-while-revalidate`.
- **Thu hồi:** xuất bản phiên bản mới, gỡ sản phẩm hoặc xuất bản chính sách đều xóa ngay cache theo tag (`dangerouslyDeleteByTag` của Vercel), sau khi transaction đã commit. Nếu lệnh xóa lỗi, bản cũ tồn tại tối đa 60 giây. Gỡ sản phẩm cũng xóa giá đệm của sản phẩm đó.
- Ngoài Vercel (local), các lệnh gắn tag và xóa không làm gì.

## Giới hạn tần suất

Đếm theo cửa sổ thời gian cố định, dùng chung giữa các instance (bảng `UsageBucket`). Người gửi được nhận diện bằng HMAC của IP; database không lưu IP gốc.

| Thao tác | Hạn mức |
|---|---|
| `POST /api/leads` | 5 yêu cầu / 10 phút / IP |
| `POST /api/chat/sessions` | 20 phiên / 60 phút / IP |
| `POST /api/chat` | 30 tin / phiên / giờ; 60 tin / IP / giờ; `CHAT_SESSION_DAILY_TOKENS` token / phiên / ngày |

## Phân trang

`GET /api/products` và `GET /api/admin/leads` có phân trang, theo kiểu cursor:

- `GET /api/products`: `limit` 1 đến 50, mặc định 20. `GET /api/admin/leads`: `limit` 1 đến 100, mặc định 50.
- Phản hồi có `nextCursor`. Gửi lại giá trị đó vào `cursor` để lấy trang kế. `nextCursor: null` nghĩa là hết dữ liệu.
- Cursor là chuỗi mờ: client không tự tạo hoặc sửa. Cursor sai trả 400.
- Thứ tự cố định (sản phẩm: `productKey` tăng dần; lead: mới nhất trước), nên kết quả không trùng và không sót khi dữ liệu thay đổi giữa các trang.
- Giữ nguyên `category` và `query` khi lấy trang kế.

## Endpoint

### GET /api/categories

Danh mục đã published, theo thứ tự hiển thị.

```json
{
  "items": [
    { "categoryKey": "food", "name": "Food", "description": null, "productCount": 5 }
  ]
}
```

`productCount` chỉ đếm sản phẩm đã published. Lỗi: 503.

### GET /api/products

| Query | Kiểu | Ý nghĩa |
|---|---|---|
| `category` | khóa | Lọc theo `categoryKey`. |
| `query` | chuỗi 1 đến 100 ký tự | Tìm trong tên và thương hiệu, **có hoặc không dấu**, không phân biệt hoa thường. Mọi từ phải xuất hiện, không cần đúng thứ tự (`muoi`, `muối`, `tiêu xuyên` đều tìm thấy "Muối Xuyên Tiêu"). Ký tự đặc biệt bị bỏ qua. |
| `cursor` | chuỗi | Xem mục Phân trang. |
| `limit` | số nguyên 1 đến 50 | Mặc định 20. |

```json
{
  "items": [
    {
      "productKey": "muoi-xuyen-tieu",
      "slug": "muoi-xuyen-tieu",
      "categoryKey": "food",
      "name": "Muối Xuyên Tiêu",
      "brand": null,
      "shortDescription": "…",
      "primaryImage": { "url": "https://…/anh.jpg", "alt": "…", "width": 900, "height": 900 },
      "externalProductUrl": "https://hwingroup.com/san-pham/muoi-xuyen-tieu/"
    }
  ],
  "nextCursor": null
}
```

- `productKey` là khóa ổn định dùng trong API; `slug` dùng trên URL website và có thể đổi.
- `externalProductUrl`: trang mua trên HWIN, lấy từ bản ghi sản phẩm.
- Ảnh sai nguồn bị lọc khỏi phản hồi.
- Danh mục không tồn tại trả danh sách rỗng, không phải 404.
- Lỗi: 400, 503.

### GET /api/products/{productKey}

Trả `ProductPublic`: mọi trường của phần tử danh sách, cộng thêm:

```json
{
  "description": "…",
  "attributes": [
    { "key": "material", "label": "Chất liệu", "value": "Inox 304", "sourceUrl": "https://hwingroup.com/san-pham/…/" }
  ],
  "images": [{ "url": "https://…", "alt": "…", "width": 1200, "height": 1200 }],
  "publishedAt": "2026-11-20T02:00:00.000Z",
  "updatedAt": "2026-11-20T02:00:00.000Z"
}
```

- Mỗi thuộc tính có `sourceUrl`: mọi thông tin thực tế đều có nguồn.
- Phản hồi **không có giá và tồn kho**; lấy ở endpoint `offer`.
- Lỗi: 400 (khóa sai định dạng), 404 (không có hoặc chưa published), 503.

### GET /api/products/{productKey}/offer

Giá, tồn kho, ưu đãi **hiện hành** lấy từ hệ thống bán hàng (`COMMERCE_MODE`). Phản hồi 200 có hai dạng, phân biệt bằng `status`:

```json
{
  "status": "available",
  "productKey": "muoi-xuyen-tieu",
  "currency": "VND",
  "price": "48000",
  "regularPrice": null,
  "onSale": false,
  "stockStatus": "unknown",
  "externalProductUrl": "https://hwingroup.com/san-pham/muoi-xuyen-tieu/",
  "dataSource": "woocommerce",
  "fetchedAt": "2026-11-16T00:00:00.000Z",
  "expiresAt": "2026-11-16T00:05:00.000Z"
}
```

```json
{
  "status": "unavailable",
  "productKey": "muoi-xuyen-tieu",
  "currency": null,
  "price": null,
  "stockStatus": "unknown",
  "reason": "not_linked",
  "externalProductUrl": "https://hwingroup.com/san-pham/muoi-xuyen-tieu/",
  "fetchedAt": "2026-11-16T00:00:00.000Z",
  "expiresAt": null
}
```

- `price`, `regularPrice`: chuỗi thập phân. `regularPrice` chỉ khác `null` khi đang giảm giá (`onSale: true`).
- `currency`: chỉ `VND`. Cửa hàng niêm yết tiền tệ khác thì trả `unavailable` (`currency_unsupported`), không gắn nhãn VND lên số tiền khác.
- `stockStatus`:
  - `in_stock` **chỉ khi** WooCommerce xác nhận `instock`.
  - `out_of_stock`: `outofstock`, hoặc `onbackorder` (đặt trước, hiện không có hàng sẵn).
  - `unknown`: mọi trường hợp khác. Không bao giờ đoán là còn hàng.
- **Có giá không có nghĩa là còn hàng:** `status: available` chỉ nói có giá hiện hành; tồn kho xem `stockStatus`.
- `expiresAt = fetchedAt + OFFER_TTL_SECONDS`. Sau thời điểm này giao diện không được hiển thị như giá hiện hành và phải gọi lại.
- `dataSource: "mock"` chỉ xuất hiện khi `APP_ENV` là `local` hoặc `test`; giao diện phải gắn nhãn dữ liệu thử.
- `externalProductUrl` luôn có, lấy từ bản ghi sản phẩm. Khi `unavailable`, giao diện dẫn khách tới đây.
- **Không bao giờ** dùng giá khảo sát trong `data/products.draft.json`.

`reason` khi `unavailable`:

| `reason` | Khi nào | Lưu đệm |
|---|---|---|
| `not_configured` | `COMMERCE_MODE=disabled`, thiếu credentials, cấu hình sai (kể cả `mock` ở staging/production) | Không |
| `not_linked` | Sản phẩm chưa có WooCommerce product ID đã xác minh. Hệ thống không tìm theo tên hay slug. | Không |
| `no_current_data` | WooCommerce không có sản phẩm (404), sản phẩm không ở trạng thái bán, hoặc chưa đặt giá | Có, tới `expiresAt` |
| `currency_unsupported` | Cửa hàng niêm yết bằng tiền tệ khác VND | Có, tới `expiresAt` |
| `product_mismatch` | Sản phẩm WooCommerce trả về có ID hoặc permalink khác trang sản phẩm đã duyệt | Không |
| `timeout` | WooCommerce không phản hồi trong `COMMERCE_TIMEOUT_MS` (mặc định 5000) | Không |
| `upstream_error` | WooCommerce lỗi HTTP hoặc trả dữ liệu sai định dạng | Không |

**Bộ đệm (`OfferCache`):**
- Chỉ dùng khi chưa hết hạn và cùng nguồn dữ liệu với cấu hình hiện tại. Phản hồi từ bộ đệm giữ `fetchedAt` của lần lấy thật.
- Bộ đệm hết hạn **không bao giờ** được trả như giá hiện hành. Nếu lấy lại bị lỗi, trả `unavailable` và xóa bộ đệm cũ.

**WooCommerce:**
- Chỉ gọi `GET /wp-json/wc/v3/products/{id}` và `GET /wp-json/wc/v3/data/currencies/current`.
- Không tạo đơn hàng, không sửa sản phẩm, không theo chuyển hướng.
- Credentials chỉ cần quyền Read và không bao giờ xuất hiện trong phản hồi hay thông báo lỗi.

Lỗi: 400, 404 (sản phẩm không có hoặc chưa xuất bản), 503 (thiếu database).

### GET /api/policies

Chính sách đã published.

```json
{
  "items": [
    {
      "policyKey": "policy-chinh-sach-giao-hang-5",
      "kind": "shipping",
      "title": "4. Thời gian giao hàng",
      "content": "…",
      "sourceUrl": "https://hwingroup.com/chinh-sach-giao-hang/",
      "updatedAt": "2026-11-20T02:00:00.000Z"
    }
  ]
}
```

`kind` hiện có trong dữ liệu nháp: `support`, `shipping`, `payment`, `privacy`. Lỗi: 503.

### POST /api/chat/sessions

Tạo phiên chat ẩn danh (không cần đăng nhập). Không cần body. Trả **201**:

```json
{ "sessionId": "3f2b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1b", "expiresAt": "2026-11-18T00:00:00.000Z" }
```

- Kèm header `Set-Cookie: hwin_chat=<token>; Path=/api; HttpOnly; SameSite=Strict; Max-Age=86400` (thêm `Secure` khi HTTPS).
- **Token không có trong body**, JavaScript trên trang không đọc được. Trình duyệt tự gửi lại cookie.
- Database chỉ lưu HMAC của token. Phiên hết hạn sau 24 giờ.
- Giới hạn 20 phiên / 60 phút / IP (429). Lỗi: 503 (`feature: chatSessions`).

### POST /api/chat

Cần cookie `hwin_chat` của đúng phiên, và header `Content-Type: application/json`. Header `Origin` (nếu có) phải trùng site.

```json
{
  "sessionId": "3f2b8c1e-…",
  "clientMessageId": "a7d0…",
  "message": "Chảo này dùng bếp từ được không?",
  "pageContext": { "categoryKey": "gia-dung", "productKey": "chao-inox-ciwete-royal-knight-24cm" }
}
```

- `clientMessageId` (UUID): client tạo cho mỗi tin nhắn, **gửi lại đúng giá trị khi thử lại**.
- `message`: 1 đến 2000 ký tự.
- `pageContext`: trang khách đang xem, có thể bỏ (mặc định cả hai là `null`). Server kiểm tra lại; giá trị không hợp lệ bị bỏ qua.
- **Không nhận trường nào khác** (system prompt, lịch sử, kết quả công cụ...): trả 400. Lịch sử do server nạp từ database.

Phản hồi 200 (`ChatResponse`), JSON hoàn chỉnh (không stream):

```json
{
  "sessionId": "3f2b8c1e-…",
  "clientMessageId": "a7d0…",
  "messageId": "9a1b…",
  "kind": "answer",
  "answer": "Chảo dùng được bếp từ, bếp gas và bếp điện.",
  "sourceIds": ["pf:4f1c…:stove_types"],
  "sources": [{ "evidenceId": "pf:4f1c…:stove_types", "sourceId": "product:chao-inox-ciwete-royal-knight-24cm", "label": "Loại bếp", "url": "https://hwingroup.com/san-pham/chao-inox-ciwete-royal-knight-24cm/" }],
  "productCards": [{ "productKey": "chao-inox-ciwete-royal-knight-24cm", "slug": "…", "categoryKey": "gia-dung", "name": "…", "brand": "Ciwete", "shortDescription": "…", "primaryImage": { "url": "https://hwingroup.com/wp-content/uploads/…", "alt": "…", "width": 1200, "height": 1200 }, "externalProductUrl": "https://hwingroup.com/san-pham/…/" }],
  "offerCards": [],
  "suggestedActions": [{ "type": "open_product", "productKey": "chao-inox-ciwete-royal-knight-24cm" }],
  "requestId": "6c08…",
  "createdAt": "2026-11-17T00:00:00.000Z"
}
```

| `kind` | Ý nghĩa |
|---|---|
| `answer` | Trả lời có ít nhất một bằng chứng hợp lệ |
| `clarify` | Cần khách nói rõ (ví dụ "món này" là món nào), hoặc lời chào |
| `insufficient_data` | Chưa có thông tin đã kiểm chứng; luôn kèm gợi ý `open_lead_form` |
| `handoff` | Nên để nhân viên tư vấn; luôn kèm gợi ý `open_lead_form` |
| `out_of_scope` | Ngoài phạm vi sản phẩm và chính sách HWIN |

- `sources[].url`, `productCards`, `offerCards` do **server dựng**:
  - URL lấy từ bản ghi nguồn và bản ghi sản phẩm;
  - thẻ giá lấy từ commerce adapter (`ProductOffer`).
  - Model không tạo được URL, giá, tồn kho hay giảm giá.
- Phần văn bản đã được đối chiếu: câu nêu giá, tồn kho, khuyến mãi không khớp dữ liệu commerce của lượt đó bị bỏ; câu chứa URL bị bỏ.
- **Nguồn hợp lệ về ID không chứng minh câu trả lời đúng nghĩa.** Kiểm tra phía server không loại bỏ được mọi hallucination. Xem [CHAT.md](CHAT.md) mục 6.
- `suggestedActions`:
  - `open_lead_form` (`productKey` hoặc null): chỉ mở form. Lead chỉ được lưu khi khách gửi `POST /api/leads`.
  - `open_product` (`productKey`): giao diện lấy link từ API sản phẩm.

Lỗi:

| HTTP | `code` | Khi nào |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body sai, có trường lạ, không phải JSON |
| 401 | `UNAUTHORIZED` | Thiếu cookie, cookie của phiên khác, phiên hết hạn / bị thu hồi |
| 403 | `FORBIDDEN` | `Origin` lạ |
| 409 | `CONFLICT` | Cùng `clientMessageId` đang được xử lý (có `Retry-After`), hoặc đã dùng cho tin nhắn khác |
| 429 | `RATE_LIMITED` | Vượt 30 tin/phiên/giờ, 60 tin/IP/giờ, hoặc ngân sách token ngày của phiên |
| 502 | `UPSTREAM_ERROR` | Model hết thời gian hoặc nhà cung cấp lỗi. Lượt `FAILED`, gửi lại cùng `clientMessageId` để thử |
| 503 | `FEATURE_UNAVAILABLE` | Thiếu cấu hình (database, pepper, `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL`) |

- **Gửi lại** cùng `clientMessageId` sau khi đã xong: trả lại response đã lưu, **không gọi AI lần nữa**. Nguồn được kiểm tra lại (đã thu hồi thì thay bằng câu dự phòng) và thẻ giá được lấy lại.
- Response không bao giờ được cache (`private, no-store`).

### POST /api/leads

> **Idempotency** (giai đoạn 10): gửi kèm `clientRequestId` (UUID) do client tạo cho một lần gửi, và giữ nguyên khi gửi lại sau lỗi mạng. Cùng mã và cùng nội dung: trả lại đúng yêu cầu đã lưu (201, cùng `leadId`), không tạo bản ghi mới, không tính thêm hạn mức. Cùng mã, nội dung khác: 409.

Lưu yêu cầu tư vấn. MVP không tạo đơn hàng.

```json
{
  "fullName": "Nguyễn Văn A",
  "phone": "0968 689 785",
  "email": "a@example.com",
  "message": "Tư vấn giúp tôi chảo 24cm",
  "productKey": "chao-inox-ciwete-royal-knight-24cm",
  "sessionId": "3f2b8c1e-…",
  "consent": true,
  "source": "form"
}
```

| Trường | Bắt buộc | Quy tắc |
|---|---|---|
| `fullName` | có | 2 đến 100 ký tự |
| `phone` | có | Số Việt Nam, bắt đầu bằng `0` hoặc `+84`. Khoảng trắng, dấu chấm, gạch ngang được bỏ trước khi kiểm tra. |
| `email` | không | Email hợp lệ |
| `message` | không | Tối đa 1000 ký tự |
| `productKey` | không | Phải là sản phẩm đã published, nếu không trả 400 |
| `sessionId` | không | Phiên chat liên quan. Khi có, **bắt buộc** header `Authorization: Bearer <visitorToken>` của đúng phiên đó, nếu không trả 401. |
| `consent` | có | Phải là `true`: khách đồng ý cho HWIN liên hệ |
| `source` | không | `form` (mặc định) hoặc `chat` |

Trả **201**:

```json
{ "leadId": "7c2d…", "status": "received", "createdAt": "2026-11-16T00:00:00.000Z" }
```

- `status: "received"` chỉ được trả **sau khi database đã ghi thành công**. Giao diện và chatbot chỉ được báo "đã gửi" khi nhận 201.
- Server ghi `consentAt` và `privacyVersion` (phiên bản thông báo bảo mật hiện hành, `src/lib/privacy.ts`). Client không gửi hai trường này.
- Giới hạn 5 yêu cầu / 10 phút / IP (429).
- Chưa có thông báo cho nhân viên (xem OPEN_ISSUES).
- Lỗi: 400, 401, 429, 503 (`feature: leads`).

### GET /api/health

Công khai, không cache. Ví dụ phản hồi: `{ "status": "ok|degraded|down", "appEnv", "version", "checks": { "database", "databaseConnection", "auth", "leads", "chatSessions", "chat", "commerce": "ok|disabled|unconfigured|misconfigured|error" } }`.
- 200 khi `ok` / `degraded`; 503 khi `down` (thiếu tính năng bắt buộc của môi trường hoặc không kết nối được database).
- Không có tên biến, cấu hình hay lỗi chi tiết. Xem OPERATIONS.md mục 1.

### GET /api/cron/cleanup

Tác vụ định kỳ (Vercel Cron). Header `Authorization: Bearer <CRON_SECRET>`.
- Thiếu cấu hình: 503. Sai secret: 401.
- Thành công: `{ status, alerts, retention: { counts, complete } }`. Xem OPERATIONS.md mục 4–5.

### POST /api/events

Ghi một sự kiện analytics. Thành công: **204**.

```json
{ "name": "purchase_click", "productKey": "muoi-xuyen-tieu", "categoryKey": "food", "path": "/san-pham/muoi-xuyen-tieu" }
```

- `name`: `product_view`, `chat_open`, `purchase_click`, `lead_submit_success`.
- Các trường khác bị trả **400**, nên không gửi được nội dung chat, số điện thoại, email, phiên hay giá trị tiền.
- `path` chỉ nhận đường dẫn chữ thường, không query string.
- Request phải là JSON cùng nguồn. Giới hạn 300 sự kiện / IP / giờ.
- `purchase_click` là lượt bấm sang trang HWIN, **không phải đơn hàng hay doanh thu**.

## Quản trị: /api/admin/*

Schema Zod: [`src/lib/admin-contracts.ts`](../src/lib/admin-contracts.ts). Hướng dẫn sử dụng và ma trận quyền: [ADMIN.md](ADMIN.md).

**Xác thực.**
- Nhân viên đăng nhập bằng Supabase Auth. Access token gửi trong `Authorization: Bearer <access_token>`, hoặc qua cookie phiên của `@supabase/ssr`.
- Server xác minh chữ ký token ở **mỗi request**, rồi đọc vai trò từ `StaffProfile`. Vai trò không bao giờ lấy từ metadata của token.
- Preview cục bộ (chỉ khi `next dev`, `APP_ENV=local` và `ADMIN_LOCAL_PREVIEW=1`) dùng cookie `hwin_admin_preview`. Ngoài chế độ đó, route đăng nhập preview trả 404.

**Lỗi chung.**
- 401: chưa đăng nhập.
- 403: không có hồ sơ nhân viên, bị khóa, hoặc thiếu quyền. Cả ba dùng cùng một thông báo.
- 503 (`feature: auth`): chưa cấu hình đăng nhập.
- 404 cho tài nguyên nằm ngoài phạm vi của người dùng: Support xem lead không được phân công cho mình.

**Request ghi** (POST/PATCH) phải có `Content-Type: application/json`, kể cả khi body rỗng (gửi `{}`). Nếu trình duyệt gửi `Origin`, Origin đó phải cùng site. Sai thì 400 hoặc 403.

**Phân trang** dùng cursor theo (`createdAt` giảm, `id` giảm), áp dụng cho lead, cờ, câu hỏi chatbot và nhật ký. Mỗi trang tối đa 100 mục.

| Endpoint | Quyền | Mô tả |
|---|---|---|
| `GET /api/admin/auth/config` | không | `{ mode: "supabase" \| "local_preview" \| "unavailable" }` |
| `POST /api/admin/auth/preview-login` `{ email }`, `POST …/preview-logout` | không (chỉ preview cục bộ) | Ngoài preview cục bộ: 404 |
| `GET /api/admin/me` | `admin.access` | Hồ sơ, vai trò, danh sách quyền hiệu lực (chỉ để giao diện ẩn / hiện nút) |
| `GET /api/admin/products?category=&view=published\|unpublished\|pending\|issues` | `content.read` | Sản phẩm, phiên bản mới nhất, số cờ mở / chặn |
| `GET /api/admin/products/{productKey}` | `content.read` | Danh sách phiên bản (người tạo, duyệt, xuất bản), cờ dữ liệu, kiến thức của sản phẩm |
| `POST /api/admin/products/{productKey}/revisions` `{ fromRevisionId }` hoặc `{ content }` | `content.write` | Tạo bản nháp. Đã có bản nháp: 409 |
| `GET /api/admin/product-revisions/{id}` | `content.read` | Nội dung, nguồn (snapshot), trường còn thiếu, khóa thuộc tính hợp lệ cho loại sản phẩm |
| `PATCH /api/admin/product-revisions/{id}` `{ content }` | `content.write` | Sửa bản nháp. Nội dung kiểm tra theo loại sản phẩm. Không phải nháp: 409 |
| `GET /api/admin/product-revisions/compare?from=&to=` | `content.read` | Chênh lệch từng trường và thuộc tính. Hai phiên bản phải cùng sản phẩm |
| `POST /api/admin/product-revisions/{id}/approve` \| `publish` \| `archive` | `content.approve` / `content.publish` / `content.archive` | Còn cờ chặn đang mở: 409 khi duyệt / xuất bản. Thu hồi bản đang xuất bản: gỡ khỏi website và chatbot, xóa cache |
| `GET /api/admin/categories`, `PATCH /api/admin/categories/{key}` | `content.read` / `content.write` | Danh mục đang xuất bản chỉ Admin sửa được (403 với Editor) |
| `POST /api/admin/categories/{key}/publish` \| `archive` | `content.publish` / `content.archive` | Thu hồi danh mục gỡ mọi sản phẩm trong đó |
| `GET /api/admin/issues?productKey=&entryKey=&status=` | `content.read` | Cờ dữ liệu |
| `POST /api/admin/issues` `{ target, kind, field, detail, evidence? }` | `content.write` | Gắn cờ thủ công. `kind` khác `missing` thì chặn duyệt / xuất bản |
| `POST /api/admin/issues/{id}/resolve` `{ resolution }` | `issue.resolve` | Đóng cờ, ghi chú tối thiểu 5 ký tự. Đã đóng: 409 |
| `GET /api/admin/knowledge?type=&scope=&productKey=&categoryKey=&view=` | `content.read` | Mục kiến thức |
| `POST /api/admin/knowledge` `{ type, scope, policyKind?, content }` | `content.write` | Tạo mục kèm bản nháp #1. `scope`: `{type:"product",productKey}` \| `{type:"category",categoryKey}` \| `{type:"general"}`. `policyKind` chỉ dùng cho phạm vi chung |
| `GET /api/admin/knowledge/{entryKey}` | `content.read` | Các phiên bản (nội dung, nguồn, người duyệt), cờ, số câu hỏi chat đã tạo ra mục này |
| `POST /api/admin/knowledge/{entryKey}/versions` `{ fromVersionId }` hoặc `{ content }` | `content.write` | Bản nháp mới. Đã có bản nháp: 409 |
| `PATCH /api/admin/knowledge-versions/{id}` `{ content }`, `GET …/compare?from=&to=` | `content.write` / `content.read` | Sửa nháp, so sánh |
| `POST /api/admin/knowledge-versions/{id}/approve` \| `publish` \| `archive` | như sản phẩm | Thu hồi gỡ khỏi truy xuất của chatbot; xóa cache `policies`, `catalog` và trang sản phẩm liên quan |
| `GET /api/admin/leads?status=&assignee=me\|unassigned\|<staffId>&source=&productKey=&createdFrom=&createdTo=&cursor=&limit=` | `lead.read` | Admin: mọi lead. Support: chỉ lead của mình; lọc theo người khác hoặc "chưa phân công" trả 403 |
| `GET /api/admin/leads/{id}` | `lead.read` | Chi tiết, ghi chú, lịch sử (từ AuditLog) |
| `PATCH /api/admin/leads/{id}` `{ action }` | `lead.update`; `assign` và `reopen` cần `lead.assign` | Xem bảng thao tác bên dưới |
| `POST /api/admin/leads/{id}/notes` `{ body }` | `lead.update` | Ghi chú nội bộ, chỉ thêm |
| `GET /api/admin/staff/assignable` | `lead.assign` | Người nhận phân công |
| `GET /api/admin/chat/unanswered?reason=missing_knowledge\|ambiguous\|tool_error&review=open\|dismissed\|faq_drafted` | `chat.review` | Câu hỏi đã che PII (che lại khi đọc), tối đa 500 ký tự |
| `POST /api/admin/chat/unanswered/{turnId}/faq` `{ scope, content }` | `chat.review` và `content.write` | Tạo FAQ **nháp**. Nội dung trùng câu trả lời của AI: 400. Đã xử lý: 409 |
| `POST /api/admin/chat/unanswered/{turnId}/dismiss` `{ note? }` | `chat.review` | Bỏ qua câu hỏi |
| `GET /api/admin/chat/usage?days=1..90` | `chat.usage` | Số lượt, phiên, token, độ trễ trung bình và p95, lỗi theo mã chuẩn hóa, loại câu trả lời, model và phiên bản prompt |
| `GET /api/admin/staff`, `POST /api/admin/staff` `{ staffId, email, displayName?, role }`, `PATCH /api/admin/staff/{id}` `{ role?, isActive?, displayName? }` | `staff.manage` | Không tự đổi vai trò hay tự khóa (403). Không gỡ Admin cuối cùng (409). Trùng id hoặc email: 409 |
| `GET /api/admin/audit?entityType=&entityId=&action=` | `audit.read` | Nhật ký thao tác (không chứa PII của khách) |
| `POST /api/admin/leads/{leadId}/anonymize` | `lead.anonymize` | Ẩn danh hóa theo yêu cầu khách: `{ anonymized: boolean }`. Không khôi phục được. |
| `GET /api/admin/analytics?days=1..90` | `analytics.read` | Tổng số từng sự kiện, theo sản phẩm, theo ngày. Ghi chú: purchase_click không phải doanh thu |

**Thao tác trên lead** (`PATCH /api/admin/leads/{id}`):

| `action` | Từ trạng thái | Kết quả |
|---|---|---|
| `assign` `{ assignedToId }` | khác `closed` | `new` thành `assigned`. `null` bỏ phân công (không được khi đã `contacted`) |
| `mark_contacted` | `assigned` | `contacted`, lưu người xác nhận và thời điểm. Đây là đường **duy nhất** để đặt trạng thái này |
| `close` `{ closeReason }` | khác `closed` | `closed`. `closeReason`: `resolved`, `no_response`, `not_interested`, `duplicate`, `spam` |
| `reopen` | `closed` | Trở lại `contacted`, `assigned` hoặc `new` theo dữ liệu đã có (không suy đoán) |

`AdminLead`:

```json
{
  "leadId": "…", "fullName": "…", "phone": "…", "email": null, "message": "…", "productKey": "muoi-xuyen-tieu",
  "source": "form", "status": "contacted",
  "assignedTo": { "staffId": "…", "label": "Lan" }, "contactedBy": { "staffId": "…", "label": "Lan" }, "contactedAt": "…",
  "closeReason": null, "closedAt": null, "consentAt": "…", "privacyVersion": "2026-11-16", "createdAt": "…", "updatedAt": "…"
}
```

Kết quả duyệt / xuất bản / thu hồi phiên bản sản phẩm:

```json
{ "revisionId": "…", "productKey": "muoi-xuyen-tieu", "revisionNumber": 2, "status": "published", "approvedAt": "…", "publishedAt": "…" }
```

Kết quả với phiên bản kiến thức:

```json
{ "versionId": "…", "entryKey": "faq-muoi-de-duoc-bao-lau-1a2b3c", "versionNumber": 1, "status": "draft" }
```

## Môi trường và dữ liệu thử

| `APP_ENV` | Mock commerce | Nhãn môi trường | Lập chỉ mục |
|---|---|---|---|
| `local`, `test` | Được phép (`COMMERCE_MODE=mock`) | Có | Chặn |
| `staging` | **Không.** Dùng dữ liệu thử thật (database và WooCommerce thử). | Có: banner và `x-app-env` | Chặn |
| `production` | **Không.** | Không | Cho phép |

- `APP_ENV` để trống trong bản build production được coi là `production`. Giá trị sai cũng bị coi là `production`.
- `COMMERCE_MODE=mock` ở staging hoặc production là cấu hình sai: offer trả `unavailable` (`not_configured`), không trả dữ liệu giả.
- Staging phải được bảo vệ truy cập ở tầng triển khai (Vercel Deployment Protection). Mã nguồn chưa tự chặn truy cập staging.
