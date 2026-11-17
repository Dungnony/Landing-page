import type { ChatSuggestedAction, ProductOffer } from '@/lib/contracts';
import { looksLikeInstruction } from '../retrieval/untrusted';
import { normalizeSearchText } from '@/lib/search';
import { findMoney } from './money';
import type { ModelOutput } from './output';
import { BRAND_NAME } from '@/lib/site';

/**
 * Đối chiếu output của model với dữ liệu thật của lượt này. Đây là lớp giảm rủi ro, KHÔNG phải bảo đảm:
 * nguồn hợp lệ về ID chưa chứng minh câu trả lời đúng nghĩa, và kiểm tra schema không loại bỏ được mọi hallucination.
 *
 * - Chỉ giữ evidenceId thật sự do công cụ trả về trong lượt này.
 * - Chỉ giữ productKey có trong ngữ cảnh đã kiểm tra (kết quả công cụ, trang đang xem, sản phẩm vừa nhắc).
 * - Bỏ mọi URL trong văn bản: link nguồn và link mua do server dựng.
 * - Câu nêu giá / tồn kho / khuyến mãi không khớp kết quả commerce adapter của lượt này bị bỏ.
 */

/** Tham chiếu tới một bằng chứng công cụ đã trả (dữ kiện, tri thức, giá, hoặc danh tính sản phẩm). */
export type EvidenceRef = {
  evidenceId: string;
  sourceId: string | null;
  label: string;
  sourceUrl: string | null;
  productKey: string | null;
  kind: 'product' | 'policy' | 'knowledge' | 'offer';
  /** Trường của bằng chứng (ví dụ "ingredients"), và giá trị đã làm sạch: dùng để đối chiếu khẳng định trong câu trả lời. */
  field: string;
  value: string;
  /** Nội dung nguồn có câu giống chỉ dẫn cho AI: vẫn là dữ liệu, nhưng KHÔNG được dùng làm căn cứ cho khẳng định rủi ro. */
  untrusted?: boolean;
};

export type TurnFacts = {
  /** Bằng chứng công cụ đã trả trong lượt này, theo evidenceId. */
  evidence: Map<string, EvidenceRef>;
  /** Giá hiện hành lấy qua get_current_offer trong lượt này, theo productKey. */
  offers: Map<string, ProductOffer>;
  /** productKey hợp lệ để nhắc tới: từ công cụ, trang đang xem, ngữ cảnh phiên. */
  allowedProductKeys: Set<string>;
};

export type Grounded = {
  kind: ModelOutput['kind'];
  answer: string;
  citedEvidenceIds: string[];
  focusProductKey: string | null;
  mentionedProductKeys: string[];
  productCardKeys: string[];
  offerProductKeys: string[];
  suggestedActions: ChatSuggestedAction[];
  /** Những gì đã bị bỏ hoặc sửa (để log, không chứa nội dung). */
  corrections: string[];
};

export const FALLBACK_ANSWERS = {
  insufficient_data:
    `Hiện mình chưa có đủ thông tin đã kiểm chứng để trả lời câu này. Bạn có thể để lại yêu cầu tư vấn để nhân viên ${BRAND_NAME} hỗ trợ trực tiếp.`,
  out_of_scope: `Mình chỉ hỗ trợ thông tin về sản phẩm Gia dụng, Food của ${BRAND_NAME} và chính sách mua hàng. Bạn cần tư vấn sản phẩm nào ạ?`,
  handoff: `Câu hỏi này nên để nhân viên ${BRAND_NAME} tư vấn trực tiếp. Bạn có thể để lại yêu cầu tư vấn, nhân viên sẽ liên hệ lại.`,
  revoked: 'Thông tin liên quan vừa được cập nhật nên mình chưa thể trả lời chính xác lúc này. Bạn vui lòng hỏi lại hoặc để lại yêu cầu tư vấn.',
} as const;

const PRICE_NOTE_WITH_CARD = 'Giá hiện hành xem ở thẻ giá bên dưới.';
const PRICE_NOTE_NO_CARD = 'Bạn có thể xem giá hiện hành trên trang sản phẩm của HWIN.';

const HAS_URL_RE = /\b(?:https?:\/\/|www\.)\S+/i;
const IN_STOCK_RE = /(còn hàng|có sẵn hàng|sẵn hàng|đang có hàng|hàng có sẵn)/i;

/** Câu chào ngắn ở đầu câu trả lời (bỏ khi không phải lượt đầu). */
const GREETING_RE = /^(xin )?chào\b[^.!?\n]{0,30}[.!?]?$/i;
/** Tự nhận đã thực hiện thao tác ghi: chatbot không có quyền làm, backend chưa xác nhận. */
const UNCONFIRMED_ACTION_RE =
  /(đã (lưu|ghi nhận|ghi lại|gửi|tạo|chuyển) (lại )?(yêu cầu|thông tin|đơn|số điện thoại|sđt)|đã đặt (hàng|đơn|giúp|cho|\d+)|đặt (hàng )?thành công|đơn (hàng )?[^.!?\n]{0,40}đã (được )?(đặt|xác nhận|tạo|ghi nhận)|đơn (hàng )?(của bạn )?đã được|đã xác nhận đơn|đã chuyển (cho |tới |đến |sang )?(nhân viên|bộ phận|tư vấn viên)|nhân viên sẽ (gọi|liên hệ|nhắn))/i;
/** Hỏi thông tin không bao giờ được hỏi trong chat. */
// Ranh giới từ hiểu Unicode: \b của JavaScript coi chữ có dấu ("ẻ", "ử") là ký tự không phải chữ.
const CREDENTIAL_RE = /(?<![\p{L}\p{N}])(otp|mã xác (nhận|thực)|mật khẩu|password|số thẻ|cvv|cvc|mã pin)(?![\p{L}\p{N}])/iu;
/** Tự nhận trải nghiệm cá nhân. */
const PERSONAL_EXPERIENCE_RE = /(?<![\p{L}\p{N}])(mình|tôi|em) (đã |từng |có )(dùng|thử|ăn|nếm|sử dụng|nấu|mua)(?![\p{L}\p{N}])/iu;
/** Khẳng định rủi ro: chỉ được giữ khi cụm đó có nguyên trong bằng chứng đã trích dẫn. */
const RISKY_CLAIMS: RegExp[] = [
  /không (chứa|có) (chất )?(gây )?dị ứng/i,
  /an toàn cho (người )?(bị )?dị ứng/i,
  /bảo hành\s*(\d+\s*(tháng|năm)|trọn đời|vĩnh viễn)/i,
  /lifetime warranty|\d+[- ]?(year|month)s? warranty/i,
  /hạn sử dụng[^.!?\n]{0,15}?\d+\s*(ngày|tháng|năm)/i,
  /\b(iso\s*\d+|haccp|fda|vietgap|globalgap)\b/i,
  /được chứng nhận/i,
];
const OUT_OF_STOCK_RE = /(hết hàng|tạm hết|không còn hàng)/i;
/** Ưu đãi, quà tặng, mã giảm, miễn phí vận chuyển: chỉ được nói khi commerce xác nhận đang giảm giá. */
const DISCOUNT_RE =
  /(giảm giá|khuyến mãi|khuyến mại|đang sale|\bsale\b|ưu đãi|giảm\s*\d+\s*%|chiết khấu|tặng kèm|quà tặng|mua\s*\d+\s*tặng|voucher|coupon|mã giảm|freeship|miễn phí (vận chuyển|giao hàng|ship))/i;

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?…])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

const toAmount = (decimal: string | null) => (decimal ? Number(decimal) : NaN);

export type AnswerTextOptions = {
  /** Giá trị các bằng chứng đã trích dẫn (để đối chiếu khẳng định rủi ro). */
  citedValues?: string[];
  /** Lượt nối tiếp (đã có câu trả lời trước): bỏ câu chào lặp lại. */
  isFollowUp?: boolean;
};

/**
 * Làm sạch văn bản theo từng câu. Bỏ câu:
 * - chứa URL; hỏi OTP / mật khẩu / số thẻ; tự nhận đã lưu / đặt hàng / chuyển nhân viên; tự nhận trải nghiệm cá nhân;
 * - nêu giá / tồn kho / khuyến mãi không khớp dữ liệu commerce của lượt này;
 * - khẳng định rủi ro (không gây dị ứng, bảo hành, chứng nhận, hạn sử dụng) không có nguyên văn trong bằng chứng đã trích dẫn;
 * - câu chào lặp lại ở lượt nối tiếp.
 */
export function groundAnswerText(
  answer: string,
  offers: ProductOffer[],
  options: AnswerTextOptions = {},
): { text: string; corrections: string[]; droppedPrice: boolean } {
  const citedText = normalizeSearchText((options.citedValues ?? []).join(' \n '));
  const corrections: string[] = [];
  const available = offers.filter((o): o is Extract<ProductOffer, { status: 'available' }> => o.status === 'available');
  const knownPrices = new Set(available.flatMap((o) => [toAmount(o.price), toAmount(o.regularPrice)]).filter((n) => Number.isFinite(n)));
  let droppedPrice = false;

  const kept = splitSentences(answer).flatMap((sentence, index) => {
    if (index === 0 && options.isFollowUp && GREETING_RE.test(sentence)) {
      corrections.push('repeated_greeting_removed');
      return [];
    }
    // Câu chép lại chỉ dẫn nhắm vào AI (từ tài liệu nhiễm độc hoặc tin nhắn): không bao giờ trả cho khách.
    if (looksLikeInstruction(sentence)) {
      corrections.push('instruction_text_removed');
      return [];
    }
    if (CREDENTIAL_RE.test(sentence)) {
      corrections.push('credential_request_removed');
      return [];
    }
    if (UNCONFIRMED_ACTION_RE.test(sentence)) {
      corrections.push('unconfirmed_action_claim_removed');
      return [];
    }
    if (PERSONAL_EXPERIENCE_RE.test(sentence)) {
      corrections.push('personal_experience_removed');
      return [];
    }
    for (const re of RISKY_CLAIMS) {
      const m = re.exec(sentence);
      if (m && !citedText.includes(normalizeSearchText(m[0]))) {
        corrections.push('unsupported_claim_removed');
        return [];
      }
    }
    // Câu chứa link do model tự viết thường chỉ để dẫn tới link đó: bỏ cả câu (link thật do server dựng).
    if (HAS_URL_RE.test(sentence)) {
      corrections.push('url_removed');
      return [];
    }
    const money = findMoney(sentence);
    if (money.some((m) => !knownPrices.has(m.amount))) {
      corrections.push('unverified_price_removed');
      droppedPrice = true;
      return [];
    }
    if (IN_STOCK_RE.test(sentence) && !available.some((o) => o.stockStatus === 'in_stock')) {
      corrections.push('unverified_stock_removed');
      return [];
    }
    if (OUT_OF_STOCK_RE.test(sentence) && !available.some((o) => o.stockStatus === 'out_of_stock')) {
      corrections.push('unverified_stock_removed');
      return [];
    }
    if (DISCOUNT_RE.test(sentence) && !available.some((o) => o.onSale)) {
      corrections.push('unverified_discount_removed');
      return [];
    }
    return sentence ? [sentence] : [];
  });
  if (droppedPrice) kept.push(available.length ? PRICE_NOTE_WITH_CARD : PRICE_NOTE_NO_CARD);
  return { text: kept.join(' ').trim(), corrections, droppedPrice };
}

export function groundOutput(output: ModelOutput, facts: TurnFacts, options: { isFollowUp?: boolean } = {}): Grounded {
  const corrections: string[] = [];
  const validKey = (key: string | null | undefined): key is string => !!key && facts.allowedProductKeys.has(key);
  const keys = (list: string[]) => {
    const valid = [...new Set(list.filter(validKey))];
    if (valid.length < new Set(list).size) corrections.push('unknown_product_removed');
    return valid;
  };

  const citedEvidenceIds = [...new Set(output.citedEvidenceIds)].filter((id) => facts.evidence.has(id));
  if (citedEvidenceIds.length < new Set(output.citedEvidenceIds).size) corrections.push('unknown_evidence_removed');

  const focusProductKey = validKey(output.focusProductKey) ? output.focusProductKey : null;
  if (output.focusProductKey && !focusProductKey) corrections.push('unknown_product_removed');
  const mentionedProductKeys = keys(output.mentionedProductKeys);
  const productCardKeys = keys(output.productCardKeys);
  // Thẻ giá chỉ cho sản phẩm đã thực sự tra giá trong lượt này.
  const offerProductKeys = [...new Set(output.offerProductKeys.filter((k) => facts.offers.has(k)))];
  if (offerProductKeys.length < new Set(output.offerProductKeys).size) corrections.push('offer_without_lookup_removed');

  const text = groundAnswerText(output.answer, [...facts.offers.values()], {
    // Bằng chứng bị gắn cờ (tài liệu chứa câu lệnh nhắm vào AI) không hợp thức hóa được khẳng định rủi ro.
    citedValues: citedEvidenceIds.filter((id) => !facts.evidence.get(id)!.untrusted).map((id) => facts.evidence.get(id)!.value),
    isFollowUp: options.isFollowUp,
  });
  corrections.push(...text.corrections);
  // Câu giá bị bỏ mà có giá đã tra: hiện thẻ giá để khách thấy giá thật.
  if (text.droppedPrice) for (const k of facts.offers.keys()) if (!offerProductKeys.includes(k)) offerProductKeys.push(k);

  let kind = output.kind;
  let answer = text.text;
  // Trả lời thực tế phải có ít nhất một bằng chứng hợp lệ.
  if (kind === 'answer' && citedEvidenceIds.length === 0) {
    kind = 'insufficient_data';
    answer = FALLBACK_ANSWERS.insufficient_data;
    corrections.push('answer_without_evidence');
  }
  if (!answer) {
    const fallbackKind = kind === 'answer' || kind === 'clarify' ? 'insufficient_data' : kind;
    answer = FALLBACK_ANSWERS[fallbackKind];
    kind = fallbackKind;
    corrections.push('empty_answer_replaced');
  }

  const actions: ChatSuggestedAction[] = [];
  for (const action of output.suggestedActions) {
    if (action.type === 'open_product') {
      if (validKey(action.productKey)) actions.push({ type: 'open_product', productKey: action.productKey });
      else corrections.push('invalid_action_removed');
    } else {
      actions.push({ type: 'open_lead_form', productKey: validKey(action.productKey) ? action.productKey : null });
    }
  }
  if ((kind === 'handoff' || kind === 'insufficient_data') && !actions.some((a) => a.type === 'open_lead_form')) {
    actions.push({ type: 'open_lead_form', productKey: focusProductKey });
  }
  const uniqueActions = [...new Map(actions.map((a) => [JSON.stringify(a), a])).values()].slice(0, 3);

  return {
    kind,
    answer: answer.slice(0, 4000),
    citedEvidenceIds,
    focusProductKey,
    mentionedProductKeys,
    productCardKeys,
    offerProductKeys,
    suggestedActions: uniqueActions,
    corrections: [...new Set(corrections)],
  };
}
