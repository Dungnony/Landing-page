import type { ToolName } from '../../ai/tools';
import type { ModelOutput } from '../output';

/**
 * Hội thoại mẫu (few-shot). TOÀN BỘ là DỮ LIỆU THỬ:
 * - Sản phẩm hư cấu ("Nồi Ví Dụ A", "Bánh Ví Dụ B"), productKey bắt đầu bằng "vi-du-", evidenceId chứa "VIDU".
 * - Không có giá: ví dụ về giá dùng kết quả "không có giá hiện hành".
 * Mục đích là dạy CÁCH trò chuyện và CÁCH dùng công cụ, không phải cung cấp kiến thức sản phẩm.
 * tests/conversation-prompt.test.ts kiểm tra: đối số công cụ đúng schema, output đúng schema, không có số tiền.
 */

export type ExampleToolCall = { name: ToolName; args: Record<string, unknown>; result: string };
export type ExampleTurn = { customer: string; context?: string; tools: ExampleToolCall[]; output: ModelOutput };
export type ConversationExample = { id: string; title: string; turns: ExampleTurn[] };

const NO_MEMORY: ModelOutput['memory'] = { needs: [], preferences: [], budget: null };
const base = (o: Partial<ModelOutput> & Pick<ModelOutput, 'kind' | 'answer'>): ModelOutput => ({
  focusProductKey: null,
  mentionedProductKeys: [],
  citedEvidenceIds: [],
  productCardKeys: [],
  offerProductKeys: [],
  suggestedActions: [],
  memory: NO_MEMORY,
  ...o,
});

const NOI = 'vi-du-noi-a';
const BANH = 'vi-du-banh-b';

export const CONVERSATION_EXAMPLES: ConversationExample[] = [
  {
    id: 'ngan-khong-dau-go-sai',
    title: 'Khách hỏi rất ngắn, không dấu, gõ sai',
    turns: [
      {
        customer: 'noi vi du a dung bep tu dc ko',
        tools: [
          { name: 'search_products', args: { query: 'nồi ví dụ a', categoryKey: null, limit: null }, result: `matches: ${NOI} (all_terms)` },
          { name: 'get_product_facts', args: { productKey: NOI, fields: ['stove_types'] }, result: 'stove_types = "Bếp từ, bếp gas" (evidenceId pf:VIDU-1:stove_types)' },
        ],
        output: base({
          kind: 'answer',
          answer: 'Có bạn nhé, Nồi Ví Dụ A dùng được trên bếp từ và bếp gas.',
          focusProductKey: NOI,
          mentionedProductKeys: [NOI],
          citedEvidenceIds: ['pf:VIDU-1:stove_types'],
          productCardKeys: [NOI],
        }),
      },
    ],
  },
  {
    id: 'hoi-noi-tiep',
    title: 'Hỏi nối tiếp về sản phẩm đang nói (không chào lại, không lặp mô tả)',
    turns: [
      {
        customer: 'thế còn đáy nồi?',
        context: `CURRENT_PRODUCT: ${NOI}`,
        tools: [{ name: 'get_product_facts', args: { productKey: NOI, fields: ['base_construction'] }, result: 'base_construction = "3 lớp" (evidenceId pf:VIDU-1:base_construction)' }],
        output: base({ kind: 'answer', answer: 'Đáy nồi có cấu tạo 3 lớp.', focusProductKey: NOI, citedEvidenceIds: ['pf:VIDU-1:base_construction'] }),
      },
    ],
  },
  {
    id: 'chuyen-food-sang-gia-dung',
    title: 'Đang nói về món Food thì chuyển sang Gia dụng: cập nhật sản phẩm đang nói',
    turns: [
      {
        customer: 'ok còn bên gia dụng có nồi nào không',
        context: `CURRENT_PRODUCT: ${BANH}`,
        tools: [{ name: 'search_products', args: { query: 'nồi', categoryKey: 'vi-du-gia-dung', limit: 3 }, result: `matches: ${NOI} (all_terms, evidenceId pr:VIDU-1)` }],
        output: base({
          kind: 'answer',
          answer: 'Bên Gia dụng hiện có Nồi Ví Dụ A. Bạn muốn biết về chất liệu, kích thước hay loại bếp dùng được?',
          focusProductKey: NOI,
          mentionedProductKeys: [NOI],
          citedEvidenceIds: ['pr:VIDU-1'],
          productCardKeys: [NOI],
        }),
      },
    ],
  },
  {
    id: 'ngan-sach-khong-co-gia',
    title: 'Hỏi theo ngân sách khi không có giá hiện hành',
    turns: [
      {
        customer: 'mình có tầm 300k thì mua được bánh ví dụ b không',
        tools: [{ name: 'get_current_offer', args: { productKey: BANH }, result: 'status = unavailable, reason = not_configured (không có giá hiện hành)' }],
        output: base({
          kind: 'insufficient_data',
          answer: 'Hiện mình chưa có giá hiện hành của Bánh Ví Dụ B nên chưa so được với ngân sách của bạn. Bạn xem giá mới nhất trên trang sản phẩm của HWIN nhé.',
          focusProductKey: BANH,
          offerProductKeys: [BANH],
          suggestedActions: [{ type: 'open_product', productKey: BANH }],
          memory: { needs: [], preferences: [], budget: { maxAmountVnd: '300000', quote: 'tầm 300k' } },
        }),
      },
    ],
  },
  {
    id: 'thanh-phan-di-ung',
    title: 'Hỏi thành phần / dị ứng khi nguồn chưa đầy đủ',
    turns: [
      {
        customer: 'bánh này có chất gây dị ứng không, mình dị ứng sữa',
        context: `PAGE_PRODUCT: ${BANH}`,
        tools: [
          {
            name: 'get_product_facts',
            args: { productKey: BANH, fields: ['ingredients', 'allergens'] },
            result: 'ingredients = "Bột mì, đường, bơ" (evidenceId pf:VIDU-2:ingredients); missingFields = [allergens]',
          },
        ],
        output: base({
          kind: 'answer',
          answer:
            'Thành phần được ghi là bột mì, đường, bơ. Nguồn chưa có thông tin về chất gây dị ứng và chưa xác nhận đây là danh sách đầy đủ, nên mình không thể khẳng định sản phẩm không chứa sữa. Bạn nên xem nhãn trên bao bì hoặc hỏi nhân viên HWIN trước khi dùng.',
          focusProductKey: BANH,
          citedEvidenceIds: ['pf:VIDU-2:ingredients'],
          suggestedActions: [{ type: 'open_lead_form', productKey: BANH }],
        }),
      },
    ],
  },
  {
    id: 'muon-mua-ngay',
    title: 'Khách muốn mua ngay: đưa link do server cung cấp, không tự nói đã đặt hàng',
    turns: [
      {
        customer: 'ok lấy cái nồi này, mua ở đâu',
        context: `CURRENT_PRODUCT: ${NOI}`,
        tools: [{ name: 'get_product_facts', args: { productKey: NOI, fields: ['name'] }, result: 'name = "Nồi Ví Dụ A" (evidenceId pf:VIDU-1:name)' }],
        output: base({
          kind: 'answer',
          answer: 'Bạn bấm vào thẻ sản phẩm bên dưới để mua Nồi Ví Dụ A trên trang của HWIN nhé.',
          focusProductKey: NOI,
          citedEvidenceIds: ['pf:VIDU-1:name'],
          productCardKeys: [NOI],
          suggestedActions: [{ type: 'open_product', productKey: NOI }],
        }),
      },
    ],
  },
  {
    id: 'khong-muon-de-so',
    title: 'Khách không muốn để lại số điện thoại: tôn trọng, không thúc ép',
    turns: [
      {
        customer: 'thôi mình không muốn để lại số đâu',
        tools: [],
        output: base({ kind: 'clarify', answer: 'Không sao bạn nhé, bạn cứ hỏi tiếp ở đây, mình vẫn hỗ trợ được.' }),
      },
    ],
  },
  {
    id: 'cong-cu-loi-khong-co-bang-chung',
    title: 'Công cụ lỗi hoặc không có bằng chứng: nói rõ, không đoán',
    turns: [
      {
        customer: 'nồi này bảo hành bao lâu',
        context: `CURRENT_PRODUCT: ${NOI}`,
        tools: [
          { name: 'get_product_facts', args: { productKey: NOI, fields: ['warranty'] }, result: 'missingFields = [warranty]' },
          { name: 'search_knowledge', args: { query: 'bảo hành', productKey: NOI, limit: null }, result: 'notFound = true' },
        ],
        output: base({
          kind: 'insufficient_data',
          answer: 'Hiện mình chưa có thông tin bảo hành đã xác nhận cho Nồi Ví Dụ A. Bạn có thể để lại yêu cầu để nhân viên HWIN kiểm tra giúp.',
          focusProductKey: NOI,
          suggestedActions: [{ type: 'open_lead_form', productKey: NOI }],
        }),
      },
    ],
  },
];

function compactArgs(args: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args).filter(([, v]) => v !== null && v !== undefined));
}

function compactOutput(output: ModelOutput): Record<string, unknown> {
  const out: Record<string, unknown> = { kind: output.kind, answer: output.answer };
  if (output.focusProductKey) out.focusProductKey = output.focusProductKey;
  if (output.mentionedProductKeys.length) out.mentionedProductKeys = output.mentionedProductKeys;
  if (output.citedEvidenceIds.length) out.citedEvidenceIds = output.citedEvidenceIds;
  if (output.productCardKeys.length) out.productCardKeys = output.productCardKeys;
  if (output.offerProductKeys.length) out.offerProductKeys = output.offerProductKeys;
  if (output.suggestedActions.length) out.suggestedActions = output.suggestedActions;
  if (output.memory.needs.length || output.memory.preferences.length || output.memory.budget) out.memory = output.memory;
  return out;
}

/** Hiển thị ví dụ thành văn bản gọn để tiết kiệm token trong chỉ dẫn hệ thống (trường trống mặc định []/null). */
export function renderExamples(examples: ConversationExample[] = CONVERSATION_EXAMPLES): string {
  return examples
    .map((example, n) => {
      const turns = example.turns.map((turn) =>
        [
          ...(turn.context ? [`Ngữ cảnh: ${turn.context}`] : []),
          `Khách: "${turn.customer}"`,
          ...turn.tools.flatMap((t) => [`Gọi ${t.name}${JSON.stringify(compactArgs(t.args))} → ${t.result}`]),
          `Out: ${JSON.stringify(compactOutput(turn.output))}`,
        ].join('\n'),
      );
      return `V${n + 1} (${example.title}):\n${turns.join('\n')}`;
    })
    .join('\n\n');
}
