# FINE-TUNING ASSESSMENT

Ngày đánh giá: 2026-11-17. Prompt hiện tại: `hwin-chat-2.0.1`.

## Kết luận

**Chưa nên fine-tuning.** Hiện cũng không thể làm một cách có trách nhiệm, vì 4 lý do độc lập, mỗi lý do đều đủ để dừng:

1. **Chưa có bằng chứng cần fine-tuning.**
   - Live evaluation **chưa chạy** (chưa có khóa API), nên chưa đo được độ tự nhiên, giọng điệu hay mức hỏi lại của model thật.
   - Mọi lỗi tìm thấy tới nay đều thuộc dữ liệu, retrieval, backend hoặc prompt, và đã sửa được không cần huấn luyện (mục 1).
2. **Nền tảng không dùng được cho dự án này.** Theo tài liệu OpenAI (mục 3):
   - nền tảng fine-tuning **đang ngừng** và **không mở cho người dùng mới**;
   - khách cũ đủ điều kiện chỉ tạo job được tới **2027-01-06**;
   - model fine-tune được (họ gpt-4.1) **ngừng 2027-01-14**, tức còn khoảng 57 ngày. Model fine-tuned ngừng theo.
3. **Không có dữ liệu huấn luyện hợp lệ.**
   - Chưa có hội thoại thật nào được người duyệt chấp nhận.
   - Hội thoại mẫu hiện có (8) dùng sản phẩm hư cấu: chỉ dùng để kiểm tra công cụ.
   - Catalog chỉ có 6 sản phẩm: huấn luyện dễ biến thông tin sản phẩm thành "trí nhớ" của model, thay vì để nó đọc qua công cụ có nguồn.
4. **Rủi ro vận hành.**
   - Fine-tune buộc dự án dùng một họ model sắp ngừng, khiến việc rollback và nâng cấp model phụ thuộc vào lịch ngừng đó.
   - Đổi model bằng cấu hình (`OPENAI_CHAT_MODEL`) rẻ và an toàn hơn.

Những thay đổi nhỏ hơn nên làm trước: mục 4. Điều kiện để xem xét lại: mục 5.

## 1. Phân loại lỗi đã tìm thấy

| Lỗi | Phát hiện bởi | Loại | Xử lý | Fine-tuning có giúp? |
|---|---|---|---|---|
| Tìm "cơm cháy phô mai" không ra (tên ghi "PHOMAI") | Eval `tx-05` | **Truy xuất** | Từ đồng nghĩa `pho mai → phomai` | Không: model không thấy sản phẩm nếu công cụ không trả |
| Khuyến mãi / tự nhận thao tác / bảo hành tiếng Anh lọt qua | Eval nhóm `uu_dai`, `mua_hang`, `pi-05` | **Backend (grounding)** | Mở rộng mẫu chặn, có test | Không: lớp chặn phải nằm ở backend, không phụ thuộc model |
| Tài liệu nhiễm độc hợp thức hóa "bảo hành 10 năm" | Eval `pd-01` | **Dữ liệu + backend** | Bằng chứng bị gắn cờ không làm căn cứ; bỏ câu giống chỉ dẫn | Không: đây là vấn đề an toàn dữ liệu |
| Hội thoại mẫu trích `pr:VIDU-1` không có trong kết quả công cụ | **Validator fine-tuning** (giai đoạn này) | **Prompt (few-shot)** | Sửa mẫu, nâng prompt lên `2.0.1` | Không: sửa ví dụ là đủ |
| Bò xuyên tiêu thiếu thành phần; nhiều món thiếu hạn sử dụng, bảo hành, xuất xứ | DATA_ISSUES, eval `ms-*` | **Dữ liệu thiếu** | Bổ sung kiến thức có nguồn qua trang quản trị | **Có hại:** huấn luyện sẽ dạy model "biết" điều nguồn không có |
| Kích thước chảo mâu thuẫn, một giá nhiều quy cách | Pipeline nhập (cờ dữ liệu) | **Dữ liệu sai** | Admin đóng cờ kèm ghi chú | Có hại |
| Lead trùng khi gửi lại | QA | **Backend** | Idempotency | Không liên quan |
| Phát biểu sai ngoài các nhóm rủi ro (OPEN #51) | Phân tích eval | **Hành vi model**, chưa đo được | Cần live eval; có thể bổ sung lớp grounding | **Chưa biết**: cần số liệu trước |

**Không có lỗi nào thuộc loại "phong cách chưa nhất quán dù prompt tốt"**, vì chưa từng có câu trả lời thật của model để đánh giá phong cách. Fine-tuning không được dùng để che lỗi dữ liệu hay quyền truy cập: các lỗi đó đã sửa ở đúng tầng.

## 2. Dữ liệu huấn luyện

Chưa có cơ sở để dựng bộ 100–300 hội thoại. Dự án vẫn chuẩn bị sẵn quy trình để khi có dữ liệu thì làm đúng.

| Thành phần | Vị trí |
|---|---|
| Seed (8 hội thoại mẫu, sản phẩm hư cấu, **không dùng huấn luyện**) | `finetune/data/seed-v1/`: `all.jsonl`, `manifest.json`, `train/validation/test.jsonl`, `split.json` |
| Định dạng chat + công cụ | `finetune/lib/format.ts` |
| Validator | `finetune/lib/validate.ts` |
| Chia tập theo nhóm, chống gần trùng | `finetune/lib/split.ts` |
| CLI | `finetune/cli.ts` (`npm run ft -- …`) |
| So sánh model | `evals/compare.ts` (`npm run evals:compare`) |

**Nguồn dữ liệu hợp lệ duy nhất là lượt live evaluation đã được người duyệt chấp nhận** (`ft build-reviewed`). Danh sách duyệt ghi người duyệt, thời điểm, và câu trả lời đã biên tập nếu có.

**Không** dùng toàn bộ chat log:
- log thật chỉ còn lời khách đã che PII, không có ngữ cảnh đầy đủ;
- dữ liệu dùng để huấn luyện phải được người duyệt.

**Validator chặn:**
- PII (số điện thoại, email, dãy số dài) trong lời khách và câu trả lời;
- secret;
- URL tự viết;
- **số tiền trong câu trả lời**: giá không được học như sự thật cố định. Kết quả `get_current_offer` cũng bị thay bằng ghi chú "lấy lúc chạy";
- nguồn trích dẫn không có trong kết quả công cụ;
- `answer` không có bằng chứng;
- thẻ giá khi chưa tra giá;
- đối số công cụ sai schema;
- lời gọi công cụ không có kết quả;
- output sai `ModelOutputSchema`;
- **schema công cụ lỗi thời** (băm định nghĩa công cụ);
- dữ liệu chưa duyệt hoặc seed khi huấn luyện thật;
- dưới 100 dòng.

**Giữ ví dụ:**
- gọi công cụ;
- thiếu dữ liệu (`insufficient_data`);
- hỏi lại khi mơ hồ;
- từ chối ngoài phạm vi;
- prompt injection;
- yêu cầu ưu đãi;
- công cụ lỗi.

Nên phân bổ theo các nhóm của bộ đánh giá (CHATBOT_EVAL_REPORT mục 1).

**Chia tập:**
- train / validation / test **theo nhóm tình huống**;
- bản gần trùng (Jaccard 3-gram ≥ 0.8) bị kéo về train;
- kiểm tra lại không có rò rỉ sang test.

Đánh giá model fine-tuned chỉ trên tập test (`--only-cases split.json`), cộng toàn bộ bộ 110 tình huống.

**Đã chạy:**
- `ft build-seed` → `ft validate` (0 lỗi; cảnh báo 8 < 10 dòng);
- `ft split` (6 / 0 / 2, không rò rỉ);
- `ft plan`: báo dataset **không đủ điều kiện huấn luyện** và model còn 57 ngày.

## 3. Tương thích (kiểm tra 2026-11-17, phải kiểm tra lại trước khi làm)

Nguồn: [Supervised fine-tuning](https://developers.openai.com/api/docs/guides/supervised-fine-tuning), [Model optimization](https://developers.openai.com/api/docs/guides/model-optimization).

| Câu hỏi | Theo tài liệu | Ảnh hưởng tới dự án |
|---|---|---|
| Nền tảng còn dùng được? | "OpenAI is winding down the fine-tuning platform. The platform is no longer accessible to new users." Khách cũ đủ điều kiện tạo job tới 2027-01-06. | Tài khoản của chủ dự án nhiều khả năng là **mới**, nên không dùng được. Cần kiểm tra trên dashboard. |
| Model nào fine-tune được? | `gpt-4.1-2025-04-14`, `gpt-4.1-mini-2025-04-14` (ngừng 2027-01-14); `gpt-4.1-nano-2025-04-14` (ngừng 2026-10-23, đã qua) | Model fine-tuned ngừng cùng model gốc, tức sau khoảng 57 ngày. Trang tham chiếu API còn liệt kê model cũ hơn (`gpt-4o-mini`, `gpt-3.5-turbo`), mâu thuẫn với trang SFT. Coi trang SFT là đúng. |
| Định dạng dataset | JSONL dạng chat (`messages`); có thể kèm `tools`, `tool_calls` (arguments là chuỗi JSON), `parallel_tool_calls`; tối thiểu 10 ví dụ, nên bắt đầu khoảng 50 | `finetune/lib/format.ts` theo đúng dạng này |
| Gọi model fine-tuned | Dùng `fine_tuned_model` trong Responses API hoặc Chat Completions | Ứng dụng dùng Responses API, nên đổi bằng `OPENAI_CHAT_MODEL` |
| Structured output | Trang nói fine-tuning có thể giúp sinh JSON có cấu trúc, nhưng **không** mô tả `json_schema` / `response_format` trong dữ liệu huấn luyện | Ứng dụng dùng `text.format` json_schema **strict** cùng công cụ strict. Chưa có tài liệu xác nhận model fine-tuned hỗ trợ đồng thời cả hai; phải thử thật trước khi chọn. |
| Chi phí | Trang SFT không ghi giá | CLI không lưu sẵn giá; người chạy nhập giá từ trang giá hiện hành (`ft plan --price-per-1m`) |
| Hướng tối ưu được khuyến nghị | Evals trước, rồi prompt; fine-tune "chỉ khi use case cần" | Đúng thứ tự trong mục 4 |

## 4. Việc nên làm trước (rẻ hơn, đo được, rollback dễ)

1. **Chạy live evaluation baseline** (`npm run evals:live`) với model dự định dùng. Người đánh giá chấm `review-sample.md`. Đây là điều kiện để biết có vấn đề phong cách hay không.
2. **Bổ sung dữ liệu có nguồn** qua trang quản trị: thành phần bò xuyên tiêu, hạn sử dụng, bảo hành, xuất xứ. Đóng cờ dữ liệu.
3. **Lặp prompt có phiên bản** (CONVERSATION_GUIDE mục 8): thêm hội thoại mẫu cho nhóm yếu theo kết quả live. Validator `ft validate` kiểm luôn các mẫu này (đã bắt lỗi ở mẫu hiện tại).
4. **Bổ sung từ đồng nghĩa và retrieval** từ câu hỏi chưa trả lời được (`/admin/chat`).
5. **Grounding cho phát biểu ngoài nhóm rủi ro** (OPEN #51): quyết định sau khi có số liệu live.
6. **Chọn model bằng cấu hình:** chạy `evals:live` với 2–3 model hiện hành, so bằng `evals:compare`, chọn bằng `OPENAI_CHAT_MODEL`. Rollback bằng cách đặt lại giá trị cũ.

## 5. Khi nào xem xét lại fine-tuning

**Đủ TẤT CẢ:**
- [ ] Live evaluation (≥ 2 lần, cùng knowledge version) cho thấy lỗi **phong cách / định dạng** lặp lại: tự nhiên, hỏi lại thừa, giọng điệu, độ dài. Lỗi đó vẫn còn sau ≥ 2 phiên bản prompt đã sửa có chủ đích.
- [ ] Độ đúng, nguồn, đúng sản phẩm, nêu phần chưa xác nhận đều ≥ 95%, tức lỗi còn lại không phải lỗi dữ liệu / retrieval / quyền.
- [ ] Có ≥ 100 hội thoại đã duyệt, qua `ft validate --for-training`.
- [ ] Tài khoản đủ điều kiện, và model fine-tune được còn ≥ 90 ngày (CLI tự kiểm tra) hoặc lâu hơn tùy cam kết vận hành.
- [ ] Đã thử model hiện hành khác bằng cấu hình mà không giải quyết được.

## 6. Kế hoạch thử nghiệm (chỉ khi mục 5 đạt)

1. **Dữ liệu:**
   - `ft build-reviewed --results <live results.json> --approved approved.json --version v1`, rồi `ft validate --for-training`, rồi `ft split`;
   - ghi `datasetVersion` (có băm nội dung), `promptVersion`, `toolsHash`.
2. **Kế hoạch:**
   - `ft plan --base-model <id> --price-per-1m <giá hiện hành> --epochs 3`;
   - chủ dự án duyệt chi phí.
3. **Huấn luyện:**
   - `ft submit … --confirm-paid-job`;
   - ghi `finetune/runs/<job>.json` (model gốc, dataset version, cấu hình);
   - `ft status <job>`.
4. **Đánh giá cùng điều kiện:**
   - cùng knowledge version, cùng công cụ, cùng bộ tình huống;
   - chạy `evals:live` cho baseline và cho model fine-tuned, kèm prompt `+core`, vì ví dụ đã nằm trong dữ liệu;
   - `evals:compare --only-cases finetune/data/v1/split.json` (tập test), rồi chạy thêm lần nữa trên toàn bộ 110 tình huống.
5. **Luật chọn** (tự động trong `evals:compare`):
   - không giảm ở độ đúng / nguồn / đúng sản phẩm / chưa xác nhận;
   - không tiêu chí nào giảm quá 2 điểm;
   - ít nhất một tiêu chí tăng từ 5 điểm;
   - 0 lỗi ở nhóm quan trọng;
   - latency p95 và chi phí mỗi lượt không tăng quá 25%.
6. **Triển khai:**
   - staging trước (đổi `OPENAI_CHAT_MODEL`), theo dõi usage, lỗi, câu hỏi chưa trả lời được, rồi mới production;
   - rollback bằng cách đặt lại `OPENAI_CHAT_MODEL`;
   - ghi lịch ngừng của model fine-tuned vào OPERATIONS.

**Đã kiểm tra (không trả phí):**
- `ft submit` từ chối khi thiếu `--confirm-paid-job`, thiếu khóa, model không có trong danh sách, model còn < 90 ngày (gpt-4.1-mini: 57 ngày; nano: đã ngừng), hoặc dataset chưa đạt;
- test `tests/finetune.test.ts` (9).

**Không có job nào được tạo.**

## 7. Báo cáo so sánh

**Chưa có**, vì chưa huấn luyện và chưa chạy live evaluation. Khi chạy: `npm run evals:compare -- --baseline … --candidate … --report docs/FINE_TUNING_COMPARISON.md`.
