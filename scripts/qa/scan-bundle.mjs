#!/usr/bin/env node
// Quét bundle trình duyệt (.next/static, sau `npm run build`) tìm secret, tên biến server, chỉ dẫn hệ thống và dữ liệu cá nhân.
//   npm run build && npm run qa:bundle
// Exit 1 nếu phát hiện; in tên file và mẫu khớp (không in giá trị secret).
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STATIC = path.join(ROOT, '.next', 'static');
for (const file of ['.env.local', '.env']) {
  try {
    process.loadEnvFile(path.join(ROOT, file));
  } catch {
    // không có file thì bỏ qua
  }
}

const PATTERNS = [
  ['tên biến secret phía server', /\b(OPENAI_API_KEY|GROQ_API_KEY|GEMINI_API_KEY|TELEGRAM_BOT_TOKEN|DATABASE_URL|DIRECT_URL|VISITOR_TOKEN_PEPPER|CRON_SECRET|WOOCOMMERCE_CONSUMER_(KEY|SECRET)|SUPABASE_SERVICE_ROLE|ADMIN_LOCAL_PREVIEW)\b/],
  ['khóa OpenAI', /\bsk-(proj-)?[A-Za-z0-9_-]{20,}/],
  ['khóa Google / Gemini', /AIza[0-9A-Za-z_-]{30,}|AQ\.[A-Za-z0-9_-]{30,}/],
  ['khóa Groq', /\bgsk_[A-Za-z0-9]{20,}/],
  ['khóa Supabase secret / service_role', /\bsb_secret_[A-Za-z0-9_-]{10,}|service_role/],
  ['khóa WooCommerce', /\b(ck|cs)_[a-f0-9]{30,}\b/],
  ['chuỗi kết nối PostgreSQL', /postgres(ql)?:\/\/[^\s"'`]+/],
  ['chỉ dẫn hệ thống của chatbot', /Bạn là trợ lý AI tư vấn sản phẩm của HWIN|hwin-chat-\d+\.\d+\.\d+/],
  ['số điện thoại Việt Nam', /(?<![\d.])(?:\+84|0)(?:3|5|7|8|9)\d{8}(?!\d)/],
];
// Giá trị secret thật đang có trong môi trường (nếu có): không được xuất hiện nguyên văn.
const secretValues = ['OPENAI_API_KEY', 'GROQ_API_KEY', 'GEMINI_API_KEY', 'TELEGRAM_BOT_TOKEN', 'VISITOR_TOKEN_PEPPER', 'CRON_SECRET', 'WOOCOMMERCE_CONSUMER_SECRET', 'WOOCOMMERCE_CONSUMER_KEY', 'DATABASE_URL', 'DIRECT_URL']
  .map((k) => [k, process.env[k]])
  .filter(([, v]) => v && v.length >= 12);

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(js|css|json|html|txt|map)$/.test(entry.name)) yield full;
  }
}

try {
  await stat(STATIC);
} catch {
  console.error('Chưa có .next/static: chạy `npm run build` trước.');
  process.exit(2);
}

const PUBLIC_PHONES = ['0968689785'];

let files = 0;
const findings = [];
for await (const file of walk(STATIC)) {
  files++;
  const text = await readFile(file, 'utf8');
  // Hotline CÔNG KHAI của HWIN (src/lib/site.ts, lấy từ trang Hỗ trợ chính thức) được phép có trong bundle;
  // mọi số điện thoại khác (ví dụ số của khách) vẫn bị chặn.
  const scanned = PUBLIC_PHONES.reduce((t, n) => t.replaceAll(n, ''), text);
  for (const [label, re] of PATTERNS) {
    const m = re.exec(label === 'số điện thoại Việt Nam' ? scanned : text);
    if (m) findings.push(`${path.relative(ROOT, file)}: ${label} ("${m[0].slice(0, 40)}")`);
  }
  for (const [name, value] of secretValues) if (text.includes(value)) findings.push(`${path.relative(ROOT, file)}: giá trị thật của ${name}`);
}
console.log(`Đã quét ${files} file trong .next/static; so với ${secretValues.length} giá trị secret có trong môi trường.`);
if (findings.length) {
  console.error(`PHÁT HIỆN ${findings.length} vấn đề:\n - ${findings.join('\n - ')}`);
  process.exit(1);
}
console.log('Không phát hiện secret, chuỗi kết nối, chỉ dẫn hệ thống hay số điện thoại trong bundle trình duyệt.');
