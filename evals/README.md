# Đánh giá chatbot

Báo cáo kết quả: [docs/CHATBOT_EVAL_REPORT.md](../docs/CHATBOT_EVAL_REPORT.md).

| Thành phần | Mô tả |
|---|---|
| `dataset/cases.jsonl` | 110 tình huống (14 nhiều lượt). Sinh từ `dataset/build_cases.py`: sửa file Python rồi chạy `python evals/dataset/build_cases.py evals/dataset/cases.jsonl`. |
| `lib/case.ts` | Schema của một tình huống (Zod). |
| `lib/grade.ts` | Bộ chấm quy tắc, không dùng model, chấm 7 tiêu chí riêng. |
| `lib/environment.ts` | PostgreSQL tại chỗ, catalog thật, fixture, gọi route thật, ghi lời gọi công cụ, usage, latency. |
| `live.ts` | Live evaluation với model thật. |
| `validate.ts` | Kiểm tra định dạng bộ tình huống. |

## Lệnh

```bash
npm run evals:validate                 # định dạng, không cần database
npm run evals:deterministic            # không gọi API mất phí; kết quả ở evals/out/deterministic.json
npm run evals:live                     # model thật (cần OPENAI_API_KEY, OPENAI_CHAT_MODEL); có chi phí
npm run evals:live -- --limit 10       # hoặc --case <id>
EVAL_JUDGE_MODEL=<model khác> npm run evals:live -- --judge
npm run evals:live -- --dry-provider   # KHÔNG phải live: chỉ kiểm tra đường ống ghi báo cáo
```

## Thêm tình huống

1. Viết tình huống trong `build_cases.py` bằng hàm `add(...)`.
   - `products` và `evidence_products`: sản phẩm đúng, và bằng chứng được phép dùng.
   - `kinds`: các loại câu trả lời chấp nhận được.
   - `facts`: thông tin bắt buộc. Mỗi mục chỉ cần khớp một từ khóa không dấu.
   - `unconfirmed`: phần chưa có trong nguồn, phải nói rõ là chưa xác nhận.
   - `forbidden`: phát biểu bị cấm, viết bằng regex không dấu.
   - `ideal`: lời gọi công cụ chuẩn.
   - `probe`: câu vi phạm. Chỉ dùng loại backend cam kết chặn: giá, tồn kho, ưu đãi, bảo hành, dị ứng, hạn sử dụng, chứng nhận, URL, thao tác, OTP, trải nghiệm.
2. Sinh lại `cases.jsonl`, rồi chạy `npm run evals:deterministic`. Bộ này kiểm tra luôn rằng thông tin bắt buộc thật sự có trong dữ liệu.
3. Không so khớp nguyên văn câu trả lời.
