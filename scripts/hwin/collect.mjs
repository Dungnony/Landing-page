#!/usr/bin/env node
// Thu thập dữ liệu NHÁP từ hwingroup.com cho Gia dụng (chảo CIWETE) và Food.
// Chạy lại được: node scripts/hwin/collect.mjs
// Giới hạn: chỉ host hwingroup.com, tôn trọng robots.txt, tối đa MAX_PAGES trang,
// timeout + số lần thử cố định, không đi theo liên kết ngoài danh sách cho phép.
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  sha256, normalize, cleanText, extractElement, findByClass, findAllByClass, removeByClass,
  attr, htmlToBlocks, blocksToText, parsePriceHtml, unitMentions,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = path.join(ROOT, 'data');
const SNAP = path.join(DATA, 'snapshots');

const CONFIG = {
  host: 'hwingroup.com',
  userAgent: 'HWIN-catalog-draft-collector/1.0 (+bounded, robots-aware)',
  maxPages: 20,
  maxFoodProducts: 12,
  maxDiscoveredPolicies: 4,
  timeoutMs: 20000,
  retries: 2,
  delayMs: 1200,
  totalBudgetMs: 4 * 60 * 1000,
  maxHousewareProducts: 12,
  // Dùng khi không đọc được trang danh mục Gia dụng & Đời sống.
  housewares: [{ url: 'https://hwingroup.com/san-pham/chao-inox-ciwete-royal-knight-24cm/', categoryId: 'gia-dung' }],
  housewareCategory: 'https://hwingroup.com/danh-muc-san-pham/gia-dung-doi-song/',
  foodCategory: 'https://hwingroup.com/danh-muc-san-pham/food/',
  policies: [
    { url: 'https://hwingroup.com/ho-tro/', kind: 'support' },
    { url: 'https://hwingroup.com/chinh-sach-giao-hang/', kind: 'shipping' },
    { url: 'https://hwingroup.com/chinh-sach-thanh-toan/', kind: 'payment' },
    { url: 'https://hwingroup.com/chinh-sach-bao-mat-thong-tin/', kind: 'privacy' },
    { url: 'https://hwingroup.com/ve-hwin/', kind: 'about' },
    { url: 'https://hwingroup.com/lien-he/', kind: 'contact' },
  ],
};

// ---------- Fetch có giới hạn ----------
const started = Date.now();
let pageCount = 0;
let disallow = [];
const fetchLog = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function allowed(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.hostname !== CONFIG.host) return false;
  const p = u.pathname + u.search;
  return !disallow.some((rule) => {
    const re = new RegExp('^' + rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*'));
    return re.test(p);
  });
}

async function get(url, { skipRobots = false } = {}) {
  if (!skipRobots && !allowed(url)) throw new Error(`URL không được phép: ${url}`);
  if (pageCount >= CONFIG.maxPages) throw new Error(`Đã chạm giới hạn ${CONFIG.maxPages} trang`);
  if (Date.now() - started > CONFIG.totalBudgetMs) throw new Error('Hết ngân sách thời gian');
  pageCount++;
  let lastErr;
  for (let attempt = 0; attempt <= CONFIG.retries; attempt++) {
    if (attempt) await sleep(CONFIG.delayMs * 2 ** attempt);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CONFIG.timeoutMs);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': CONFIG.userAgent, 'Accept-Language': 'vi' }, signal: ctrl.signal, redirect: 'manual' });
      clearTimeout(timer);
      const fetchedAt = new Date().toISOString();
      if (res.status >= 300 && res.status < 400) {
        fetchLog.push({ url, status: res.status, attempt, note: `redirect -> ${res.headers.get('location')}` });
        return { url, status: res.status, body: '', fetchedAt, redirect: res.headers.get('location') };
      }
      const body = await res.text();
      fetchLog.push({ url, status: res.status, attempt });
      if (res.status >= 500) { lastErr = new Error(`HTTP ${res.status}`); continue; }
      await sleep(CONFIG.delayMs);
      return { url, status: res.status, body, fetchedAt };
    } catch (e) {
      clearTimeout(timer);
      lastErr = e;
      fetchLog.push({ url, status: null, attempt, error: String(e.message || e) });
    }
  }
  return { url, status: null, body: '', fetchedAt: new Date().toISOString(), error: String(lastErr?.message || lastErr) };
}

// ---------- Đăng ký nguồn & snapshot ----------
const sources = [];
const slugOf = (url) => new URL(url).pathname.split('/').filter(Boolean).pop() || 'root';

async function snapshot(kind, res, mainText) {
  const id = `${kind}:${slugOf(res.url)}`;
  const file = id.replace(':', '__');
  const ok = res.status === 200 && !res.error;
  if (ok) {
    await writeFile(path.join(SNAP, `${file}.html`), res.body);
    await writeFile(path.join(SNAP, `${file}.main.txt`), mainText ?? '');
  }
  const src = {
    id, kind, url: res.url, httpStatus: res.status, fetchedAt: res.fetchedAt,
    readable: ok && !!mainText,
    rawSha256: ok ? sha256(res.body) : null,
    contentSha256: ok && mainText ? sha256(mainText) : null,
    snapshotHtml: ok ? `data/snapshots/${file}.html` : null,
    snapshotText: ok ? `data/snapshots/${file}.main.txt` : null,
    error: res.error ?? (ok ? null : `HTTP ${res.status}`),
    containsReplacementChar: ok && mainText ? mainText.includes('�') : false,
  };
  sources.push(src);
  return src;
}

// ---------- Trích xuất ----------
function jsonLd(html) {
  const out = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try { const j = JSON.parse(m[1]); out.push(...(j['@graph'] ?? [j])); } catch { /* bỏ qua JSON lỗi */ }
  }
  return out;
}

const LABELS = {
  name: ['ten san pham'], brand: ['thuong hieu'], origin: ['xuat xu'],
  manufacturing_place: ['noi san xuat', 'san xuat tai'], manufacturer: ['nha san xuat', 'don vi san xuat'],
  distributor: ['nha phan phoi', 'don vi phan phoi', 'nha nhap khau', 'don vi nhap khau'],
  product_line: ['dong san pham'], size: ['kich thuoc', 'kich co'], material: ['chat lieu'],
  base_construction: ['cau tao day'], color: ['mau sac'], handle: ['tay cam'],
  stove_types: ['loai bep', 'bep su dung', 'bep tuong thich'], warranty: ['bao hanh', 'thoi gian bao hanh', 'che do bao hanh'],
  capacity: ['dung tich'], ingredients: ['thanh phan', 'nguyen lieu', 'thanh phan chinh'],
  net_weight: ['khoi luong', 'trong luong', 'khoi luong tinh', 'trong luong tinh', 'dinh luong', 'trong luong thuc'],
  packaging: ['quy cach', 'quy cach dong goi', 'dong goi'], flavor: ['huong vi', 'vi', 'dac trung', 'cam giac'],
  usage: ['cach dung', 'huong dan su dung', 'cach su dung', 'cach che bien', 'huong dan', 'hdsd'],
  storage: ['bao quan', 'cach bao quan', 'huong dan bao quan', 'chua mo tui', 'sau khi mo tui', 'thoi han bao quan'],
  shelf_life: ['han su dung', 'hsd'], product_form: ['dang san pham'],
  ingredient_ratio: ['thanh phan thit lon'], preservative_claim: ['chat bao quan'], warning: ['thong tin canh bao'],
  mfg_date: ['ngay san xuat', 'nsx'], category_meta: ['danh muc'], weight_note: ['trong luong san pham'],
};
const LABEL_INDEX = Object.fromEntries(Object.entries(LABELS).flatMap(([k, arr]) => arr.map((a) => [a, k])));

const REQUIRED = {
  common: ['brand'], // tên lấy từ tiêu đề trang, không bắt buộc nhãn "Tên sản phẩm"
  'gia-dung': ['material', 'size', 'stove_types', 'usage', 'warranty'],
  food: ['ingredients', 'net_weight', 'packaging', 'flavor', 'usage', 'storage', 'shelf_life'],
};

const KNOWLEDGE_HEADINGS = [
  ['faq', ['cau hoi', 'hoi dap', 'faq', 'thac mac']],
  ['storage', ['bao quan']],
  ['shelf_life', ['han su dung', 'hsd']],
  ['usage', ['cach dung', 'huong dan', 'cach su dung', 'cach che bien', 'mon an nao']],
  ['warning', ['luu y', 'canh bao', 'chu y']],
];
const classifyHeading = (t) => KNOWLEDGE_HEADINGS.find(([, keys]) => keys.some((k) => normalize(t).includes(k)))?.[0] ?? null;

function labelValues(blocks, section, src) {
  const obs = [];
  blocks.forEach((b, i) => {
    if (b.type === 'heading') return;
    const m = /^([^:]{2,40}):\s*(.+)$/.exec(b.text);
    if (!m) return;
    const label = m[1].trim();
    const key = LABEL_INDEX[normalize(label)] ?? null;
    obs.push({
      key: key ?? 'other', label, value: m[2].trim(),
      source: { sourceId: src.id, url: src.url, section, headingPath: b.path, blockIndex: i, quote: b.text },
    });
  });
  return obs;
}

function splitBrand(obs) {
  const out = [];
  for (const o of obs) {
    if (o.key !== 'brand') { out.push(o); continue; }
    const m = /^(.+?)\s+[–-]\s+(.+)$/.exec(o.value);
    if (m) {
      out.push({ ...o, key: 'brand', value: m[1].trim(), derivedFrom: o.value });
      out.push({ ...o, key: 'brand_country', value: m[2].trim(), derivedFrom: o.value });
    } else if (o.source.section === 'meta') {
      out.push({ ...o, key: 'brand_taxonomy_term' }); // ô "Thương hiệu" trong meta WooCommerce
    } else out.push(o);
  }
  return out;
}

function parseProductPage(html, src, categoryId) {
  const ld = jsonLd(html);
  const ldProduct = ld.find((x) => x['@type'] === 'Product') ?? null;
  const breadcrumb = ld.find((x) => x['@type'] === 'BreadcrumbList') ?? null;

  const titleEl = findByClass(html, 'product_title');
  const title = titleEl ? cleanText(titleEl.html) : null;
  const shortEl = findByClass(html, 'product-short-description', titleEl?.index ?? 0);
  const metaEl = findByClass(html, 'product_meta', titleEl?.index ?? 0);
  const summaryEnd = metaEl ? metaEl.index : shortEl ? shortEl.index : (titleEl?.index ?? 0) + 3000;
  const summaryHtml = titleEl ? html.slice(titleEl.index, summaryEnd) : '';
  const priceEl = findByClass(summaryHtml, 'price');
  const stockEl = findByClass(summaryHtml, 'stock');

  const panels = findAllByClass(html, 'woocommerce-Tabs-panel').map((p) => ({
    name: (/woocommerce-Tabs-panel--([\w-]+)/.exec(p.html) || [])[1] ?? 'unknown',
    blocks: htmlToBlocks(p.html),
    html: p.html,
  }));
  const tabTitles = [...html.matchAll(/id="tab-title-([\w-]+)"[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ id: m[1], title: cleanText(m[2]) }));

  const shortBlocks = shortEl ? htmlToBlocks(shortEl.html) : [];
  const metaBlocks = metaEl ? htmlToBlocks(metaEl.html) : [];
  const desc = panels.find((p) => p.name === 'description');
  const descBlocks = desc?.blocks ?? [];

  // Ảnh gallery của sản phẩm chính (không lấy ảnh sản phẩm tương tự)
  const galleryEl = findByClass(html, 'woocommerce-product-gallery');
  const images = [];
  const seen = new Set();
  if (galleryEl) {
    for (const g of findAllByClass(galleryEl.html, 'woocommerce-product-gallery__image')) {
      const img = /<img\b[^>]*>/i.exec(g.html)?.[0] ?? '';
      const url = attr(img, 'data-large_image') || attr(img, 'data-src') || attr(img, 'src');
      if (!url || seen.has(url)) continue;
      seen.add(url);
      images.push({
        url, role: 'gallery', alt: attr(img, 'alt'), caption: attr(img, 'data-caption') || null,
        width: Number(attr(img, 'data-large_image_width') || attr(img, 'width')) || null,
        height: Number(attr(img, 'data-large_image_height') || attr(img, 'height')) || null,
        section: 'gallery',
      });
    }
  }
  for (const p of panels) {
    for (const img of p.html.match(/<img\b[^>]*>/gi) ?? []) {
      const url = attr(img, 'data-src') || attr(img, 'src');
      if (!url || url.startsWith('data:') || seen.has(url)) continue;
      seen.add(url);
      images.push({
        url, role: 'description', alt: attr(img, 'alt'), caption: null,
        width: Number(attr(img, 'width')) || null, height: Number(attr(img, 'height')) || null,
        section: `tab:${p.name}`,
      });
    }
  }

  // Bảng thuộc tính WooCommerce (tab "Thông tin bổ sung"): <th>nhãn</th><td>giá trị</td>
  const tableObs = [];
  for (const p of panels) {
    for (const row of p.html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const th = /<th\b[^>]*>([\s\S]*?)<\/th>/i.exec(row[1]);
      const td = /<td\b[^>]*>([\s\S]*?)<\/td>/i.exec(row[1]);
      if (!th || !td) continue;
      const label = cleanText(th[1]), value = cleanText(td[1]);
      tableObs.push({
        key: LABEL_INDEX[normalize(label)] ?? 'other', label, value,
        source: { sourceId: src.id, url: src.url, section: `tab:${p.name}:table`, headingPath: [], blockIndex: null, quote: `${label}: ${value}` },
      });
    }
  }

  let obs = [
    ...labelValues(shortBlocks, 'short_description', src),
    ...labelValues(metaBlocks, 'meta', src),
    ...panels.flatMap((p) => labelValues(p.blocks.filter((b) => !p.html.includes('shop_attributes') || b.type === 'heading'), `tab:${p.name}`, src)),
    ...tableObs,
  ];
  // Thành phần nằm dưới tiêu đề "Thành phần" nhưng không có nhãn "Thành phần:" trên dòng
  if (!obs.some((o) => o.key === 'ingredients')) {
    descBlocks.forEach((b, i) => {
      const under = b.path.length && normalize(b.path[b.path.length - 1]).includes('thanh phan');
      if (b.type !== 'heading' && under && !/^[^:]{2,40}:/.test(b.text)) {
        obs.push({ key: 'ingredients', label: b.path[b.path.length - 1], value: b.text, fromHeading: true,
          source: { sourceId: src.id, url: src.url, section: 'tab:description', headingPath: b.path, blockIndex: i, quote: b.text } });
      }
    });
  }
  obs = splitBrand(obs);

  const attributes = {};
  for (const o of obs) (attributes[o.key] ??= []).push({ value: o.value, label: o.label, ...(o.derivedFrom ? { derivedFrom: o.derivedFrom } : {}), source: o.source });

  const htmlPrice = parsePriceHtml(priceEl?.html);
  const offer = Array.isArray(ldProduct?.offers) ? ldProduct.offers[0] : ldProduct?.offers;

  // Tri thức: các mục mô tả có tiêu đề thuộc nhóm cách dùng / bảo quản / FAQ...
  const knowledge = [];
  let cur = null;
  descBlocks.forEach((b, i) => {
    if (b.type === 'heading') {
      const t = classifyHeading(b.text);
      cur = t ? { type: t, title: b.text, lines: [], from: i, to: i } : null;
      if (cur) knowledge.push(cur);
    } else if (cur) { cur.lines.push(b.type === 'li' ? `- ${b.text}` : b.text); cur.to = i; }
  });
  for (const o of obs) {
    if (['usage', 'storage', 'shelf_life'].includes(o.key)) {
      knowledge.push({ type: o.key, title: o.label, lines: [o.value], from: o.source.blockIndex, to: o.source.blockIndex, section: o.source.section });
    }
  }

  const mainText = [
    `# ${title ?? ''}`, `Giá (HTML): ${htmlPrice?.displayText ?? 'không đọc được'}`,
    stockEl ? `Tồn kho (HTML): ${cleanText(stockEl.html)}` : 'Tồn kho (HTML): không hiển thị',
    '## [short_description]', blocksToText(shortBlocks), '## [meta]', blocksToText(metaBlocks),
    ...panels.flatMap((p) => [`## [tab:${p.name}]`, blocksToText(p.blocks)]),
  ].join('\n');

  return {
    title, categoryId, ldProduct, breadcrumb, tabTitles, shortBlocks, metaBlocks, descBlocks, panels,
    images, attributes, knowledge, mainText,
    price: {
      html: htmlPrice,
      jsonLd: offer ? { price: Number(offer.price), currency: offer.priceCurrency, availability: offer.availability, priceValidUntil: offer.priceValidUntil ?? null } : null,
      stockText: stockEl ? cleanText(stockEl.html) : null,
    },
  };
}

function parseCategoryPage(html) {
  const ld = jsonLd(html);
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const grid = findByClass(html, 'products');
  const cards = [];
  if (grid) {
    const starts = [...grid.html.matchAll(/<div\b[^>]*class="product-small box\b[^"]*"/g)].map((m) => m.index);
    for (const c of starts.map((i) => ({ html: extractElement(grid.html, i) }))) {
      const href = /href="(https:\/\/hwingroup\.com\/san-pham\/[^"]+)"/.exec(c.html)?.[1];
      if (!href || cards.some((x) => x.url === href)) continue;
      const nameEl = findByClass(c.html, 'product-title');
      const priceEl = findByClass(c.html, 'price');
      cards.push({ url: href, name: nameEl ? cleanText(nameEl.html) : null, price: parsePriceHtml(priceEl?.html) });
    }
  }
  const pager = /class="[^"]*page-numbers/.test(html);
  return { title: h1 ? cleanText(h1[1]) : null, ld, cards, hasPagination: pager };
}

function parsePolicyPage(html) {
  let main = findByClass(html, 'entry-content') ?? (() => {
    const i = html.indexOf('id="content"');
    if (i < 0) return null;
    const start = html.lastIndexOf('<', i);
    return { index: start, html: extractElement(html, start) };
  })();
  if (!main) return null;
  // Bỏ mục lục tự động (plugin Easy TOC: <div id="ez-toc-container" class="ez-toc-v2_0_xx ...">)
  let cleaned = main.html;
  for (let i; (i = cleaned.search(/<div\b[^>]*id="ez-toc-container"/)) >= 0;) {
    cleaned = cleaned.slice(0, i) + cleaned.slice(i + extractElement(cleaned, i).length);
  }
  cleaned = removeByClass(cleaned, 'ez-toc-container');
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const links = [...main.html.matchAll(/href="(https:\/\/hwingroup\.com\/[^"#?]+)"/g)].map((m) => m[1]);
  return { title: h1 ? cleanText(h1[1]) : null, blocks: htmlToBlocks(cleaned), links };
}

// ---------- Kiểm tra tự động ----------
const issues = [];
const addIssue = (i) => issues.push({ id: `AUTO-${String(issues.length + 1).padStart(3, '0')}`, ...i });

function autoChecks(product, parsed, src) {
  const pid = product.id;
  // 1) Thuộc tính một-giá-trị có nhiều giá trị khác nhau (bỏ qua trường mô tả nhiều dòng như cách dùng, bảo quản)
  const SCALAR = ['name', 'brand', 'brand_country', 'origin', 'manufacturing_place', 'product_line', 'size', 'material', 'base_construction', 'color', 'net_weight', 'packaging', 'capacity', 'shelf_life', 'warranty'];
  for (const [key, list] of Object.entries(parsed.attributes)) {
    if (!SCALAR.includes(key)) continue;
    const vals = [...new Set(list.map((o) => normalize(o.value)))];
    if (vals.length > 1) addIssue({ type: 'conflict', productId: pid, field: key, detail: 'Cùng thuộc tính có nhiều giá trị khác nhau', evidence: list.map((o) => ({ value: o.value, section: o.source.section, quote: o.source.quote })) });
  }
  // 2) Giá trị có đơn vị trong tiêu đề so với phần còn lại
  const titleUnits = unitMentions(parsed.title ?? '');
  for (const tu of titleUnits) {
    const others = [];
    const all = [...parsed.shortBlocks.map((b) => ['short_description', b]), ...parsed.descBlocks.map((b) => ['tab:description', b])];
    for (const [section, b] of all) {
      for (const m of unitMentions(b.text)) if (m.dimension === tu.dimension && m.base !== tu.base) others.push({ section, value: m.raw, quote: b.text });
    }
    if (others.length) addIssue({ type: 'unit_mismatch', productId: pid, field: tu.dimension, detail: `Tiêu đề ghi "${tu.raw}" nhưng nội dung có giá trị ${tu.dimension} khác. Cần người kiểm tra: mô tả cả dòng sản phẩm hay mâu thuẫn thật.`, evidence: others });
  }
  // 2b) Một thuộc tính khối lượng/kích thước nêu nhiều quy cách nhưng trang chỉ có một giá
  for (const key of ['net_weight', 'size', 'packaging']) {
    const uniq = [...new Map((parsed.attributes[key] ?? []).map((o) => [normalize(o.value), o])).values()];
    for (const o of uniq) {
      const vals = new Set(unitMentions(o.value).map((m) => `${m.dimension}:${m.base}`));
      if (vals.size > 1) addIssue({ type: 'price_variant_ambiguity', productId: pid, field: key, detail: `"${o.value}" nêu nhiều quy cách nhưng trang chỉ có một mức giá và không có biến thể; chưa xác định giá ứng với quy cách nào.`, evidence: [{ value: o.value, section: o.source.section, quote: o.source.quote }] });
    }
  }
  // 3) Giá JSON-LD so với giá HTML
  const jl = parsed.price.jsonLd?.price, hp = parsed.price.html;
  if (jl && hp && !hp.allAmounts.includes(jl)) addIssue({ type: 'conflict', productId: pid, field: 'price', detail: `Giá JSON-LD ${jl} không khớp giá HTML "${hp.displayText}"` });
  if (!jl && !hp) addIssue({ type: 'missing', productId: pid, field: 'price', detail: 'Không đọc được giá' });
  // 4) Thiếu thuộc tính bắt buộc
  for (const key of [...REQUIRED.common, ...REQUIRED[product.categoryId]]) {
    if (!parsed.attributes[key]?.length && !parsed.knowledge.some((k) => k.type === key)) {
      addIssue({ type: 'missing', productId: pid, field: key, detail: 'Nguồn không có nhãn rõ ràng cho thuộc tính này' });
    }
  }
  if (!parsed.images.length) addIssue({ type: 'missing', productId: pid, field: 'images', detail: 'Không tìm thấy ảnh gallery' });
  // 5) Quốc gia thương hiệu vs nơi sản xuất
  if (parsed.attributes.brand_country && !parsed.attributes.manufacturing_place) {
    addIssue({ type: 'needs_verification', productId: pid, field: 'manufacturing_place', detail: 'Có quốc gia thương hiệu nhưng nguồn không nêu nơi sản xuất; không được coi quốc gia thương hiệu là xuất xứ hàng hóa.' });
  }
  if (src.containsReplacementChar) addIssue({ type: 'encoding', productId: pid, detail: 'Nội dung chính có ký tự lỗi mã hóa (U+FFFD)' });
}

// ---------- Main ----------
async function main() {
  await mkdir(SNAP, { recursive: true });
  const prevSources = existsSync(path.join(DATA, 'sources.json')) ? JSON.parse(await readFile(path.join(DATA, 'sources.json'), 'utf8')).sources : [];

  const robots = await get(`https://${CONFIG.host}/robots.txt`, { skipRobots: true });
  disallow = robots.body.split('\n').map((l) => /^Disallow:\s*(\S+)/i.exec(l.trim())?.[1]).filter(Boolean);
  await snapshot('robots', robots, robots.body);

  const categories = [];
  const products = [];
  const knowledge = [];
  const assets = [];
  const productTargets = [];

  // Danh mục Gia dụng & Đời sống
  const hwRes = await get(CONFIG.housewareCategory);
  const hwCat = hwRes.body ? parseCategoryPage(hwRes.body) : null;
  const hwSrc = await snapshot('category', hwRes, hwCat ? [`# ${hwCat.title}`, ...hwCat.cards.map((c) => `- ${c.name} | ${c.price?.displayText ?? ''} | ${c.url}`)].join('\n') : null);
  if (hwCat?.hasPagination) addIssue({ type: 'needs_verification', field: 'category', detail: 'Trang danh mục Gia dụng có phân trang; script chỉ đọc trang 1.' });
  if (hwCat?.cards.length) {
    for (const c of hwCat.cards.slice(0, CONFIG.maxHousewareProducts)) productTargets.push({ url: c.url, categoryId: 'gia-dung', listing: c, listingSrc: hwSrc });
    if (hwCat.cards.length > CONFIG.maxHousewareProducts) addIssue({ type: 'limit', detail: `Danh mục Gia dụng có ${hwCat.cards.length} sản phẩm, chỉ thu ${CONFIG.maxHousewareProducts}` });
  } else {
    addIssue({ type: 'unreadable_source', detail: 'Không đọc được danh mục Gia dụng; chỉ thu sản phẩm chỉ định.' });
    productTargets.push(...CONFIG.housewares.map((h) => ({ ...h, listing: null })));
  }

  // Danh mục Food
  const catRes = await get(CONFIG.foodCategory);
  const cat = catRes.body ? parseCategoryPage(catRes.body) : null;
  const catSrc = await snapshot('category', catRes, cat ? [`# ${cat.title}`, ...cat.cards.map((c) => `- ${c.name} | ${c.price?.displayText ?? ''} | ${c.url}`)].join('\n') : null);
  if (cat?.hasPagination) addIssue({ type: 'needs_verification', field: 'category', detail: 'Trang danh mục Food có phân trang; script chỉ đọc trang 1.' });
  if (cat) {
    for (const c of cat.cards.slice(0, CONFIG.maxFoodProducts)) productTargets.push({ url: c.url, categoryId: 'food', listing: c, listingSrc: catSrc });
    if (cat.cards.length > CONFIG.maxFoodProducts) addIssue({ type: 'limit', detail: `Danh mục có ${cat.cards.length} sản phẩm, chỉ thu ${CONFIG.maxFoodProducts}` });
  }

  for (const t of productTargets) {
    const res = await get(t.url);
    const parsed = res.status === 200 ? parseProductPage(res.body, { id: `product:${slugOf(t.url)}`, url: t.url }, t.categoryId) : null;
    const src = await snapshot('product', res, parsed?.mainText ?? null);
    const id = slugOf(t.url);
    if (!parsed || !parsed.title) {
      addIssue({ type: 'unreadable_source', productId: id, detail: `Không đọc được trang sản phẩm (${src.error ?? 'không thấy tiêu đề'})` });
      products.push({ id, slug: id, status: 'draft', categoryId: t.categoryId, sourceUrl: t.url, readable: false, name: t.listing?.name ? { value: t.listing.name, source: { sourceId: t.listingSrc.id, url: t.listingSrc.url, section: 'category_listing' } } : null, attributes: {}, priceObservations: [], imageAssetIds: [], knowledgeIds: [], review: { status: 'draft', approvedBy: null, approvedAt: null } });
      continue;
    }
    const breadcrumbCat = parsed.breadcrumb?.itemListElement?.find((x) => String(x.position) === '2')?.item;
    const product = {
      id, slug: id, status: 'draft', categoryId: t.categoryId, sourceUrl: t.url, readable: true,
      name: { value: parsed.title, source: { sourceId: src.id, url: src.url, section: 'title' } },
      sourceCategory: breadcrumbCat ? { name: cleanText(breadcrumbCat.name), url: breadcrumbCat['@id'], source: { sourceId: src.id, url: src.url, section: 'jsonld:BreadcrumbList' } } : null,
      description: {
        short: parsed.shortBlocks,
        long: parsed.descBlocks,
        source: { sourceId: src.id, url: src.url, sections: ['short_description', 'tab:description'] },
      },
      attributes: parsed.attributes,
      priceObservations: [],
      imageAssetIds: [],
      knowledgeIds: [],
      review: { status: 'draft', approvedBy: null, approvedAt: null },
    };
    const p = parsed.price;
    if (p.html || p.jsonLd) {
      product.priceObservations.push({
        status: 'survey_snapshot', isCurrentPrice: false,
        amount: p.html?.saleAmount ?? p.html?.regularAmount ?? p.jsonLd?.price ?? null,
        regularAmount: p.html?.regularAmount ?? null, saleAmount: p.html?.saleAmount ?? null,
        currency: p.jsonLd?.currency ?? 'VND', displayText: p.html?.displayText ?? null,
        availability: p.jsonLd?.availability ?? null, stockText: p.stockText,
        appliesTo: { variant: null, packaging: null, confirmed: false },
        observedAt: src.fetchedAt, source: { sourceId: src.id, url: src.url, section: 'summary.price + jsonld:Offer' },
      });
    }
    if (t.listing?.price) {
      product.priceObservations.push({
        status: 'survey_snapshot', isCurrentPrice: false,
        amount: t.listing.price.saleAmount ?? t.listing.price.regularAmount ?? null,
        regularAmount: t.listing.price.regularAmount, saleAmount: t.listing.price.saleAmount,
        currency: 'VND', displayText: t.listing.price.displayText, availability: null, stockText: null,
        appliesTo: { variant: null, packaging: null, confirmed: false },
        observedAt: t.listingSrc.fetchedAt, source: { sourceId: t.listingSrc.id, url: t.listingSrc.url, section: 'category_listing' },
      });
    }
    parsed.images.forEach((img, n) => {
      const aid = `${id}--img-${n + 1}`;
      assets.push({
        id: aid, productId: id, url: img.url, role: img.role, alt: img.alt, caption: img.caption,
        contentNote: img.alt ? `Theo thuộc tính alt: "${img.alt}" (chưa xem trực tiếp nội dung ảnh)` : 'Chưa có mô tả; cần người xem ảnh',
        width: img.width, height: img.height, dimensionSource: img.width ? 'html_attributes' : null,
        usageStatus: 'pending_review', contentVerified: false,
        source: { sourceId: src.id, url: src.url, section: img.section },
      });
      product.imageAssetIds.push(aid);
    });
    parsed.knowledge.forEach((k, n) => {
      const kid = `${id}--${k.type}-${n + 1}`;
      knowledge.push({
        id: kid, type: k.type, productId: id, policyKind: null, title: k.title, content: k.lines.join('\n'),
        status: 'draft', review: { approvedBy: null, approvedAt: null },
        source: { sourceId: src.id, url: src.url, section: k.section ?? 'tab:description', blockRange: [k.from, k.to] },
      });
      product.knowledgeIds.push(kid);
    });
    autoChecks(product, parsed, src);
    products.push(product);
  }

  // Chính sách
  const policyTargets = [...CONFIG.policies];
  const discovered = [];
  for (let i = 0; i < policyTargets.length; i++) {
    const t = policyTargets[i];
    const res = await get(t.url);
    const parsed = res.status === 200 ? parsePolicyPage(res.body) : null;
    const src = await snapshot('policy', res, parsed ? `# ${parsed.title}\n${blocksToText(parsed.blocks)}` : null);
    src.policyKind = t.kind;
    src.discoveredFrom = t.discoveredFrom ?? null;
    if (!parsed) { addIssue({ type: 'unreadable_source', field: `policy:${t.kind}`, detail: `Không đọc được ${t.url} (${src.error})` }); continue; }
    // Liên kết chính sách tìm thấy thực tế trong trang Hỗ trợ (không tự tạo URL)
    if (t.kind === 'support') {
      for (const l of [...new Set(parsed.links)]) {
        if (!/chinh-sach|doi-tra|hoan-tien|kiem-tra|bao-hanh/.test(l)) continue;
        if (policyTargets.some((x) => x.url === l) || discovered.length >= CONFIG.maxDiscoveredPolicies) continue;
        discovered.push(l);
        policyTargets.push({ url: l, kind: `discovered:${slugOf(l)}`, discoveredFrom: t.url });
      }
    }
    // Tách theo tiêu đề
    let cur = null;
    const sections = [];
    parsed.blocks.forEach((b, n) => {
      if (b.type === 'heading') { cur = { title: b.text, lines: [], from: n, to: n }; sections.push(cur); }
      else { if (!cur) { cur = { title: parsed.title ?? t.kind, lines: [], from: n, to: n }; sections.push(cur); } cur.lines.push(b.type === 'li' ? `- ${b.text}` : b.text); cur.to = n; }
    });
    let n = 0;
    const seen = new Set();
    for (const s of sections.filter((x) => x.lines.length)) {
      n++;
      // Trang "Về HWIN": bố cục tách số liệu khỏi nhãn (ví dụ mục "NĂM" chứa "150+" của nhân sự), có video, tin sự kiện
      // và khối lặp lại. Chỉ giữ mục có nội dung đọc được; bỏ số liệu lệch nhãn, video, tin tức và bản trùng.
      if (t.kind === 'about') {
        // Tách chữ bị dính do bố cục ("đỉnh caoKhông", "HWIN GroupHương Chất") thành câu riêng.
        s.lines = s.lines.map((l) => l.replace(/(\p{Ll})(\p{Lu})/gu, '$1. $2'));
        const title = normalize(s.title);
        const text = s.lines.join(' ');
        // Ô số liệu riêng lẻ ("NĂM" | "150+"...) bị lệch nhãn với số: bỏ (khối tổng ở đầu trang giữ đúng thứ tự).
        const statLabel = /^(nam|nhan su|tinh thanh|khach hang)$/.test(title);
        const junk = /video|ky niem|hoi thao/.test(title) || text.replace(/[^\p{L}]/gu, '').length < 20;
        const key = `${title}|${normalize(text).slice(0, 80)}`;
        if (statLabel || junk || seen.has(key)) {
          console.log(`Về HWIN: bỏ mục "${s.title}" (ô số liệu lệch nhãn / video / tin sự kiện / trùng)`);
          continue;
        }
        seen.add(key);
      }
      const isFaq = /cau hoi|hoi dap|faq/.test(normalize(s.title));
      if (isFaq) {
        // Ghép cặp câu hỏi (dòng kết thúc bằng "?") với các dòng trả lời ngay sau
        const pairs = [];
        for (const line of s.lines) {
          const l = line.replace(/^- /, '');
          if (l.trim().endsWith('?')) pairs.push({ q: l.trim(), a: [] });
          else if (pairs.length) pairs[pairs.length - 1].a.push(l);
        }
        pairs.forEach((pr, j) => knowledge.push({
          id: `policy-${slugOf(t.url)}--faq-${j + 1}`, type: 'faq', productId: null, policyKind: t.kind,
          title: pr.q, content: pr.a.join('\n'), status: 'draft', review: { approvedBy: null, approvedAt: null },
          source: { sourceId: src.id, url: src.url, section: `main > ${s.title}`, blockRange: [s.from, s.to] },
        }));
        if (pairs.length) continue;
      }
      knowledge.push({
        id: `policy-${slugOf(t.url)}--${n}`, type: isFaq || s.title.trim().endsWith('?') ? 'faq' : 'policy', productId: null, policyKind: t.kind,
        title: s.title, content: s.lines.join('\n'), status: 'draft', review: { approvedBy: null, approvedAt: null },
        source: { sourceId: src.id, url: src.url, section: `main > ${s.title}`, blockRange: [s.from, s.to] },
      });
    }
  }

  // Danh mục
  const pan = products.find((p) => p.categoryId === 'gia-dung');
  categories.push({
    id: 'gia-dung', slug: 'gia-dung', status: 'draft', name: hwCat?.title ?? pan?.sourceCategory?.name ?? 'Gia dụng & Đời sống',
    sourceCategoryUrl: CONFIG.housewareCategory,
    productIds: products.filter((p) => p.categoryId === 'gia-dung').map((p) => p.id),
    source: hwCat ? { sourceId: hwSrc.id, url: hwSrc.url, section: 'products_grid' } : pan?.sourceCategory?.source ?? null,
  });
  categories.push({
    id: 'food', slug: 'food', status: 'draft', name: cat?.title ?? 'Food', sourceCategoryUrl: CONFIG.foodCategory,
    productIds: products.filter((p) => p.categoryId === 'food').map((p) => p.id),
    source: { sourceId: catSrc.id, url: catSrc.url, section: 'products_grid' },
  });

  // So sánh với lần chạy trước
  for (const s of sources) {
    const prev = prevSources.find((x) => x.id === s.id);
    s.changedSincePrevious = prev ? (prev.contentSha256 !== s.contentSha256) : null;
  }

  const meta = { generatedAt: new Date().toISOString(), generator: 'scripts/hwin/collect.mjs', status: 'draft', pagesFetched: pageCount, limits: { maxPages: CONFIG.maxPages, timeoutMs: CONFIG.timeoutMs, retries: CONFIG.retries, delayMs: CONFIG.delayMs } };
  const w = (f, obj) => writeFile(path.join(DATA, f), JSON.stringify(obj, null, 2) + '\n');
  await w('sources.json', { meta, robotsDisallow: disallow, sources, fetchLog });
  await w('categories.draft.json', { meta, categories });
  await w('products.draft.json', { meta, products });
  await w('knowledge.draft.json', { meta, knowledge });
  await w('assets.draft.json', { meta, assets });
  await w('checks.auto.json', { meta, issues });
  await writeFile(path.join(ROOT, 'docs', 'SOURCE_REGISTER.md'), renderRegister(meta, sources, discovered));

  console.log(`Trang đã tải: ${pageCount}/${CONFIG.maxPages}`);
  console.log(`Danh mục: ${categories.length}, sản phẩm: ${products.length}, tri thức: ${knowledge.length}, ảnh: ${assets.length}, vấn đề tự động: ${issues.length}`);
  const bad = sources.filter((s) => !s.readable && s.kind !== 'robots');
  if (bad.length) console.log('Nguồn không đọc được:', bad.map((s) => s.url).join(', '));
}

function renderRegister(meta, sources, discovered) {
  const rows = sources.map((s) =>
    `| \`${s.id}\` | ${s.kind}${s.policyKind ? ` (${s.policyKind})` : ''} | ${s.url} | ${s.httpStatus ?? '—'} | ${s.readable ? 'có' : '**không**'} | ${s.fetchedAt} | \`${s.contentSha256 ? s.contentSha256.slice(0, 16) : '—'}\` | ${s.snapshotText ?? '—'} | ${s.changedSincePrevious === null ? 'lần đầu' : s.changedSincePrevious ? '**đổi**' : 'không đổi'} |`);
  return `# SOURCE REGISTER

> File này được sinh tự động bởi \`${meta.generator}\` lúc ${meta.generatedAt}. Không sửa tay; chạy lại script để cập nhật.
> Bản đầy đủ (kèm \`rawSha256\`, log truy cập) nằm ở \`data/sources.json\`.

- Phạm vi: chỉ host \`hwingroup.com\`, tuân thủ robots.txt, tối đa ${meta.limits.maxPages} trang/lần chạy, timeout ${meta.limits.timeoutMs / 1000}s, thử lại ${meta.limits.retries} lần, nghỉ ${meta.limits.delayMs}ms giữa các request.
- Số trang đã tải lần này: ${meta.pagesFetched}.
- \`contentSha256\`: SHA-256 của nội dung chính đã trích (file \`.main.txt\`), dùng để phát hiện nguồn thay đổi. \`rawSha256\` (HTML gốc) thay đổi theo mỗi lần tải do nonce/cache nên không dùng để so sánh.
- Toàn bộ dữ liệu trích từ các nguồn dưới đây có trạng thái **draft**. Giá/tồn kho là **giá khảo sát tại thời điểm tải**, không phải giá hiện hành.
- Liên kết chính sách được phát hiện trong trang Hỗ trợ (không tự tạo URL): ${discovered.length ? discovered.join(', ') : 'không có'}.

| ID nguồn | Loại | URL | HTTP | Đọc được | Thời điểm lấy (UTC) | contentSha256 (16 ký tự đầu) | Snapshot | So với lần trước |
|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}
`;
}

main().catch((e) => { console.error('LỖI:', e); process.exit(1); });
