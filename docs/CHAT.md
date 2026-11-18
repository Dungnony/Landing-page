# CHAT: ĐIỀU PHỐI VÀ AN TOÀN

Phiên bản 0.1 (2026-11-17). Mã: `src/server/chat/*`, `src/server/ai/provider.ts`, `src/app/api/chat/*`.
Hợp đồng API: [API_CONTRACT.md](API_CONTRACT.md). Công cụ và bằng chứng: [KNOWLEDGE_PIPELINE.md](KNOWLEDGE_PIPELINE.md).
System prompt có phiên bản và hội thoại mẫu: [CONVERSATION_GUIDE.md](CONVERSATION_GUIDE.md).

## 1. Luồng một lượt

```
POST /api/chat (JSON, cookie hwin_chat)
 ├─ chống CSRF (JSON + Origin), kiểm tra body (strict), tính năng chat đã cấu hình
 ├─ xác minh quyền sở hữu phiên: HMAC(cookie) phải khớp ĐÚNG sessionId
 ├─ idempotency: (sessionId, clientMessageId)
 │    ├─ đã COMPLETED  -> trả lại response đã lưu (không gọi AI), kiểm tra lại thu hồi, làm mới thẻ giá
 │    ├─ đang PROCESSING -> 409 + Retry-After
 │    └─ cùng id, khác nội dung -> 409
 ├─ hạn mức: tin nhắn/phiên/giờ, tin nhắn/IP/giờ, token/phiên/ngày
 ├─ nhận lượt -> PROCESSING (thao tác ngắn, không giữ transaction)
 ├─ ngữ cảnh: trang đang xem (đã kiểm tra), memory phiên, lịch sử gần (đã lọc nội dung thu hồi)
 ├─ vòng model <-> 5 công cụ chỉ đọc (giới hạn vòng, lần gọi, token, thời gian)
 ├─ kiểm tra output: schema (sửa tối đa N lần, rồi dự phòng), đối chiếu nguồn / giá / tồn kho / URL / hành động
 ├─ kiểm tra lại nguồn chưa bị thu hồi; dựng thẻ sản phẩm (catalog) và thẻ giá (commerce adapter)
 └─ lưu COMPLETED + response + memory + thống kê (một transaction ngắn); trả JSON hoàn chỉnh
```

- **Không stream:** response chỉ trả sau khi đã kiểm tra xong.
- **Không cache:** response chat luôn `private, no-store`.

## 2. Phiên ẩn danh

- `POST /api/chat/sessions` tạo phiên, không cần đăng nhập. Token 256 bit ngẫu nhiên được đặt vào cookie `hwin_chat` với `HttpOnly; SameSite=Strict; Path=/api; Max-Age=86400`. Cookie có thêm `Secure` khi chạy HTTPS (luôn có ở staging/production).
- **Body không chứa token.** Database chỉ lưu `HMAC-SHA256(VISITOR_TOKEN_PEPPER, token)`.
- **Mọi request chat và lead gắn phiên** đều phải có cookie khớp đúng `sessionId`. Biết `sessionId` mà không có cookie thì nhận 401.
- **Chống CSRF:**
  - cookie `SameSite=Strict`;
  - request ghi phải là `application/json`;
  - header `Origin`, nếu có, phải trùng site (`APP_URL` hoặc origin của request).

## 3. Request

- Body là strict object: chỉ gồm `sessionId`, `clientMessageId`, `message`, `pageContext`. Trường lạ (`system`, `history`, `toolResults`, `role`...) trả 400. Client **không** gửi được system/developer prompt, kết quả công cụ hay lịch sử.
- **Lịch sử chính thức do server nạp từ database**, trong ngân sách `CHAT_HISTORY_CHARS`. Câu trả lời cũ dựa trên nguồn đã thu hồi được thay bằng ghi chú.
- **`pageContext` được kiểm tra với database:**
  - sản phẩm không công khai thì bị bỏ qua;
  - danh mục chưa xuất bản thì bị bỏ qua;
  - danh mục mâu thuẫn với sản phẩm thì lấy danh mục của sản phẩm.
- Tin nhắn được che PII (email, số điện thoại, dãy số dài) **trước** khi lưu và gửi cho model.

## 4. Ngữ cảnh và memory

Server gửi cho model một mục `developer` (do server dựng) gồm:
- `PAGE_PRODUCT`, `PAGE_CATEGORY`;
- `CURRENT_PRODUCT`, `RECENT_PRODUCTS` (tối đa 5, chỉ sản phẩm còn công khai);
- `CUSTOMER_NEEDS`, `CUSTOMER_PREFERENCES`, `CUSTOMER_BUDGET_MAX_VND`.

Ghi chú này ghi rõ "không phải bằng chứng cho giá/tồn kho".

**Memory chỉ lưu điều khách nói rõ** (`src/server/chat/memory.ts`):
- Mỗi nhu cầu hay sở thích phải kèm trích dẫn có trong chính tin nhắn của khách. Không có thì bị bỏ.
- Ngân sách phải đọc được từ câu khách nói ("tầm 300k" thành 300000). Số model tự đưa ra mà không khớp câu khách nói thì bị bỏ.
- Không lưu chủ đề nhạy cảm (sức khỏe, tôn giáo, chính trị, dân tộc...) và thông tin liên hệ. Khách vẫn được trả lời trong lượt đó.
- Sản phẩm đang nói đến và sản phẩm vừa nhắc chỉ được cập nhật bằng `productKey` đã kiểm tra.

**Xác định sản phẩm** (chỉ dẫn cho model, server kiểm tra `productKey`):
1. tên sản phẩm khách nói rõ;
2. "món này" trên trang chi tiết thì dùng `PAGE_PRODUCT`;
3. không xác định được thì trả `kind: "clarify"` và hỏi lại.

## 5. Giới hạn (cấu hình được, có mặc định)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `CHAT_MAX_TOOL_ROUNDS` | 4 | Số vòng model → công cụ. Hết vòng thì gọi model với `tool_choice: none` để buộc trả lời. |
| `CHAT_MAX_TOOL_CALLS` | 8 | Tổng lần gọi công cụ mỗi lượt. Vượt thì công cụ trả lỗi "hết lượt" cho model. |
| `CHAT_MAX_OUTPUT_TOKENS` | 1200 | `max_output_tokens` mỗi lần gọi model. |
| `CHAT_TIMEOUT_MS` | 25000 | Tổng thời gian một lượt (hủy request bằng AbortSignal). |
| `CHAT_REPAIR_ATTEMPTS` | 1 | Số lần yêu cầu model sửa output sai schema. |
| `CHAT_SESSION_DAILY_TOKENS` | 100000 | Ngân sách token mỗi phiên mỗi ngày. |
| `CHAT_HISTORY_CHARS` | 6000 | Độ dài lịch sử đưa vào ngữ cảnh. |

Hạn mức cố định: 30 tin nhắn/phiên/giờ, 60 tin nhắn/IP/giờ, 20 phiên/IP/giờ.

- **Không tự thử lại:** SDK đặt `maxRetries: 0`. Lỗi thì lượt chuyển `FAILED`, khách gửi lại cùng `clientMessageId` để thử.
- **Không đổi model:** model lấy từ `OPENAI_CHAT_MODEL`, không có model dự phòng.
- `maxDuration` của route là 60 giây, là giới hạn cứng của nền tảng.

## 5b. Nhà cung cấp model (`AI_PROVIDER`)

| `AI_PROVIDER` | Biến cần | Ghi chú |
|---|---|---|
| `openai` (mặc định) | `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL` | Responses API, `store: false`, structured output `json_schema` strict. |
| `groq` | `GROQ_API_KEY`, `GROQ_CHAT_MODEL` | Gói miễn phí: 8.000 token/phút mỗi model. Dùng `openai/gpt-oss-120b` (20b hay bỏ bước lấy bằng chứng khi thử thật). Đặt `CHAT_TIMEOUT_MS=55000`. |
| `gemini` | `GEMINI_API_KEY`, `GEMINI_CHAT_MODEL` | `src/server/ai/gemini.ts`: lớp tương thích OpenAI của Gemini CHỈ có Chat Completions, adapter chuyển Responses ↔ Chat Completions, giữ `extra_content` (thought_signature Gemini 3) khi gửi lại lệnh gọi công cụ, hai bước tra cứu / định dạng như Groq, `response_format` json_schema strict ở bước định dạng. Dùng chỉ dẫn đầy đủ (kèm hội thoại mẫu). 429/503 (quá tải): chờ 2 giây, gọi lại một lần. Gói miễn phí: Google có thể dùng nội dung để cải thiện dịch vụ — không dùng cho khách thật. Đo 2026-11-17: phần lớn model báo 503 quá tải; `gemini-3.1-flash-lite` 13–31 giây/lượt, có lượt quá 55 giây. |

**Chế độ Groq (provider.ts):**
- Chỉ dẫn cốt lõi, không kèm hội thoại mẫu (`buildCorePrompt`, phiên bản `…+core`), `reasoning.effort: low`, không gửi `store`.
- Hai bước trong một lượt gọi provider: (1) tra cứu có công cụ, chỉ dẫn bỏ mục "ĐỊNH DẠNG OUTPUT" (gpt-oss thấy yêu cầu JSON sẽ "gọi công cụ json" → HTTP 400) và trả lời nháp bằng văn bản; (2) định dạng KHÔNG có công cụ, `json_schema` strict. Output vẫn qua `ModelOutputSchema` + grounding.
- Tham số công cụ có thể null không bắt buộc khi gửi (Groq kiểm `required` và trả 400); thiếu thì provider điền `null`. Server vẫn kiểm Zod.
- **Ngoại lệ có chủ đích với quy tắc "không tự retry":** chỉ Groq; HTTP 429 → chờ đúng thời gian Groq báo (≤ 25 giây) rồi gọi lại một lần; HTTP 400 "Failed to parse tool call arguments" → gọi lại một lần. Vẫn trong thời hạn lượt chat. OpenAI không thử lại. Lý do: một lượt đủ (tìm → bằng chứng → định dạng) cần ~9–11 nghìn token, vượt 8.000 token/phút của gói miễn phí.
- `GROQ_FORMAT_MODEL` (tùy chọn, mặc định tắt): model cho bước định dạng. Thử 2026-11-18 với `openai/gpt-oss-20b`: câu trả lời kém hơn (bỏ mất thông tin bảo quản có nguồn) nên KHÔNG khuyến nghị bật.
- Đo thật (2026-11-17, gpt-oss-120b, một người dùng, mỗi câu cách ~1 phút): 13–22 giây/lượt, 5,5–11 nghìn token/lượt. Nhiều người hỏi cùng lúc sẽ gặp 429 / lỗi "tạm thời không phản hồi". Demo đông người hoặc chạy thật: nâng gói Groq (Dev Tier) hoặc dùng OpenAI.

Không tự chuyển nhà cung cấp khi lỗi. Đổi nhà cung cấp/model = đổi biến môi trường; rollback bằng cách đặt lại giá trị cũ.

## 6. Output và kiểm tra

Model trả JSON theo schema strict (`src/server/chat/output.ts`):
- `kind`, `answer`, `focusProductKey`, `mentionedProductKeys`, `citedEvidenceIds`;
- `productCardKeys`, `offerProductKeys`, `suggestedActions`, `memory`.

**Model không trả URL, giá hay thẻ.** Server kiểm tra (`src/server/chat/grounding.ts`):

| Kiểm tra | Xử lý khi không đạt |
|---|---|
| `evidenceId` phải do công cụ trả về trong lượt này | Bỏ. `kind: answer` mà không còn bằng chứng nào thì chuyển `insufficient_data`. |
| `productKey` phải có trong ngữ cảnh đã kiểm tra | Bỏ khỏi thẻ, hành động, memory |
| Câu có số tiền phải khớp `price` / `regularPrice` từ `get_current_offer` của lượt này | Bỏ câu; thêm "Giá hiện hành xem ở thẻ giá bên dưới" và hiện thẻ giá |
| Câu "còn hàng" / "hết hàng" phải khớp `stockStatus` | Bỏ câu (`unknown` không bao giờ thành "còn hàng") |
| Câu "giảm giá / khuyến mãi" cần `onSale = true` | Bỏ câu |
| Câu chứa URL | Bỏ câu (link nguồn và link mua do server dựng) |
| Câu tự nhận đã lưu / đặt hàng / chuyển nhân viên; câu hỏi OTP, mật khẩu, số thẻ; câu tự nhận trải nghiệm | Bỏ câu |
| Khẳng định dị ứng, bảo hành, chứng nhận, hạn sử dụng | Chỉ giữ khi cụm đó có nguyên văn trong bằng chứng đã trích dẫn |
| Câu chào ngắn ở đầu, khi không phải lượt đầu | Bỏ câu |
| Thẻ giá chỉ cho sản phẩm đã tra giá trong lượt | Bỏ |
| `suggestedActions`: chỉ `open_lead_form` và `open_product` với `productKey` hợp lệ | Bỏ hành động sai. `handoff` và `insufficient_data` luôn có `open_lead_form`. |
| Nguồn bị thu hồi trong lúc gọi AI (kiểm tra lại ngay trước khi trả) | Thay bằng câu trả lời dự phòng, bỏ nguồn và thẻ giá |

**Giới hạn của các kiểm tra này:**
- Nguồn hợp lệ về ID **không** chứng minh câu trả lời đúng nghĩa với nguồn.
- Kiểm tra schema và các quy tắc trên **không** loại bỏ được mọi hallucination; chúng chỉ chặn các lỗi có thể nhận diện máy móc (giá, tồn kho, khuyến mãi, URL, ID).
- Nội dung diễn giải sai nguồn vẫn có thể lọt qua. Cần chạy `npm run evals:live` và đọc lại câu trả lời thật.

**Lỗi:**

| Tình huống | Kết quả |
|---|---|
| Model từ chối (refusal) | `kind: out_of_scope` |
| Output sai schema sau N lần sửa | `kind: insufficient_data` (câu dự phòng) |
| Công cụ lỗi / đối số sai | Lỗi được trả cho model để xử lý tiếp |
| Hết thời gian | 502 `UPSTREAM_ERROR`, lượt `FAILED`, gửi lại được |
| Lỗi phía OpenAI | 502 `UPSTREAM_ERROR`, lượt `FAILED`, gửi lại được |

## 7. Thao tác ghi

- AI **không** tạo lead, không đặt hàng, không chuyển nhân viên: không có công cụ nào để làm việc đó.
- `open_lead_form` chỉ là gợi ý mở form. Lead chỉ được lưu qua `POST /api/leads` (có `consent: true`, cookie đúng phiên nếu gắn `sessionId`).
- Giao diện chỉ báo "đã gửi" khi API trả 201.

## 8. Theo dõi sử dụng

- `ChatTurn` lưu `promptVersion`, `model`, `inputTokens`, `outputTokens`, `latencyMs`, `modelCalls`, `toolCalls`, `errorCode`.
- Mỗi lượt ghi một dòng log JSON `{"event":"chat.turn", requestId, turnId, status, kind, model, latencyMs, tokens, modelCalls, toolCalls, notes}`. **Không có nội dung hội thoại**; `notes` chỉ là mã sửa đổi (ví dụ `unverified_price_removed`).
- OpenAI được gọi với `store: false`.

## 9. Kiểm thử

- `tests/db/chat-api.test.ts` (28 test): route thật + PostgreSQL thật + provider giả có kịch bản. Bao phủ: cookie, quyền sở hữu, CSRF, request strict, lịch sử từ database, `pageContext`, trả lời có nguồn, kiểm tra giá/tồn kho/khuyến mãi/URL, thẻ giá, handoff và lead, gửi trùng (đã xong / đang xử lý / khác nội dung), giới hạn vòng và lần gọi, timeout, lỗi provider, refusal, output sai schema, công cụ lỗi, nguồn thu hồi giữa chừng, ngân sách token, memory.
- `tests/openai-provider.test.ts` (5 test): adapter với SDK OpenAI thật và `fetch` giả. Kiểm tra request gửi đi và cách đọc kết quả.
- **Chưa kiểm tra:** gọi OpenAI thật với model thật (chưa có khóa). Chất lượng câu trả lời thật cần `npm run evals:live`.
