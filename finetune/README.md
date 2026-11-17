# Fine-tuning (chưa dùng)

Đánh giá và kết luận: [docs/FINE_TUNING_ASSESSMENT.md](../docs/FINE_TUNING_ASSESSMENT.md). Hiện **không** fine-tune.

```bash
npm run ft -- build-seed                       # data/seed-v1: 8 hội thoại mẫu hư cấu, chỉ để kiểm tra công cụ
npm run ft -- validate finetune/data/seed-v1   # định dạng, PII, giá, nguồn, schema công cụ
npm run ft -- split finetune/data/seed-v1      # train / validation / test theo nhóm, chống gần trùng
npm run ft -- plan finetune/data/<v> --base-model <id> --price-per-1m <USD>
npm run ft -- build-reviewed --results evals/out/live-<thời điểm>/results.json --approved approved.json --version v1
npm run ft -- submit finetune/data/<v> --base-model <id> --confirm-paid-job   # TRẢ PHÍ; nhiều lớp chặn
npm run evals:compare -- --baseline <results.json> --candidate <results.json> --only-cases finetune/data/<v>/split.json
```

`approved.json` (do người duyệt soạn, không commit nếu có nội dung nhạy cảm):

```json
[{ "caseId": "pc-04-stock-unknown", "group": "gia_ton_kho", "reviewedBy": "Tên người duyệt", "reviewedAt": "2026-12-01", "editedAnswers": { "0": "Câu trả lời đã biên tập" } }]
```
