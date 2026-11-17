import { normalizeSearchText } from '@/lib/search';

/**
 * Xử lý văn bản cho truy xuất. Mọi so khớp đều trên văn bản đã bỏ dấu (normalizeSearchText),
 * nên "muối"/"muoi", "đen"/"den" là như nhau.
 */

/** Từ dừng: không mang nghĩa tìm kiếm. So khớp chỉ những từ này KHÔNG được coi là liên quan. */
const STOPWORDS = new Set(
  (
    'a ah ai anh ba bao bi cai cac cach can cho chi chu co con cua da dang de di do duoc gi gio ha hay hoi ' +
    'khi khong la lam len loai luc minh mot nao nay neu nhe nhieu nhu nhung oi o qua ra roi sao se shop the thi tren ' +
    'toi trong tu va vay ve voi vui xin em ban ad hwin san pham mon'
  ).split(' '),
);
// Không đưa "bo" (bò), "den" (đen), "hang" (hàng) vào từ dừng: chúng là tên món hoặc từ khóa chính sách.

/**
 * Từ đồng nghĩa do người biên tập (cụm đã bỏ dấu): cụm khách hay dùng -> cụm có trong dữ liệu.
 * Cụm khách dùng được THAY bằng cụm trong dữ liệu (áp dụng một lần, theo thứ tự; cụm dài đặt trước cụm ngắn).
 * Chỉ thêm cụm đã kiểm tra với dữ liệu thật; không suy rộng.
 */
export const SYNONYMS: ReadonlyArray<readonly [string, string]> = [
  // Tên món
  ['thit heo', 'lon'],
  ['heo', 'lon'],
  ['lon den gac bep', 'lon den khoi'],
  ['cha bong', 'ruoc'],
  ['com chay', 'com'],
  // Tên sản phẩm viết liền "PHOMAI"; khách viết "phô mai" (phát hiện khi đánh giá chatbot).
  ['pho mai', 'phomai'],
  ['bo kho', 'bo xuyen tieu'],
  ['muoi tieu', 'muoi xuyen tieu'],
  ['muoi cham', 'muoi xuyen tieu'],
  ['chao inox', 'chao'],
  ['chao vang', 'chao'],
  // Cách hỏi
  ['date', 'han su dung'],
  ['hsd', 'han su dung'],
  ['de duoc bao lau', 'bao quan'],
  ['cat giu', 'bao quan'],
  ['tu lanh', 'bao quan'],
  ['lam tu gi', 'thanh phan'],
  ['nguyen lieu', 'thanh phan'],
  ['bao nhieu gram', 'trong luong'],
  ['bao nhieu gr', 'trong luong'],
  ['nang bao nhieu', 'trong luong'],
  ['ship', 'giao hang'],
  ['van chuyen', 'giao hang'],
  ['tra hang', 'doi tra'],
  ['hoan tien', 'doi tra'],
  ['tra tien', 'thanh toan'],
  ['cod', 'thanh toan'],
  ['chuyen khoan', 'thanh toan'],
  ['kiem hang', 'kiem tra hang'],
];

/** Ý định câu hỏi -> trường thuộc tính và loại tri thức tương ứng. Thuộc tính chính xác được ưu tiên. */
const INTENTS: ReadonlyArray<{ phrases: string[]; fields: string[]; knowledgeTypes: string[] }> = [
  { phrases: ['bep tu', 'bep gas', 'bep dien', 'loai bep', 'dung bep'], fields: ['stove_types'], knowledgeTypes: [] },
  { phrases: ['chat lieu', 'inox', 'lam bang'], fields: ['material', 'base_construction'], knowledgeTypes: [] },
  { phrases: ['kich thuoc', 'size', 'cm', 'duong kinh'], fields: ['size'], knowledgeTypes: [] },
  { phrases: ['thanh phan', 'di ung', 'chat bao quan'], fields: ['ingredients', 'allergens', 'ingredient_ratio', 'preservative_claim'], knowledgeTypes: [] },
  { phrases: ['trong luong', 'khoi luong', 'gram', 'quy cach', 'dong goi'], fields: ['net_weight', 'packaging'], knowledgeTypes: [] },
  { phrases: ['huong vi', 'vi', 'cay', 'man', 'ngot'], fields: ['flavor'], knowledgeTypes: [] },
  { phrases: ['bao quan'], fields: ['storage'], knowledgeTypes: ['STORAGE'] },
  { phrases: ['han su dung'], fields: ['shelf_life'], knowledgeTypes: ['SHELF_LIFE'] },
  { phrases: ['cach dung', 'su dung', 'an kem', 'che bien', 'nau mon'], fields: ['usage'], knowledgeTypes: ['USAGE'] },
  { phrases: ['bao hanh'], fields: ['warranty'], knowledgeTypes: [] },
  { phrases: ['xuat xu', 'san xuat', 'nuoc nao', 'cua nuoc'], fields: ['origin', 'manufacturing_place', 'brand_country', 'manufacturer'], knowledgeTypes: [] },
  { phrases: ['canh bao', 'luu y'], fields: ['warning'], knowledgeTypes: ['WARNING'] },
];

/**
 * Từ ghép (đã bỏ dấu) được giữ thành MỘT token, cả trong câu hỏi lẫn nội dung:
 * "bảo hành" -> "bao_hanh", để không khớp nhầm "hành" (hành lá) hay bị bỏ vì "bảo" là từ dừng.
 * Cụm dài đặt trước cụm ngắn.
 */
const COMPOUNDS = [
  'han su dung', 'kiem tra hang', 'chinh sach', 'chinh hang', 'bao hanh', 'bao quan', 'giao hang', 'doi tra', 'hoan tien',
  'thanh toan', 'huong dan', 'thanh phan', 'khoi luong', 'trong luong', 'quy cach', 'xuat xu', 'san xuat', 'chat lieu',
  'kich thuoc', 'huong vi', 'canh bao', 'su dung', 'tu lanh', 'ngan dong', 'ngan mat', 'bao mat', 'van chuyen',
  // "dung tích" trong tên sản phẩm (nồi 11,35L) không được biến "dùng" (từ hỏi) thành từ nhận diện sản phẩm.
  'dung tich',
].map((phrase) => [phrase, phrase.replace(/ /g, '_')] as const);

/** Văn bản đã chuẩn hóa -> các token, với từ ghép đã nối. */
export function tokenize(normalized: string): string[] {
  let text = ` ${normalized} `;
  for (const [phrase, token] of COMPOUNDS) text = text.replaceAll(` ${phrase} `, ` ${token} `);
  return text.trim().split(' ').filter(Boolean);
}

/**
 * Từ không dùng để nhận diện sản phẩm: từ hỏi, từ chỉ ý định mua / giá / giao hàng, cách viết tắt phổ biến.
 * "chao co dung bep tu ko" -> chỉ còn "chao" để tìm sản phẩm.
 */
const QUESTION_WORDS = [
  'ko', 'k', 'khg', 'kh', 'hok', 'hem', 'dc', 'bn', 'bnhieu', 'dung', 'mua', 'ngay', 'gia', 'tien', 'hang', 'loai', 'tim', 'muon', 'can',
  'tam', 'khoang', 'duoi', 'tren', 'nghin', 'ngan', 'trieu', 're', 'dat', 'ship', 'giao', 'tot', 'ngon', 'nen', 'thu', 'lieu',
];
export const NON_PRODUCT_WORDS: ReadonlySet<string> = new Set([
  ...QUESTION_WORDS,
  ...INTENT_WORDS(),
]);
function INTENT_WORDS(): string[] {
  return INTENTS.flatMap((i) => i.phrases.flatMap((p) => [...p.split(' '), p.replace(/ /g, '_')]));
}

/** Khoảng cách chỉnh sửa <= 1 (thêm, bớt, thay một ký tự). Dùng sửa lỗi gõ cho từ dài từ 4 ký tự. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

export type QueryAnalysis = {
  /** Văn bản đã chuẩn hóa và mở rộng đồng nghĩa. */
  normalized: string;
  /** Từ có nghĩa (đã bỏ từ dừng), dùng để tính độ phủ. */
  terms: string[];
  /** Trường thuộc tính mà câu hỏi nhắm tới. */
  fields: string[];
  knowledgeTypes: string[];
};

const containsPhrase = (haystack: string, phrase: string) => ` ${haystack} `.includes(` ${phrase} `);

export function analyzeQuery(query: string): QueryAnalysis {
  let normalized = normalizeSearchText(query);
  for (const [from, to] of SYNONYMS) {
    if (containsPhrase(normalized, from)) normalized = ` ${normalized} `.replace(` ${from} `, ` ${to} `).trim();
  }
  const terms = [...new Set(tokenize(normalized).filter((w) => !STOPWORDS.has(w)))];

  const fields = new Set<string>();
  const knowledgeTypes = new Set<string>();
  for (const intent of INTENTS) {
    if (intent.phrases.some((p) => containsPhrase(normalized, p))) {
      intent.fields.forEach((f) => fields.add(f));
      intent.knowledgeTypes.forEach((k) => knowledgeTypes.add(k));
    }
  }
  return { normalized, terms, fields: [...fields], knowledgeTypes: [...knowledgeTypes] };
}

/** Tập token của một văn bản (đã chuẩn hóa, nối từ ghép). */
export const tokenSet = (text: string): Set<string> => new Set(tokenize(normalizeSearchText(text)));

/** Các từ trong `terms` xuất hiện nguyên token trong văn bản. */
export function matchedTerms(terms: string[], text: string | Set<string>): string[] {
  const words = typeof text === 'string' ? tokenSet(text) : text;
  return terms.filter((t) => words.has(t));
}
