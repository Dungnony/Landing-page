#!/usr/bin/env node
// Kiểm tra cấu hình một môi trường TRƯỚC khi triển khai. KHÔNG in giá trị biến (chỉ tên biến và vấn đề).
//
//   node scripts/release/check-env.mjs --target staging --env-file .env.staging
//   node scripts/release/check-env.mjs --target production --env-file .env.production --compare .env.staging
//
// File env lấy từ dashboard (Vercel: `vercel env pull .env.staging --environment=preview`), để ngoài git (.gitignore có .env*).
// --compare: kiểm tra hai môi trường KHÔNG dùng chung database / project Supabase / secret.
// Exit 1 nếu có lỗi chặn; cảnh báo không chặn.
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const target = arg('--target');
if (!['staging', 'production'].includes(target)) {
  console.error('Dùng: --target staging|production [--env-file <file>] [--compare <file khác>]');
  process.exit(2);
}

function parseEnvFile(file) {
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}
const env = arg('--env-file') ? parseEnvFile(arg('--env-file')) : { ...process.env };
const errors = [];
const warnings = [];
const has = (k) => typeof env[k] === 'string' && env[k].trim() !== '';
const url = (k) => {
  try {
    return new URL(env[k]);
  } catch {
    return null;
  }
};

// Môi trường
if (env.APP_ENV !== target) errors.push(`APP_ENV phải là "${target}"`);
const app = url('APP_URL');
if (!app || app.protocol !== 'https:') errors.push('APP_URL phải là URL https của domain thật (canonical, Origin, sitemap)');
else if (target === 'production' && /vercel\.app$/.test(app.hostname)) warnings.push('APP_URL production đang là *.vercel.app; nên dùng domain chính thức');

// Supabase Auth (công khai)
const sb = url('NEXT_PUBLIC_SUPABASE_URL');
if (!sb || sb.protocol !== 'https:' || !/\.supabase\.co$/.test(sb.hostname)) errors.push('NEXT_PUBLIC_SUPABASE_URL phải là https://<project-ref>.supabase.co');
if (!has('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY')) errors.push('Thiếu NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
else if (!env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_')) errors.push('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY phải là khóa publishable (sb_publishable_…), không phải secret / service_role');
for (const [k, v] of Object.entries(env)) {
  if (k.startsWith('NEXT_PUBLIC_') && /sb_secret_|service_role|sk-|postgres(ql)?:\/\//.test(v)) errors.push(`${k} (công khai, vào bundle trình duyệt) chứa giá trị giống secret`);
}
if (Object.keys(env).some((k) => /SERVICE_ROLE/.test(k))) errors.push('Không đặt khóa service_role trong môi trường ứng dụng (ứng dụng không dùng)');

// Database runtime: Supavisor transaction mode, role hwin_app
const db = url('DATABASE_URL');
if (!db || !/^postgres(ql)?:$/.test(db.protocol)) errors.push('DATABASE_URL phải là chuỗi kết nối PostgreSQL');
else {
  if (db.port !== '6543') errors.push('DATABASE_URL phải dùng Supavisor transaction mode (cổng 6543) cho serverless');
  if (!decodeURIComponent(db.username).startsWith('hwin_app.')) errors.push('DATABASE_URL phải đăng nhập bằng role hwin_app.<project-ref> (quyền tối thiểu), không phải postgres');
  const ref = decodeURIComponent(db.username).split('.')[1];
  if (sb && ref && !sb.hostname.startsWith(`${ref}.`)) errors.push('DATABASE_URL và NEXT_PUBLIC_SUPABASE_URL thuộc hai project Supabase khác nhau');
}
if (has('DIRECT_URL')) warnings.push('DIRECT_URL (role postgres) không cần ở runtime; chỉ đặt ở nơi chạy migration');

// Secret phía server
if (!has('VISITOR_TOKEN_PEPPER') || env.VISITOR_TOKEN_PEPPER.length < 32) errors.push('VISITOR_TOKEN_PEPPER phải có, dài ≥ 32 ký tự');
if (!has('CRON_SECRET') || env.CRON_SECRET.length < 32) errors.push('CRON_SECRET phải có, dài ≥ 32 ký tự (tác vụ dọn dữ liệu)');
if (has('ADMIN_LOCAL_PREVIEW')) errors.push('ADMIN_LOCAL_PREVIEW chỉ dùng trên máy phát triển; xóa khỏi môi trường này');

// Tính năng tùy chọn (có fallback)
const mode = env.COMMERCE_MODE ?? 'disabled';
if (mode === 'mock') errors.push('COMMERCE_MODE=mock không được phép ở staging / production');
else if (mode === 'woocommerce') {
  const wc = url('WOOCOMMERCE_URL');
  if (!wc || wc.protocol !== 'https:') errors.push('WOOCOMMERCE_URL phải là https');
  if (!has('WOOCOMMERCE_CONSUMER_KEY') || !has('WOOCOMMERCE_CONSUMER_SECRET')) errors.push('Thiếu khóa WooCommerce (quyền Read)');
} else if (mode === 'disabled') warnings.push('COMMERCE_MODE=disabled: trang hiện "Xem giá và mua tại HWIN" thay cho giá (fallback hợp lệ)');
else errors.push('COMMERCE_MODE phải là disabled hoặc woocommerce');
const aiProvider = env.AI_PROVIDER || 'openai';
const PREFIX = { openai: 'OPENAI', groq: 'GROQ', gemini: 'GEMINI' };
if (!PREFIX[aiProvider]) errors.push('AI_PROVIDER phải là openai, groq hoặc gemini');
else if (!has(`${PREFIX[aiProvider]}_API_KEY`) || !has(`${PREFIX[aiProvider]}_CHAT_MODEL`))
  warnings.push(`Thiếu khóa/model cho AI_PROVIDER=${aiProvider}: chat báo "chưa khả dụng" (fallback hợp lệ)`);
if (has('TELEGRAM_BOT_TOKEN') !== has('TELEGRAM_CHAT_ID'))
  warnings.push('Cần đặt cả TELEGRAM_BOT_TOKEN và TELEGRAM_CHAT_ID để bật thông báo yêu cầu tư vấn qua Telegram');
if (!has('CHAT_GLOBAL_DAILY_TOKENS')) warnings.push('CHAT_GLOBAL_DAILY_TOKENS chưa đặt: dùng mặc định 2.000.000 token/ngày; nên đặt theo ngân sách');
if (target === 'production' && !has('LEAD_RETENTION_DAYS')) warnings.push('LEAD_RETENTION_DAYS chưa đặt: yêu cầu tư vấn đã đóng không tự ẩn danh hóa');

// Cô lập giữa hai môi trường
if (arg('--compare')) {
  const other = parseEnvFile(arg('--compare'));
  const same = (k) => has(k) && other[k] && other[k] === env[k];
  const host = (v) => {
    try {
      return new URL(v).hostname;
    } catch {
      return null;
    }
  };
  const user = (v) => {
    try {
      return decodeURIComponent(new URL(v).username);
    } catch {
      return null;
    }
  };
  // So theo project ref (phần sau dấu chấm của user Supavisor) và host, không theo cả tên user.
  const dbId = (v) => {
    const u = user(v);
    return u ? `${u.split('.')[1] ?? ''}@${host(v)}` : null;
  };
  if (dbId(env.DATABASE_URL) && dbId(env.DATABASE_URL) === dbId(other.DATABASE_URL)) errors.push('Hai môi trường dùng CÙNG project database');
  if (host(env.NEXT_PUBLIC_SUPABASE_URL) && host(env.NEXT_PUBLIC_SUPABASE_URL) === host(other.NEXT_PUBLIC_SUPABASE_URL)) errors.push('Hai môi trường dùng CÙNG project Supabase');
  for (const k of ['VISITOR_TOKEN_PEPPER', 'CRON_SECRET', 'WOOCOMMERCE_CONSUMER_SECRET']) if (same(k)) errors.push(`Hai môi trường dùng chung ${k}`);
  if (same('OPENAI_API_KEY')) warnings.push('Hai môi trường dùng chung OPENAI_API_KEY; nên tách project / khóa để theo dõi chi phí');
}

console.log(`Kiểm tra cấu hình ${target}: ${errors.length} lỗi, ${warnings.length} cảnh báo.`);
for (const e of errors) console.log(`  LỖI     ${e}`);
for (const w of warnings) console.log(`  CẢNH BÁO ${w}`);
process.exit(errors.length ? 1 : 0);
