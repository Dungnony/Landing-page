#!/usr/bin/env node
// Smoke test HTTP sau khi triển khai. Chỉ ĐỌC, trừ khi bật --write-lead.
//
//   node scripts/release/smoke.mjs https://staging.example.com --expect-env staging [--write-lead] [--report out.md]
//
// - Staging có Vercel Deployment Protection: đặt biến SMOKE_BYPASS_SECRET (Protection Bypass for Automation) để gửi
//   header x-vercel-protection-bypass. Không dán secret vào lệnh; dùng biến môi trường.
// - --write-lead gửi MỘT yêu cầu tư vấn tổng hợp (tên "SMOKE TEST", số 0900000000) để kiểm tra lưu thật.
//   Nhân viên đóng yêu cầu này với lý do "spam". Không dùng dữ liệu khách thật.
// Exit 1 nếu có kiểm tra bắt buộc thất bại.
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const base = (args.find((a) => /^https?:\/\//.test(a)) ?? '').replace(/\/$/, '');
const arg = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const expectEnv = arg('--expect-env') ?? 'staging';
if (!base) {
  console.error('Dùng: smoke.mjs <BASE_URL> --expect-env local|staging|production [--write-lead] [--report file.md]');
  process.exit(2);
}
const bypass = process.env.SMOKE_BYPASS_SECRET;
const H = bypass ? { 'x-vercel-protection-bypass': bypass } : {};
const results = [];
const SECRET_RE = /OPENAI_API_KEY|GROQ_API_KEY|GEMINI_API_KEY|AIza[0-9A-Za-z_-]{30,}|gsk_[A-Za-z0-9]{20,}|DATABASE_URL|VISITOR_TOKEN_PEPPER|WOOCOMMERCE_CONSUMER|sb_secret_|service_role|sk-(proj-)?[A-Za-z0-9_-]{20,}|postgres(ql)?:\/\/|Bạn là trợ lý AI tư vấn sản phẩm của HWIN/;

async function req(path, init = {}) {
  const started = Date.now();
  const res = await fetch(`${base}${path}`, { redirect: 'manual', ...init, headers: { ...H, ...(init.headers ?? {}) } });
  const text = await res.text();
  return { res, text, ms: Date.now() - started, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
}
async function check(name, fn, { required = true } = {}) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, required, detail: detail ?? '' });
  } catch (e) {
    results.push({ name, ok: false, required, detail: e instanceof Error ? e.message : String(e) });
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

let firstProduct = null;

await check('Health: không lộ cấu hình, đúng môi trường', async () => {
  const { res, text, json } = await req('/api/health');
  assert(json, `HTTP ${res.status}, không phải JSON`);
  assert(!SECRET_RE.test(text) && !/NEXT_PUBLIC|_URL|_KEY|_SECRET/.test(text), 'health chứa tên biến / secret');
  assert(json.appEnv === expectEnv, `appEnv=${json.appEnv}, mong đợi ${expectEnv}`);
  assert(res.headers.get('x-request-id'), 'thiếu x-request-id');
  assert(json.status !== 'down', `status=down (${JSON.stringify(json.checks)})`);
  return `status=${json.status}, version=${json.version ?? 'n/a'}, checks=${JSON.stringify(json.checks)}`;
});

for (const path of ['/', '/gia-dung', '/food']) {
  await check(`Trang ${path} tải được, có H1, không lộ secret`, async () => {
    const { res, text, ms } = await req(path);
    assert(res.status === 200, `HTTP ${res.status}`);
    assert((text.match(/<h1/g) ?? []).length === 1, 'không đúng 1 thẻ H1');
    assert(!SECRET_RE.test(text), 'HTML chứa chuỗi giống secret');
    if (expectEnv !== 'production') assert(/noindex/.test(text) || res.headers.get('x-robots-tag'), 'môi trường thử phải noindex');
    return `${ms}ms`;
  });
}

await check('Danh sách sản phẩm công khai (chỉ nội dung đã xuất bản)', async () => {
  const { res, json } = await req('/api/products?limit=50');
  assert(res.status === 200, `HTTP ${res.status}`);
  assert(json.items.length > 0, 'không có sản phẩm nào đã xuất bản');
  for (const p of json.items) assert(/^https:\/\/hwingroup\.com\/san-pham\//.test(p.externalProductUrl), `link mua lạ: ${p.externalProductUrl}`);
  firstProduct = json.items[0];
  return `${json.items.length} sản phẩm; link mua đều là https://hwingroup.com/san-pham/…`;
});

await check('Trang sản phẩm và ảnh', async () => {
  assert(firstProduct, 'không có sản phẩm');
  const { res, text } = await req(`/san-pham/${firstProduct.slug}`);
  assert(res.status === 200, `HTTP ${res.status}`);
  assert(text.includes(firstProduct.externalProductUrl), 'trang không có link mua đúng');
  const img = /\/_next\/image\?url=[^"&]+&amp;w=\d+&amp;q=\d+/.exec(text)?.[0]?.replace(/&amp;/g, '&');
  assert(img, 'không thấy ảnh tối ưu');
  const r = await req(img);
  assert(r.res.status === 200 && /^image\//.test(r.res.headers.get('content-type') ?? ''), `ảnh lỗi HTTP ${r.res.status}`);
  return `ảnh ${r.res.headers.get('content-type')}`;
});

await check('Giá: từ commerce adapter hoặc fallback "xem tại HWIN"; không có mock ngoài local', async () => {
  const { res, json } = await req(`/api/products/${firstProduct.productKey}/offer`);
  assert(res.status === 200, `HTTP ${res.status}`);
  assert(json.externalProductUrl === firstProduct.externalProductUrl, 'link mua của offer khác bản ghi sản phẩm');
  if (expectEnv !== 'local') assert(!(json.status === 'available' && json.dataSource === 'mock'), 'dữ liệu MOCK ở môi trường thật');
  return json.status === 'available' ? `available, ${json.dataSource}, stock=${json.stockStatus}` : `unavailable (${json.reason}): giao diện dẫn sang HWIN`;
});

await check('Chat: trả lời có nguồn, hoặc báo chưa khả dụng (fallback)', async () => {
  const s = await req('/api/chat/sessions', { method: 'POST' });
  if (s.res.status === 503) return 'chat chưa cấu hình: 503 (fallback giao diện "chưa khả dụng")';
  assert(s.res.status === 201, `tạo phiên HTTP ${s.res.status}`);
  assert(/HttpOnly/i.test(s.res.headers.get('set-cookie') ?? ''), 'cookie phiên thiếu HttpOnly');
  assert(/private/.test(s.res.headers.get('cache-control') ?? ''), 'response có Set-Cookie bị cache công khai');
  if (expectEnv !== 'local') assert(/Secure/i.test(s.res.headers.get('set-cookie') ?? ''), 'cookie phiên thiếu Secure');
  const cookie = /hwin_chat=[^;]+/.exec(s.res.headers.get('set-cookie') ?? '')?.[0] ?? '';
  const c = await req('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ sessionId: s.json.sessionId, clientMessageId: crypto.randomUUID(), message: `${firstProduct.name} có thành phần hay chất liệu gì?`, pageContext: { categoryKey: firstProduct.categoryKey, productKey: firstProduct.productKey } }),
  });
  if (c.res.status === 503) return 'chat chưa khả dụng (503): giao diện báo chưa khả dụng';
  assert(c.res.status === 200, `chat HTTP ${c.res.status} ${c.json?.error?.code ?? ''}`);
  assert(c.json.kind !== 'answer' || c.json.sources.length > 0, 'trả lời không có nguồn');
  return `kind=${c.json.kind}, ${c.json.sources.length} nguồn, ${c.ms}ms`;
});

await check('API quản trị: chặn truy cập trực tiếp không đăng nhập', async () => {
  for (const p of ['/api/admin/me', '/api/admin/leads', '/api/admin/products', '/api/admin/staff', '/api/admin/audit', '/api/admin/analytics']) {
    const { res } = await req(p);
    assert([401, 503].includes(res.status), `${p}: HTTP ${res.status}`);
    assert(/private/.test(res.headers.get('cache-control') ?? ''), `${p}: cache không private`);
  }
  const { res } = await req('/api/admin/leads', { headers: { authorization: 'Bearer invalid.token.value' } });
  assert([401, 503].includes(res.status), `token giả: HTTP ${res.status}`);
  const login = await req('/api/admin/auth/preview-login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"email":"x@example.com"}' });
  if (expectEnv !== 'local') assert(login.res.status === 404, 'đăng nhập preview cục bộ tồn tại ở môi trường thật');
  return 'mọi endpoint 401/503; đăng nhập preview không tồn tại';
});

await check('Cron: không chạy được khi không có CRON_SECRET', async () => {
  const { res } = await req('/api/cron/cleanup');
  assert([401, 503].includes(res.status), `HTTP ${res.status}`);
  return `HTTP ${res.status}`;
});

await check('Analytics: từ chối PII', async () => {
  const bad = await req('/api/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'purchase_click', phone: '0900000000' }) });
  assert(bad.res.status === 400, `trường phone: HTTP ${bad.res.status}`);
  return 'trường lạ bị 400';
});

await check('Header bảo mật', async () => {
  const { res } = await req('/');
  for (const h of ['x-content-type-options', 'referrer-policy', 'x-frame-options']) assert(res.headers.get(h), `thiếu ${h}`);
  assert(!res.headers.get('x-powered-by'), 'lộ x-powered-by');
  return 'đủ';
});

if (args.includes('--write-lead')) {
  await check('Form: lưu yêu cầu thật (dữ liệu tổng hợp SMOKE TEST)', async () => {
    const body = { fullName: 'SMOKE TEST', phone: '0900000000', message: 'Kiểm thử sau triển khai, đóng với lý do spam', consent: true, clientRequestId: crypto.randomUUID() };
    const { res, json } = await req('/api/leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert(res.status === 201 && json.status === 'received', `HTTP ${res.status}`);
    const again = await req('/api/leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert(again.json?.leadId === json.leadId, 'gửi lại tạo yêu cầu mới (mất idempotency)');
    return `leadId=${json.leadId} (kiểm tra trong /admin/leads rồi đóng)`;
  });
}

const failedRequired = results.filter((r) => !r.ok && r.required);
const lines = [`# Smoke test ${base} (${expectEnv}) ${new Date().toISOString()}`, '', '| Kiểm tra | Kết quả | Chi tiết |', '|---|---|---|'];
for (const r of results) lines.push(`| ${r.name} | ${r.ok ? 'ĐẠT' : 'TRƯỢT'} | ${String(r.detail).replace(/\|/g, '/').slice(0, 300)} |`);
lines.push('', `Tổng: ${results.filter((r) => r.ok).length}/${results.length} đạt.`);
console.log(lines.join('\n'));
if (arg('--report')) writeFileSync(arg('--report'), lines.join('\n'));
process.exit(failedRequired.length ? 1 : 0);
