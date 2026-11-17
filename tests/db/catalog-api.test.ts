/**
 * Integration test cho API công khai: route thật + PostgreSQL thật (PGlite, role hwin_app) + WooCommerce giả lập qua fetch.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const cdn = vi.hoisted(() => ({ addCacheTag: vi.fn(async (_tags: string | string[]) => {}), dangerouslyDeleteByTag: vi.fn(async (_tags: string | string[]) => {}) }));
vi.mock('@vercel/functions', async (importOriginal) => ({ ...(await importOriginal<typeof import('@vercel/functions')>()), ...cdn }));

const { GET: getCategories } = await import('@/app/api/categories/route');
const { GET: getProducts } = await import('@/app/api/products/route');
const { GET: getProductRoute } = await import('@/app/api/products/[productKey]/route');
const { GET: getOfferRoute } = await import('@/app/api/products/[productKey]/offer/route');
const { GET: getPolicies } = await import('@/app/api/policies/route');
const { POST: postLead } = await import('@/app/api/leads/route');
const { approveProductRevision, archiveProductRevision, createProductRevision, publishProductRevision } = await import('@/server/catalog/revisions');
const { approveKnowledgeVersion, createKnowledgeVersion, publishKnowledgeVersion } = await import('@/server/knowledge/versions');
const { setDbClientForTests } = await import('@/server/db/client');
const { FOOD_CONTENT, createCategory, createProduct, createStaff, staffContext, connectTestDb } = await import('./fixtures');
const { startTestDatabase } = await import('./harness');

type TestDatabase = Awaited<ReturnType<typeof startTestDatabase>>;
let t: TestDatabase;
beforeAll(async () => {
  t = await startTestDatabase();
}, 60_000);
afterAll(async () => t?.close());

const BASE = 'http://localhost:3000';
const URL_OF = (key: string) => `https://hwingroup.com/san-pham/${key}/`;
const get = (path: string) => new Request(`${BASE}${path}`);
const params = (productKey: string) => ({ params: Promise.resolve({ productKey }) });
const json = async (response: Response) => ({ status: response.status, body: await response.json(), cache: response.headers.get('cache-control') });

let admin: ReturnType<typeof staffContext>;
let foodId: string;

async function publish(key: string, content: Record<string, unknown> = FOOD_CONTENT) {
  const v = await createProductRevision(admin, key, content);
  await approveProductRevision(admin, v.revisionId);
  await publishProductRevision(admin, v.revisionId);
  return v.revisionId;
}

beforeEach(async () => {
  await t.reset();
  connectTestDb(t.prisma);
  vi.unstubAllGlobals();
  cdn.addCacheTag.mockClear();
  cdn.dangerouslyDeleteByTag.mockClear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  admin = staffContext(await createStaff(t.prisma, 'ADMIN'));
  foodId = (await createCategory(t.prisma, 'food', 'FOOD')).id;
});

// ---------------------------------------------------------------------------
describe('chỉ nội dung đã xuất bản', () => {
  async function seedAllStates() {
    // published: hiện. draft / approved / archived / danh mục nháp / danh mục lưu trữ: ẩn.
    await createProduct(t.prisma, foodId, 'da-xuat-ban');
    await publish('da-xuat-ban', { ...FOOD_CONTENT, name: 'Muối đã xuất bản' });

    await createProduct(t.prisma, foodId, 'ban-nhap');
    await createProductRevision(admin, 'ban-nhap', { ...FOOD_CONTENT, name: 'Muối bản nháp' });

    await createProduct(t.prisma, foodId, 'da-duyet');
    const approved = await createProductRevision(admin, 'da-duyet', { ...FOOD_CONTENT, name: 'Muối đã duyệt' });
    await approveProductRevision(admin, approved.revisionId);

    await createProduct(t.prisma, foodId, 'da-go');
    await archiveProductRevision(admin, await publish('da-go', { ...FOOD_CONTENT, name: 'Muối đã gỡ' }));

    const draftCategory = await createCategory(t.prisma, 'nhap', 'FOOD', false);
    await createProduct(t.prisma, draftCategory.id, 'trong-danh-muc-nhap');
    await publish('trong-danh-muc-nhap', { ...FOOD_CONTENT, name: 'Muối danh mục nháp' });

    const archivedCategory = await createCategory(t.prisma, 'luu-tru', 'FOOD');
    await createProduct(t.prisma, archivedCategory.id, 'trong-danh-muc-luu-tru');
    await publish('trong-danh-muc-luu-tru', { ...FOOD_CONTENT, name: 'Muối danh mục lưu trữ' });
    await t.prisma.category.update({ where: { id: archivedCategory.id }, data: { status: 'ARCHIVED' } });
  }

  const HIDDEN = ['ban-nhap', 'da-duyet', 'da-go', 'trong-danh-muc-nhap', 'trong-danh-muc-luu-tru'];

  it('danh sách, tìm kiếm, lọc danh mục và đếm chỉ thấy sản phẩm đã xuất bản', async () => {
    await seedAllStates();
    const all = await json(await getProducts(get('/api/products?limit=50'), undefined));
    expect(all.body.items.map((p: { productKey: string }) => p.productKey)).toEqual(['da-xuat-ban']);

    const search = await json(await getProducts(get('/api/products?query=muoi'), undefined));
    expect(search.body.items.map((p: { productKey: string }) => p.productKey)).toEqual(['da-xuat-ban']);

    for (const category of ['nhap', 'luu-tru']) {
      expect((await json(await getProducts(get(`/api/products?category=${category}`), undefined))).body.items).toEqual([]);
    }
    const categories = await json(await getCategories(get('/api/categories'), undefined));
    expect(categories.body.items).toEqual([{ categoryKey: 'food', name: 'food', description: null, productCount: 1 }]);
  });

  it.each(HIDDEN)('sản phẩm chưa xuất bản "%s": chi tiết và giá đều 404', async (key) => {
    await seedAllStates();
    vi.stubEnv('COMMERCE_MODE', 'mock');
    for (const response of [await getProductRoute(get(`/api/products/${key}`), params(key)), await getOfferRoute(get(`/api/products/${key}/offer`), params(key))]) {
      const r = await json(response);
      expect(r.status).toBe(404);
      expect(r.body.error.code).toBe('NOT_FOUND');
      expect(r.cache).toBe('private, no-store');
    }
  });

  it('không nhận lead cho sản phẩm chưa xuất bản', async () => {
    await seedAllStates();
    const response = await postLead(
      new Request(`${BASE}/api/leads`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fullName: 'Nguyễn A', phone: '0968689785', consent: true, productKey: 'da-go' }) }),
      undefined,
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error.details[0].path).toBe('productKey');
  });
});

// ---------------------------------------------------------------------------
describe('trường công khai', () => {
  it('chỉ trả đúng các trường trong contract, không lộ id nội bộ, ID WooCommerce, người duyệt', async () => {
    await createProduct(t.prisma, foodId, 'muoi-xuyen-tieu');
    await t.prisma.product.update({ where: { productKey: 'muoi-xuyen-tieu' }, data: { wooCommerceProductId: 777 } });
    await publish('muoi-xuyen-tieu');

    const detail = (await json(await getProductRoute(get('/api/products/muoi-xuyen-tieu'), params('muoi-xuyen-tieu')))).body;
    expect(Object.keys(detail).sort()).toEqual(
      ['attributes', 'brand', 'categoryKey', 'description', 'externalProductUrl', 'images', 'name', 'primaryImage', 'productKey', 'publishedAt', 'shortDescription', 'slug', 'updatedAt'].sort(),
    );
    const text = JSON.stringify(detail);
    expect(text).not.toMatch(/777|approvedBy|createdBy|searchText|revisionNumber|"id"/);
    expect(Object.keys(detail.attributes[0]).sort()).toEqual(['key', 'label', 'sourceUrl', 'value']);

    const list = (await json(await getProducts(get('/api/products'), undefined))).body;
    expect(Object.keys(list.items[0]).sort()).toEqual(['brand', 'categoryKey', 'externalProductUrl', 'name', 'primaryImage', 'productKey', 'shortDescription', 'slug'].sort());
  });

  it('ảnh ngoài allowlist: bị từ chối khi lưu, và bị lọc khi đọc nếu đã nằm trong database', async () => {
    await createProduct(t.prisma, foodId, 'muoi-xuyen-tieu');
    const evil = { url: 'https://evil.example/a.jpg', alt: null, width: null, height: null, sourceUrl: URL_OF('muoi-xuyen-tieu') };
    await expect(createProductRevision(admin, 'muoi-xuyen-tieu', { ...FOOD_CONTENT, images: [evil] })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    // Bỏ qua service để mô phỏng dữ liệu bẩn đã vào database.
    const product = await t.prisma.product.findUniqueOrThrow({ where: { productKey: 'muoi-xuyen-tieu' } });
    const rev = await t.prisma.productRevision.create({
      data: { productId: product.id, revisionNumber: 1, name: 'Muối', images: [evil, FOOD_CONTENT.images[0]!] },
    });
    await approveProductRevision(admin, rev.id);
    await publishProductRevision(admin, rev.id);
    const detail = (await json(await getProductRoute(get('/api/products/muoi-xuyen-tieu'), params('muoi-xuyen-tieu')))).body;
    expect(detail.images.map((i: { url: string }) => i.url)).toEqual([FOOD_CONTENT.images[0]!.url]);
  });

  it('link mua chỉ lấy từ bản ghi sản phẩm; database từ chối link ngoài trang sản phẩm HWIN', async () => {
    for (const url of ['https://evil.example/san-pham/x/', 'https://hwingroup.com/gio-hang/', 'https://hwingroup.com/san-pham/../wp-admin/']) {
      await expect(t.prisma.product.create({ data: { productKey: 'x', slug: 'x', categoryId: foodId, externalProductUrl: url } })).rejects.toThrow(/externalProductUrl_check/);
    }
  });
});

// ---------------------------------------------------------------------------
describe('tìm kiếm có/không dấu và phân trang', () => {
  beforeEach(async () => {
    const names: Record<string, string> = {
      'bo-xuyen-tieu': 'Bò Xuyên Tiêu',
      'com-vang-noi-oi': 'Cơm Vàng Nội Ơi',
      'lon-den-khoi-mo': 'LỢN ĐEN KHÓI MƠ',
      'muoi-xuyen-tieu': 'Muối Xuyên Tiêu',
    };
    for (const [key, name] of Object.entries(names)) {
      await createProduct(t.prisma, foodId, key);
      await publish(key, { ...FOOD_CONTENT, name, brand: key.startsWith('lon') ? 'Vua Đỉnh Vị' : null });
    }
  });

  const search = async (q: string) =>
    (await json(await getProducts(get(`/api/products?query=${encodeURIComponent(q)}`), undefined))).body.items.map((p: { productKey: string }) => p.productKey);

  it.each([
    ['muối', ['muoi-xuyen-tieu']],
    ['muoi', ['muoi-xuyen-tieu']],
    ['MUOI', ['muoi-xuyen-tieu']],
    ['xuyen tieu', ['bo-xuyen-tieu', 'muoi-xuyen-tieu']],
    ['tiêu xuyên', ['bo-xuyen-tieu', 'muoi-xuyen-tieu']],
    ['lợn đen', ['lon-den-khoi-mo']],
    ['lon den', ['lon-den-khoi-mo']],
    ['dinh vi', ['lon-den-khoi-mo']], // thương hiệu
    ['%', []],
    ['_', []],
    ['khong co', []],
  ])('"%s"', async (q, expected) => {
    expect(await search(q)).toEqual(expected);
  });

  it('phân trang cursor không trùng, không sót; giữ điều kiện tìm kiếm', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const qs: string = `limit=1&query=xuyen${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const page: { items: { productKey: string }[]; nextCursor: string | null } = (await json(await getProducts(get(`/api/products?${qs}`), undefined))).body;
      seen.push(...page.items.map((p) => p.productKey));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(['bo-xuyen-tieu', 'muoi-xuyen-tieu']);
  });

  it('giới hạn tối đa 50 mỗi trang', async () => {
    expect((await getProducts(get('/api/products?limit=51'), undefined)).status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
describe('ProductOffer qua WooCommerce', () => {
  const KEY = 'muoi-xuyen-tieu';
  const WOO = { id: 101, status: 'publish', permalink: URL_OF(KEY), price: '48000', regular_price: '48000', on_sale: false, stock_status: 'instock' };

  function useWoo(options: { product?: Record<string, unknown>; currency?: string; delayMs?: number; fail?: boolean } = {}) {
    vi.stubEnv('COMMERCE_MODE', 'woocommerce');
    vi.stubEnv('WOOCOMMERCE_URL', 'https://hwingroup.com');
    vi.stubEnv('WOOCOMMERCE_CONSUMER_KEY', 'ck_SECRET_KEY');
    vi.stubEnv('WOOCOMMERCE_CONSUMER_SECRET', 'cs_SECRET_VALUE');
    vi.stubEnv('COMMERCE_TIMEOUT_MS', '100');
    vi.stubEnv('OFFER_TTL_SECONDS', '300');
    const fetchMock = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      if (options.delayMs) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, options.delayMs);
          init?.signal?.addEventListener('abort', () => (clearTimeout(timer), reject(init.signal?.reason)));
        });
      }
      if (options.fail) return new Response('Internal error', { status: 500 });
      if (String(input).includes('/data/currencies/current')) return Response.json({ code: options.currency ?? 'VND' });
      return Response.json({ ...WOO, ...options.product });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  const offer = async () => json(await getOfferRoute(get(`/api/products/${KEY}/offer`), params(KEY)));

  beforeEach(async () => {
    await createProduct(t.prisma, foodId, KEY);
    await t.prisma.product.update({ where: { productKey: KEY }, data: { wooCommerceProductId: 101 } });
    await publish(KEY);
  });

  it('còn hàng: available, giá chuỗi VND, link mua từ bản ghi sản phẩm, cache CDN không vượt hạn giá', async () => {
    useWoo();
    const r = await offer();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'available', currency: 'VND', price: '48000', stockStatus: 'in_stock', dataSource: 'woocommerce', externalProductUrl: URL_OF(KEY) });
    expect(r.cache).toBe('public, max-age=0, s-maxage=60, must-revalidate');
    expect(cdn.addCacheTag).toHaveBeenCalledWith(['catalog', `product:${KEY}`]);
    expect(JSON.stringify(r.body)).not.toMatch(/SECRET|ck_|cs_/);
  });

  it('hết hàng: vẫn có giá nhưng stockStatus = out_of_stock', async () => {
    useWoo({ product: { stock_status: 'outofstock' } });
    expect((await offer()).body).toMatchObject({ status: 'available', price: '48000', stockStatus: 'out_of_stock' });
  });

  it('không rõ tồn kho: unknown, không chuyển thành in_stock', async () => {
    useWoo({ product: { stock_status: undefined } });
    expect((await offer()).body).toMatchObject({ status: 'available', stockStatus: 'unknown' });
    expect(await t.prisma.offerCache.findFirstOrThrow()).toMatchObject({ stockStatus: 'UNKNOWN' });
    // Đọc lại từ bộ đệm vẫn là unknown.
    expect((await offer()).body.stockStatus).toBe('unknown');
  });

  it('thiếu credentials: not_configured, không gọi mạng, không cache', async () => {
    const fetchMock = useWoo();
    vi.stubEnv('WOOCOMMERCE_CONSUMER_SECRET', '');
    const r = await offer();
    expect(r.body).toMatchObject({ status: 'unavailable', reason: 'not_configured', price: null, currency: null, stockStatus: 'unknown', expiresAt: null });
    expect(r.cache).toBe('private, no-store');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('chưa có ID WooCommerce đã xác minh: not_linked, không đoán theo tên/slug', async () => {
    const fetchMock = useWoo();
    await t.prisma.product.update({ where: { productKey: KEY }, data: { wooCommerceProductId: null } });
    expect((await offer()).body).toMatchObject({ status: 'unavailable', reason: 'not_linked' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('timeout: unavailable, không lưu đệm, không cache CDN', async () => {
    useWoo({ delayMs: 2000 });
    const r = await offer();
    expect(r.body).toMatchObject({ status: 'unavailable', reason: 'timeout', price: null });
    expect(r.cache).toBe('private, no-store');
    expect(await t.prisma.offerCache.count()).toBe(0);
  });

  it('tiền tệ khác VND: currency_unsupported, không gắn nhãn VND lên số tiền', async () => {
    useWoo({ currency: 'USD', product: { price: '12.50', regular_price: '12.50' } });
    const r = await offer();
    expect(r.body).toMatchObject({ status: 'unavailable', reason: 'currency_unsupported', price: null, currency: null });
    expect(JSON.stringify(r.body)).not.toContain('12.5');
  });

  it('WooCommerce trả sản phẩm khác (permalink không khớp): product_mismatch', async () => {
    useWoo({ product: { permalink: URL_OF('bo-xuyen-tieu') } });
    expect((await offer()).body).toMatchObject({ status: 'unavailable', reason: 'product_mismatch' });
  });

  it('cache hết hạn: lấy lại; nếu lấy lại lỗi thì KHÔNG trả giá cũ, cũng không dùng giá khảo sát', async () => {
    const fetchMock = useWoo();
    expect((await offer()).body.price).toBe('48000');
    expect(fetchMock).toHaveBeenCalledTimes(2); // sản phẩm + tiền tệ

    // Còn hạn: đọc từ bộ đệm, không gọi mạng.
    await offer();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Cho bộ đệm hết hạn, và WooCommerce lỗi.
    await t.as('owner', (db) => db.exec(`UPDATE app."OfferCache" SET "fetchedAt" = now() - interval '2 hours', "expiresAt" = now() - interval '1 hour'`));
    useWoo({ fail: true });
    const r = await offer();
    expect(r.body).toMatchObject({ status: 'unavailable', reason: 'upstream_error', price: null });
    expect(JSON.stringify(r.body)).not.toMatch(/48000|48\.000/);
    expect(await t.prisma.offerCache.count()).toBe(0); // bộ đệm hết hạn đã bị xóa
  });

  it('cache hết hạn và WooCommerce trả giá mới: dùng giá mới', async () => {
    useWoo();
    await offer();
    await t.as('owner', (db) => db.exec(`UPDATE app."OfferCache" SET "fetchedAt" = now() - interval '2 hours', "expiresAt" = now() - interval '1 hour'`));
    useWoo({ product: { price: '45000', regular_price: '48000', on_sale: true } });
    expect((await offer()).body).toMatchObject({ price: '45000', regularPrice: '48000', onSale: true });
  });

  it('CDN không giữ giá lâu hơn thời hạn còn lại của giá', async () => {
    useWoo();
    vi.stubEnv('OFFER_TTL_SECONDS', '20');
    const r = await offer();
    expect(r.cache).toMatch(/s-maxage=(19|20),/);
  });
});

// ---------------------------------------------------------------------------
describe('cache công khai và thu hồi', () => {
  it('endpoint công khai: cache CDN kèm tag; không dùng stale-while-revalidate', async () => {
    await createProduct(t.prisma, foodId, 'muoi-xuyen-tieu');
    await publish('muoi-xuyen-tieu');
    cdn.addCacheTag.mockClear();
    const responses = {
      categories: await getCategories(get('/api/categories'), undefined),
      products: await getProducts(get('/api/products'), undefined),
      product: await getProductRoute(get('/api/products/muoi-xuyen-tieu'), params('muoi-xuyen-tieu')),
      policies: await getPolicies(get('/api/policies'), undefined),
    };
    for (const response of Object.values(responses)) {
      expect(response.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60, must-revalidate');
      expect(response.headers.get('cache-control')).not.toContain('stale');
    }
    expect(cdn.addCacheTag.mock.calls.map((c) => c[0])).toEqual([['catalog'], ['catalog'], ['catalog', 'product:muoi-xuyen-tieu'], ['policies']]);
  });

  it('response có phiên hoặc dữ liệu cá nhân không bao giờ cache công khai', async () => {
    const lead = await postLead(
      new Request(`${BASE}/api/leads`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fullName: 'Nguyễn A', phone: '0968689785', consent: true }) }),
      undefined,
    );
    expect(lead.status).toBe(201);
    expect(lead.headers.get('cache-control')).toBe('private, no-store');
  });

  it('gỡ sản phẩm: xóa ngay cache CDN của sản phẩm và danh sách, xóa giá đệm', async () => {
    vi.stubEnv('COMMERCE_MODE', 'mock');
    await createProduct(t.prisma, foodId, 'muoi-xuyen-tieu');
    const revisionId = await publish('muoi-xuyen-tieu');
    await getOfferRoute(get('/api/products/muoi-xuyen-tieu/offer'), params('muoi-xuyen-tieu'));
    expect(await t.prisma.offerCache.count()).toBe(1);
    cdn.dangerouslyDeleteByTag.mockClear();

    await archiveProductRevision(admin, revisionId);
    expect(cdn.dangerouslyDeleteByTag).toHaveBeenCalledWith(['catalog', 'product:muoi-xuyen-tieu']);
    expect(await t.prisma.offerCache.count()).toBe(0);
    expect((await getProductRoute(get('/api/products/muoi-xuyen-tieu'), params('muoi-xuyen-tieu'))).status).toBe(404);
  });

  it('xuất bản phiên bản mới và chính sách mới cũng xóa cache tương ứng', async () => {
    await createProduct(t.prisma, foodId, 'muoi-xuyen-tieu');
    await publish('muoi-xuyen-tieu');
    expect(cdn.dangerouslyDeleteByTag).toHaveBeenLastCalledWith(['catalog', 'product:muoi-xuyen-tieu']);

    await t.prisma.knowledgeEntry.create({ data: { entryKey: 'giao-hang', type: 'POLICY', policyKind: 'shipping' } });
    const v = await createKnowledgeVersion(admin, 'giao-hang', { title: 'Giao hàng', content: '1-2 ngày', sourceUrl: 'https://hwingroup.com/chinh-sach-giao-hang/' });
    await approveKnowledgeVersion(admin, v.versionId);
    await publishKnowledgeVersion(admin, v.versionId);
    expect(cdn.dangerouslyDeleteByTag).toHaveBeenLastCalledWith(['policies', 'catalog']);
  });

  it('xóa cache CDN lỗi không làm hỏng thao tác đã commit', async () => {
    cdn.dangerouslyDeleteByTag.mockRejectedValueOnce(new Error('purge API down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await createProduct(t.prisma, foodId, 'muoi-xuyen-tieu');
    await publish('muoi-xuyen-tieu');
    expect((await getProductRoute(get('/api/products/muoi-xuyen-tieu'), params('muoi-xuyen-tieu'))).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe('lỗi', () => {
  it('lỗi bất ngờ: 500 có code và requestId, không lộ stack hay secret', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = new Proxy({}, {
      get: () => new Proxy({}, { get: () => () => { throw new TypeError('Cannot read properties of undefined (reading "SUPER_SECRET postgresql://hwin_app:SUPER_SECRET@db:6543")'); } }),
    });
    setDbClientForTests(broken as never);
    try {
      const response = await getProducts(get('/api/products'), undefined);
      const body = await response.json();
      expect(response.status).toBe(500);
      expect(body).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Đã xảy ra lỗi. Vui lòng thử lại sau.', requestId: response.headers.get('x-request-id') } });
      expect(JSON.stringify(body)).not.toMatch(/SUPER_SECRET|postgresql|at |stack/);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(consoleError).toHaveBeenCalled(); // chi tiết chỉ nằm trong log server
    } finally {
      setDbClientForTests(t.prisma);
    }
  });

  it('lỗi dữ liệu đầu vào: 400 có code, requestId, chi tiết trường', async () => {
    const r = await json(await getProducts(get('/api/products?category=Food!'), undefined));
    expect(r.status).toBe(400);
    expect(r.body.error).toMatchObject({ code: 'VALIDATION_ERROR', requestId: expect.any(String) });
    expect(r.body.error.details[0].path).toBe('category');
  });
});
