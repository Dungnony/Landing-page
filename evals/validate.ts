/** Kiểm tra định dạng bộ tình huống đánh giá (không gọi chatbot, không cần database). */
import path from 'node:path';
import { loadCases } from './lib/case';

const cases = loadCases(path.resolve(import.meta.dirname, 'dataset/cases.jsonl'));
const by = Object.groupBy(cases, (c) => c.category);
console.log(`Bộ tình huống hợp lệ: ${cases.length} tình huống, ${cases.filter((c) => c.turns.length > 1).length} hội thoại nhiều lượt.`);
for (const [k, v] of Object.entries(by)) console.log(`  ${k}: ${v?.length}`);
