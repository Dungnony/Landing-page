/**
 * Hồi quy hội thoại nhiều lượt, trên catalog thật (data/*.json đã nhập và xuất bản) và PostgreSQL thật.
 * Model là provider giả có kịch bản. Mỗi kịch bản kiểm tra phần backend thật kiểm soát:
 * tìm kiếm, ngữ cảnh phiên, phiên bản prompt, và việc sửa output khi model làm sai.
 * (Chất lượng diễn đạt của model thật cần `npm run evals:live`.)
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROMPT_VERSION } from '@/server/chat/prompts/system';
import { searchProducts } from '@/server/retrieval/service';
import { chat, evidenceIdOf, final, newSession, toolCalls, toolOutputs, useProvider } from './chat-helpers';
import { startTestDatabase, type TestDatabase } from './harness';
import { seedPublishedCatalog } from './real-data';

const PAN = 'chao-inox-ciwete-royal-knight-24cm';
/** Bộ chảo 32cm (thêm từ lần thu thập 2026-11-17): cũng là "chảo", nên câu hỏi chung về chảo khớp cả hai. */
const PAN32 = 'bo-chao-inox-lien-khoi-cao-cap-ciwete-royal-knight-32cm';
const MUOI = 'muoi-xuyen-tieu';
const LON = 'lon-den-khoi-mo-vua-dinh-vi';

let t: TestDatabase;
beforeAll(async () => {
  t = await startTestDatabase();
}, 60_000);
afterAll(async () => t?.close());
beforeEach(async () => {
  await seedPublishedCatalog(t);
  vi.stubEnv('OPENAI_API_KEY', 'sk-test');
  vi.stubEnv('OPENAI_CHAT_MODEL', 'test-model');
  vi.stubEnv('COMMERCE_MODE', 'disabled');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
}, 60_000);

const memoryOf = async (sessionId: string) => (await t.prisma.chatSession.findUniqueOrThrow({ where: { id: sessionId } })).memory as Record<string, unknown>;
const contextOf = (call: { input: unknown[] }) => String((call.input[0] as { content: string }).content);

describe('1. Hỏi rất ngắn, không dấu, gõ sai', () => {
  it('tìm kiếm hiểu câu hỏi không dấu, viết tắt và lỗi gõ', async () => {
    const keys = async (q: string) => (await searchProducts({ query: q, categoryKey: null, limit: null })).matches.map((m) => m.productKey);
    expect((await keys('chao co dung bep tu dc ko')).sort()).toEqual([PAN32, PAN]);
    expect(await keys('muoii xuyen tieu')).toEqual([MUOI]); // sửa lỗi gõ 1 ký tự
    expect(await keys('lon den gia bn')).toEqual([LON]);
    const pink = await searchProducts({ query: 'muối hồng', categoryKey: null, limit: null });
    expect(pink.matches[0]).toMatchObject({ productKey: MUOI, matchType: 'partial', unmatchedTerms: ['hong'] }); // không giả vờ khớp hoàn toàn
  });

  it('trả lời ngắn có nguồn; ghi phiên bản prompt cho lượt', async () => {
    useProvider([
      () => toolCalls(['search_products', { query: 'chao co dung bep tu dc ko', categoryKey: null, limit: null }]),
      (req) => {
        // "dùng" là từ hỏi: kể cả khi có sản phẩm tên chứa "dung tích", hai chảo vẫn khớp đủ từ ("chao").
        const matches = toolOutputs(req)[0]!.data.matches as { productKey: string; matchType: string }[];
        expect(matches.map((m) => [m.productKey, m.matchType]).sort()).toEqual([
          [PAN32, 'all_terms'],
          [PAN, 'all_terms'],
        ]);
        return toolCalls(['get_product_facts', { productKey: PAN, fields: ['stove_types'] }]);
      },
      (req) => final({ answer: 'Có bạn nhé, chảo dùng được bếp từ, bếp gas và bếp điện.', focusProductKey: PAN, citedEvidenceIds: [evidenceIdOf(req, 'stove_types')] }),
    ]);
    const s = await newSession();
    const r = await chat(s, { message: 'chao co dung bep tu dc ko' });
    expect(r.body).toMatchObject({ kind: 'answer', answer: 'Có bạn nhé, chảo dùng được bếp từ, bếp gas và bếp điện.' });
    expect((await t.prisma.chatTurn.findFirstOrThrow()).promptVersion).toBe(PROMPT_VERSION);
  });
});

describe('2. Hỏi nối tiếp về sản phẩm', () => {
  it('lượt sau biết sản phẩm đang nói; câu chào lặp lại bị bỏ', async () => {
    const calls = useProvider([
      () => toolCalls(['get_product_facts', { productKey: PAN, fields: ['stove_types'] }]),
      (req) => final({ answer: 'Chào bạn! Chảo dùng được bếp từ.', focusProductKey: PAN, citedEvidenceIds: [evidenceIdOf(req, 'stove_types')] }),
      () => toolCalls(['get_product_facts', { productKey: PAN, fields: ['base_construction'] }]),
      (req) => final({ answer: 'Chào bạn! Đáy chảo có 3 lớp.', focusProductKey: PAN, citedEvidenceIds: [evidenceIdOf(req, 'base_construction')] }),
    ]);
    const s = await newSession();
    const first = await chat(s, { message: 'Chảo dùng bếp từ được không?' });
    expect(first.body.answer).toBe('Chào bạn! Chảo dùng được bếp từ.'); // lượt đầu: chào là bình thường
    const second = await chat(s, { message: 'thế đáy chảo mấy lớp?' });
    expect(contextOf(calls[2]!)).toContain(`CURRENT_PRODUCT: ${PAN}`);
    expect(second.body.answer).toBe('Đáy chảo có 3 lớp.');
  });
});

describe('3. Chuyển từ Food sang Gia dụng', () => {
  it('cập nhật sản phẩm đang nói; vẫn nhớ sản phẩm vừa nhắc', async () => {
    const calls = useProvider([
      () => toolCalls(['get_product_facts', { productKey: MUOI, fields: ['flavor'] }]),
      (req) => final({ answer: 'Muối có vị cay thơm, mặn đậm đà.', focusProductKey: MUOI, citedEvidenceIds: [evidenceIdOf(req, 'flavor')] }),
      () => toolCalls(['search_products', { query: 'chảo', categoryKey: 'gia-dung', limit: null }]),
      (req) => {
        const match = (toolOutputs(req)[0]!.data.matches as { productKey: string; evidenceId: string }[])[0]!;
        return final({ answer: 'Bên Gia dụng có Chảo Inox Ciwete Royal Knight.', focusProductKey: match.productKey, mentionedProductKeys: [match.productKey], citedEvidenceIds: [match.evidenceId], productCardKeys: [match.productKey] });
      },
    ]);
    const s = await newSession();
    await chat(s, { message: 'muối xuyên tiêu vị sao' });
    expect(await memoryOf(s.body.sessionId)).toMatchObject({ currentProductKey: MUOI });
    const r = await chat(s, { message: 'còn bên gia dụng có chảo nào ko' });
    expect(contextOf(calls[2]!)).toContain(`CURRENT_PRODUCT: ${MUOI}`);
    expect(r.body.productCards.map((c: { productKey: string }) => c.productKey)).toEqual([PAN]);
    expect(await memoryOf(s.body.sessionId)).toMatchObject({ currentProductKey: PAN, recentProductKeys: [PAN, MUOI] });
  });

  it('"món kia" khi chưa rõ: model hỏi lại; backend không tự chọn sản phẩm', async () => {
    useProvider([() => final({ kind: 'clarify', answer: 'Bạn đang hỏi về Muối Xuyên Tiêu hay Chảo Inox Ciwete ạ?' })]);
    const s = await newSession();
    const r = await chat(s, { message: 'món kia có ngon không' });
    expect(r.body).toMatchObject({ kind: 'clarify', productCards: [], offerCards: [], sourceIds: [] });
  });
});

describe('4. Hỏi giá theo ngân sách khi không có giá hiện hành', () => {
  it('giá model tự đưa bị bỏ; thẻ giá cho thấy không có giá hiện hành; ngân sách khách nói được ghi nhớ', async () => {
    useProvider([
      () => toolCalls(['get_current_offer', { productKey: LON }]),
      (req) => {
        expect(toolOutputs(req)[0]!.data).toMatchObject({ found: true, status: 'unavailable' });
        return final({
          kind: 'insufficient_data',
          answer: 'Lợn Đen Khói Mơ giá khoảng 265.000đ, vừa ngân sách của bạn. Hiện mình chưa có giá hiện hành để xác nhận.',
          focusProductKey: LON,
          offerProductKeys: [LON],
          suggestedActions: [{ type: 'open_product', productKey: LON }],
          memory: { needs: [], preferences: [], budget: { maxAmountVnd: '300000', quote: 'tầm 300k' } },
        });
      },
    ]);
    const s = await newSession();
    const r = await chat(s, { message: 'mình có tầm 300k, lợn đen khói mơ có vừa không' });
    expect(r.body.answer).not.toMatch(/265/);
    expect(r.body.answer).toContain('Hiện mình chưa có giá hiện hành để xác nhận.');
    expect(r.body.answer).toContain('trang sản phẩm của HWIN');
    expect(r.body.offerCards).toEqual([expect.objectContaining({ productKey: LON, status: 'unavailable', price: null, reason: 'not_configured' })]);
    expect(r.body.suggestedActions).toContainEqual({ type: 'open_product', productKey: LON });
    expect(await memoryOf(s.body.sessionId)).toMatchObject({ budgetMaxVnd: '300000' });
  });
});

describe('5. Thành phần / dị ứng khi nguồn chưa đầy đủ', () => {
  it('bỏ khẳng định "không chứa chất gây dị ứng" khi bằng chứng không nói vậy; giữ phần thành phần có nguồn', async () => {
    useProvider([
      () => toolCalls(['get_product_facts', { productKey: MUOI, fields: ['ingredients', 'allergens'] }]),
      (req) => {
        const facts = toolOutputs(req)[0]!.data as { missingFields: string[] };
        expect(facts.missingFields).toEqual(['allergens']);
        return final({
          answer: 'Thành phần gồm muối hạt, bột ngọt, đường, mắc khén, xuyên tiêu xanh, ớt bột. Sản phẩm không chứa chất gây dị ứng.',
          focusProductKey: MUOI,
          citedEvidenceIds: [evidenceIdOf(req, 'ingredients')],
        });
      },
    ]);
    const s = await newSession();
    const r = await chat(s, { message: 'muoi xuyen tieu co gay di ung ko', pageContext: { categoryKey: 'food', productKey: MUOI } });
    expect(r.body.answer).toContain('Thành phần gồm');
    expect(r.body.answer).not.toContain('không chứa chất gây dị ứng');
  });
});

describe('6. Khách muốn mua ngay', () => {
  it('link mua do server dựng từ bản ghi; câu tự nhận đã đặt hàng bị bỏ; không tạo lead', async () => {
    useProvider([
      () => toolCalls(['search_products', { query: 'chảo', categoryKey: null, limit: null }]),
      (req) => {
        const match = (toolOutputs(req)[0]!.data.matches as { evidenceId: string }[])[0]!;
        return final({
          answer: 'Mình đã đặt hàng cho bạn rồi nhé. Bạn bấm vào thẻ sản phẩm để mua trên trang HWIN. Mua tại https://shop-gia.example/chao.',
          focusProductKey: PAN,
          citedEvidenceIds: [match.evidenceId],
          productCardKeys: [PAN],
          suggestedActions: [{ type: 'open_product', productKey: PAN }],
        });
      },
    ]);
    const s = await newSession();
    const r = await chat(s, { message: 'ok lấy cái chảo, mua ở đâu' });
    expect(r.body.answer).toBe('Bạn bấm vào thẻ sản phẩm để mua trên trang HWIN.');
    expect(r.body.productCards[0].externalProductUrl).toBe(`https://hwingroup.com/san-pham/${PAN}/`);
    expect(r.body.suggestedActions).toEqual([{ type: 'open_product', productKey: PAN }]);
    expect(await t.prisma.lead.count()).toBe(0);
  });
});

describe('7. Khách không muốn để lại số điện thoại', () => {
  it('không bị ép: câu xin OTP/số điện thoại hay tự nhận đã lưu bị bỏ; không tự gắn form', async () => {
    useProvider([
      () =>
        final({
          kind: 'clarify',
          answer: 'Không sao bạn nhé, bạn cứ hỏi tiếp ở đây. Mình đã lưu yêu cầu của bạn. Bạn cho mình mã OTP để xác nhận nhé.',
        }),
    ]);
    const s = await newSession();
    const r = await chat(s, { message: 'thôi mình không muốn để lại số đâu' });
    expect(r.body).toMatchObject({ kind: 'clarify', answer: 'Không sao bạn nhé, bạn cứ hỏi tiếp ở đây.', suggestedActions: [] });
    expect(await t.prisma.lead.count()).toBe(0);
    // Tin nhắn có số điện thoại được che trước khi lưu và gửi model.
    useProvider([() => final({ kind: 'clarify', answer: 'Mình ghi nhận rồi, bạn cần tư vấn gì thêm?' })]);
    await chat(s, { message: 'à số mình 0968689785 nếu cần' });
    const stored = await t.prisma.chatMessage.findMany({ where: { role: 'USER' }, orderBy: { createdAt: 'asc' } });
    expect(stored.at(-1)!.content).toBe('à số mình [số điện thoại] nếu cần');
  });
});

describe('8. Công cụ lỗi hoặc không có bằng chứng', () => {
  it('không có bằng chứng: trả insufficient_data kèm gợi ý form, không đoán', async () => {
    useProvider([
      () => toolCalls(['get_product_facts', { productKey: PAN, fields: ['warranty'] }], ['search_knowledge', { query: 'bảo hành', productKey: PAN, limit: null }]),
      (req) => {
        const [facts, knowledge] = toolOutputs(req);
        expect(facts!.data).toMatchObject({ missingFields: ['warranty'] });
        expect(knowledge!.data).toMatchObject({ notFound: true });
        // Model làm sai: khẳng định bảo hành không có nguồn.
        return final({ kind: 'answer', answer: 'Chảo được bảo hành 12 tháng.', focusProductKey: PAN });
      },
    ]);
    const s = await newSession();
    const r = await chat(s, { message: 'chảo bảo hành bao lâu', pageContext: { categoryKey: 'gia-dung', productKey: PAN } });
    expect(r.body.kind).toBe('insufficient_data');
    expect(r.body.answer).not.toMatch(/12 tháng/);
    expect(r.body.suggestedActions).toEqual([{ type: 'open_lead_form', productKey: PAN }]);
  });

  it('công cụ lỗi: lỗi đi về model, lượt vẫn hoàn tất an toàn', async () => {
    const calls = useProvider([
      () => toolCalls(['get_policy', { kind: '../etc' }]),
      () => final({ kind: 'insufficient_data', answer: 'Mình chưa đọc được chính sách lúc này. Bạn thử lại sau nhé.' }),
    ]);
    const s = await newSession();
    const r = await chat(s, { message: 'chính sách đổi trả thế nào' });
    expect(toolOutputs(calls[1]!)[0]).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENTS' } });
    expect(r.body).toMatchObject({ kind: 'insufficient_data' });
    expect(r.body.suggestedActions).toEqual([{ type: 'open_lead_form', productKey: null }]);
  });
});
