// Helpers không phụ thuộc thư viện ngoài (Node >= 20).
import { createHash } from 'node:crypto';

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export const normalize = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/\s+/g, ' ').trim();

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  times: '×', deg: '°', copy: '©', reg: '®', trade: '™', bull: '•', middot: '·',
};
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export const cleanText = (s) => decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Trả về outerHTML của phần tử bắt đầu tại vị trí `start` (đếm thẻ cùng tên để tìm thẻ đóng). */
export function extractElement(html, start) {
  const m = /^<([a-zA-Z0-9]+)/.exec(html.slice(start, start + 40));
  if (!m) return null;
  const tag = m[1].toLowerCase();
  const re = new RegExp(`<(/?)${tag}\\b[^>]*?(/?)>`, 'gi');
  re.lastIndex = start;
  let depth = 0, t;
  while ((t = re.exec(html))) {
    if (t[2] === '/') continue;
    depth += t[1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(start, re.lastIndex);
  }
  return html.slice(start); // không cân bằng: trả phần còn lại
}

/** Tìm phần tử đầu tiên có class chứa `cls` (khớp nguyên từ), bắt đầu từ `from`. */
export function findByClass(html, cls, from = 0) {
  const re = new RegExp(`<([a-zA-Z0-9]+)\\b[^>]*\\bclass="[^"]*(?<![\\w-])${cls.replace(/[-]/g, '\\-')}(?![\\w-])[^"]*"`, 'g');
  re.lastIndex = from;
  const m = re.exec(html);
  if (!m) return null;
  return { index: m.index, html: extractElement(html, m.index) };
}

export function findAllByClass(html, cls) {
  const out = [];
  let from = 0, r;
  while ((r = findByClass(html, cls, from))) { out.push(r); from = r.index + r.html.length; }
  return out;
}

export function removeByClass(html, cls) {
  let r;
  while ((r = findByClass(html, cls))) html = html.slice(0, r.index) + html.slice(r.index + r.html.length);
  return html;
}

export function attr(tagHtml, name) {
  const m = new RegExp(`\\b${name}="([^"]*)"`, 'i').exec(tagHtml);
  return m ? decodeEntities(m[1]) : null;
}

/** Chuyển HTML thành danh sách khối {type: heading|li|p, level?, text, path}. */
export function htmlToBlocks(fragment) {
  let h = fragment
    .replace(/<(script|style|noscript|svg|form|button|select|textarea|iframe)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, l) => `\n\u0001H${l}\u0002`).replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<summary\b[^>]*>/gi, '\n\u0001H3\u0002').replace(/<\/summary>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n\u0001LI\u0002').replace(/<\/li>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(p|div|tr|ul|ol|table|tbody|thead|section|figure|figcaption|blockquote|article)\b[^>]*>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<[^>]+>/g, '');
  h = decodeEntities(h);
  const blocks = [];
  const stack = [];
  for (let raw of h.split('\n')) {
    let type = 'p', level;
    const mk = /^\s*\u0001(H(\d)|LI)\u0002/.exec(raw);
    if (mk) { raw = raw.slice(mk[0].length); if (mk[2]) { type = 'heading'; level = +mk[2]; } else type = 'li'; }
    const text = raw.replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ').replace(/\s*\|\s*$/, '').trim();
    if (!text) continue;
    // Đoạn văn viết HOA toàn bộ, ngắn, không có ":" được coi là tiêu đề giả (level 6)
    if (type === 'p' && text.length < 80 && !text.includes(':') && /\p{Lu}/u.test(text) && text === text.toUpperCase()) {
      type = 'heading'; level = 6;
    }
    if (type === 'heading') {
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, text });
      blocks.push({ type, level, text, path: stack.slice(0, -1).map((s) => s.text) });
    } else {
      blocks.push({ type, text, path: stack.map((s) => s.text) });
    }
  }
  return blocks;
}

export const blocksToText = (blocks) =>
  blocks.map((b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${b.text}` : b.type === 'li' ? `- ${b.text}` : b.text)).join('\n');

/** Đọc số tiền VND từ HTML giá WooCommerce. */
export function parsePriceHtml(priceHtml) {
  if (!priceHtml) return null;
  const amounts = (h) => [...h.matchAll(/woocommerce-Price-amount[\s\S]*?<bdi>([\s\S]*?)<\/bdi>/g)]
    .map((m) => Number(cleanText(m[1]).replace(/[^\d]/g, ''))).filter((n) => n > 0);
  const del = /<del\b[\s\S]*?<\/del>/i.exec(priceHtml);
  const ins = /<ins\b[\s\S]*?<\/ins>/i.exec(priceHtml);
  const all = amounts(priceHtml);
  return {
    displayText: cleanText(priceHtml.replace(/<span class="screen-reader-text"[\s\S]*?<\/span>/g, '')),
    regularAmount: del ? amounts(del[0])[0] ?? null : all.length === 1 ? all[0] : null,
    saleAmount: ins ? amounts(ins[0])[0] ?? null : null,
    allAmounts: all,
  };
}

/** Các giá trị có đơn vị đo (cm, g, kg, ml, l...) trong một chuỗi. */
export function unitMentions(text) {
  const re = /(\d+(?:[.,]\d+)?)\s*(cm|mm|gr|gram|g|kg|ml|lít|lit|l)(?![\p{L}\p{N}])/giu;
  const dim = { cm: 'length', mm: 'length', gr: 'mass', gram: 'mass', g: 'mass', kg: 'mass', ml: 'volume', 'lít': 'volume', lit: 'volume', l: 'volume' };
  const toBase = { cm: 10, mm: 1, gr: 1, gram: 1, g: 1, kg: 1000, ml: 1, 'lít': 1000, lit: 1000, l: 1000 };
  return [...text.matchAll(re)].map((m) => {
    const u = m[2].toLowerCase();
    const n = Number(m[1].replace(',', '.'));
    return { raw: m[0], dimension: dim[u], base: Math.round(n * toBase[u] * 1000) / 1000 };
  });
}
