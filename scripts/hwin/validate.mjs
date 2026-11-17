#!/usr/bin/env node
// Kiểm tra bộ dữ liệu nháp: node scripts/hwin/validate.mjs
// Schema tạm thời viết tay (chưa có package.json/Zod). Sẽ thay bằng Zod contracts ở giai đoạn API_CONTRACT.
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const load = async (f) => JSON.parse(await readFile(path.join(ROOT, 'data', f), 'utf8'));
const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const isStr = (x) => typeof x === 'string' && x.trim().length > 0;
const isIso = (x) => isStr(x) && !Number.isNaN(Date.parse(x));
const HWIN = /^https:\/\/hwingroup\.com\//;

const [src, cat, prod, know, assets] = await Promise.all(
  ['sources.json', 'categories.draft.json', 'products.draft.json', 'knowledge.draft.json', 'assets.draft.json'].map(load));

// --- sources ---
const sourceIds = new Set();
for (const s of src.sources) {
  const w = `source ${s.id}`;
  if (sourceIds.has(s.id)) err(w, 'trùng id');
  sourceIds.add(s.id);
  if (!HWIN.test(s.url)) err(w, 'URL ngoài hwingroup.com');
  if (!isIso(s.fetchedAt)) err(w, 'fetchedAt không hợp lệ');
  if (typeof s.readable !== 'boolean') err(w, 'thiếu readable');
  if (s.readable) {
    if (!/^[0-9a-f]{64}$/.test(s.contentSha256 ?? '')) err(w, 'contentSha256 không hợp lệ');
    const f = path.join(ROOT, s.snapshotText ?? '');
    if (!s.snapshotText || !existsSync(f)) err(w, 'thiếu file snapshot');
    else if (sha256(await readFile(f, 'utf8')) !== s.contentSha256) err(w, 'hash snapshot không khớp nội dung file');
  }
}

const checkSource = (where, so) => {
  if (!so || typeof so !== 'object') return err(where, 'thiếu source');
  if (!sourceIds.has(so.sourceId)) err(where, `sourceId không có trong sources.json: ${so.sourceId}`);
  if (!HWIN.test(so.url ?? '')) err(where, 'source.url không phải hwingroup.com');
};

// --- meta ---
for (const [name, f] of [['categories', cat], ['products', prod], ['knowledge', know], ['assets', assets]]) {
  if (f.meta?.status !== 'draft') err(name, 'meta.status phải là "draft"');
}

// --- categories ---
const productIds = new Set(prod.products.map((p) => p.id));
const catIds = new Set();
for (const c of cat.categories) {
  const w = `category ${c.id}`;
  catIds.add(c.id);
  if (!isStr(c.id) || !isStr(c.slug) || !isStr(c.name)) err(w, 'thiếu id/slug/name');
  if (c.status !== 'draft') err(w, 'status phải là draft');
  for (const pid of c.productIds ?? []) if (!productIds.has(pid)) err(w, `productId không tồn tại: ${pid}`);
  if (c.source) checkSource(w, c.source);
}

// --- assets ---
const assetById = new Map(assets.assets.map((a) => [a.id, a]));
for (const a of assets.assets) {
  const w = `asset ${a.id}`;
  if (!productIds.has(a.productId)) err(w, 'productId không tồn tại');
  if (!/^https:\/\/hwingroup\.com\/wp-content\/uploads\//.test(a.url)) err(w, 'URL ảnh không thuộc thư mục uploads của HWIN');
  if (a.usageStatus !== 'pending_review') err(w, 'usageStatus phải là pending_review khi còn nháp');
  if (a.contentVerified !== false) err(w, 'contentVerified phải là false khi chưa có người xem');
  checkSource(w, a.source);
  const p = prod.products.find((x) => x.id === a.productId);
  if (p && a.source?.url !== p.sourceUrl) err(w, 'ảnh không lấy từ chính trang sản phẩm của nó');
}

// --- knowledge ---
const TYPES = new Set(['usage', 'storage', 'shelf_life', 'faq', 'warning', 'policy']);
const knowIds = new Set();
for (const k of know.knowledge) {
  const w = `knowledge ${k.id}`;
  if (knowIds.has(k.id)) err(w, 'trùng id');
  knowIds.add(k.id);
  if (!TYPES.has(k.type)) err(w, `type không hợp lệ: ${k.type}`);
  if (k.status !== 'draft') err(w, 'status phải là draft');
  if (k.review?.approvedBy !== null) err(w, 'không được có người duyệt trong dữ liệu nháp');
  if (!isStr(k.title) || !isStr(k.content)) err(w, 'thiếu title/content');
  if (k.productId !== null && !productIds.has(k.productId)) err(w, 'productId không tồn tại');
  if (k.productId === null && !isStr(k.policyKind)) err(w, 'tri thức chung phải có policyKind');
  checkSource(w, k.source);
}

// --- products ---
for (const p of prod.products) {
  const w = `product ${p.id}`;
  if (p.status !== 'draft') err(w, 'status phải là draft');
  if (p.review?.status !== 'draft' || p.review?.approvedBy !== null) err(w, 'review phải ở trạng thái draft, chưa có người duyệt');
  if (!catIds.has(p.categoryId)) err(w, 'categoryId không tồn tại');
  if (!HWIN.test(p.sourceUrl)) err(w, 'sourceUrl không phải hwingroup.com');
  if (p.readable) {
    if (!isStr(p.name?.value)) err(w, 'thiếu tên');
    checkSource(`${w}.name`, p.name?.source);
  }
  for (const [key, list] of Object.entries(p.attributes ?? {})) {
    if (!Array.isArray(list)) { err(w, `attributes.${key} phải là mảng`); continue; }
    list.forEach((o, i) => {
      if (!isStr(o.value)) err(`${w}.attributes.${key}[${i}]`, 'thiếu value');
      checkSource(`${w}.attributes.${key}[${i}]`, o.source);
      if (!isStr(o.source?.quote)) err(`${w}.attributes.${key}[${i}]`, 'thiếu trích dẫn nguồn');
    });
  }
  p.priceObservations.forEach((o, i) => {
    const pw = `${w}.priceObservations[${i}]`;
    if (o.status !== 'survey_snapshot') err(pw, 'status phải là survey_snapshot');
    if (o.isCurrentPrice !== false) err(pw, 'giá khảo sát không được đánh dấu là giá hiện hành');
    if (!isIso(o.observedAt)) err(pw, 'observedAt không hợp lệ');
    if (o.amount !== null && !(Number.isInteger(o.amount) && o.amount > 0)) err(pw, 'amount không hợp lệ');
    if (o.appliesTo?.confirmed !== false) err(pw, 'chưa được xác nhận giá ứng với quy cách nào');
    checkSource(pw, o.source);
  });
  for (const aid of p.imageAssetIds) {
    const a = assetById.get(aid);
    if (!a) err(w, `asset không tồn tại: ${aid}`);
    else if (a.productId !== p.id) err(w, `asset ${aid} thuộc sản phẩm khác`);
  }
  for (const kid of p.knowledgeIds) if (!knowIds.has(kid)) err(w, `knowledge không tồn tại: ${kid}`);
}

const n = { sources: src.sources.length, categories: cat.categories.length, products: prod.products.length, knowledge: know.knowledge.length, assets: assets.assets.length };
console.log('Đã kiểm tra:', JSON.stringify(n));
if (errors.length) {
  console.error(`KHÔNG HỢP LỆ: ${errors.length} lỗi`);
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}
console.log('HỢP LỆ: tất cả bản ghi ở trạng thái draft, có nguồn hwingroup.com, giá khảo sát không phải giá hiện hành, snapshot khớp hash.');
