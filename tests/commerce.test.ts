import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveCommerceAdapter } from '@/server/commerce/offers';
import { CommerceProductMismatchError, CommerceTimeoutError, type CommerceProductRef } from '@/server/commerce/types';
import { createWooCommerceAdapter, mapStockStatus } from '@/server/commerce/woocommerce';

const URL_SP = 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/';
const ref: CommerceProductRef = { productKey: 'muoi-xuyen-tieu', externalProductUrl: URL_SP, wooCommerceProductId: 101 };
const config = { baseUrl: 'https://hwingroup.com', consumerKey: 'ck_SECRET_KEY', consumerSecret: 'cs_SECRET_VALUE', timeoutMs: 200 };
const wooProduct = { id: 101, status: 'publish', permalink: URL_SP, price: '48000', regular_price: '48000', on_sale: false, stock_status: 'instock' };

/** WooCommerce giả: trả sản phẩm và tiền tệ theo đường dẫn. */
function fakeWoo(options: { product?: unknown; productStatus?: number; currency?: string; delayMs?: number } = {}) {
  return vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (options.delayMs) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, options.delayMs);
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(init.signal?.reason);
        });
      });
    }
    if (url.includes('/data/currencies/current')) return Response.json({ code: options.currency ?? 'VND', name: 'x', symbol: 'x' });
    return Response.json(options.product ?? wooProduct, { status: options.productStatus ?? 200 });
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  for (const name of ['APP_ENV', 'COMMERCE_MODE', 'WOOCOMMERCE_URL', 'WOOCOMMERCE_CONSUMER_KEY', 'WOOCOMMERCE_CONSUMER_SECRET', 'COMMERCE_TIMEOUT_MS']) {
    vi.stubEnv(name, '');
  }
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('WooCommerce adapter', () => {
  it('chỉ gọi GET theo ID đã xác minh, kèm Basic Auth, không theo chuyển hướng; giá giữ dạng chuỗi', async () => {
    const fetchImpl = fakeWoo();
    const offer = await createWooCommerceAdapter(config, fetchImpl).getOffer(ref);
    expect(offer).toEqual({ currency: 'VND', price: '48000', regularPrice: null, onSale: false, stockStatus: 'in_stock' });

    const calls = vi.mocked(fetchImpl).mock.calls.map(([url, init]) => ({ url: String(url), init: init as RequestInit }));
    expect(calls.map((c) => c.url).sort()).toEqual([
      'https://hwingroup.com/wp-json/wc/v3/data/currencies/current',
      'https://hwingroup.com/wp-json/wc/v3/products/101?_fields=id,status,permalink,price,regular_price,on_sale,stock_status',
    ]);
    for (const c of calls) {
      expect(c.init.method).toBe('GET');
      expect(c.init.redirect).toBe('error');
      expect(c.init.headers).toMatchObject({ authorization: `Basic ${Buffer.from('ck_SECRET_KEY:cs_SECRET_VALUE').toString('base64')}` });
    }
  });

  it('không đoán sản phẩm: thiếu ID thì không gọi mạng', async () => {
    const fetchImpl = fakeWoo();
    await expect(createWooCommerceAdapter(config, fetchImpl).getOffer({ ...ref, wooCommerceProductId: null })).rejects.toThrow('ID đã xác minh');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('tồn kho: chỉ instock là còn hàng; backorder là hết hàng; thiếu hoặc lạ là unknown', () => {
    expect(mapStockStatus('instock')).toBe('in_stock');
    expect(mapStockStatus('outofstock')).toBe('out_of_stock');
    expect(mapStockStatus('onbackorder')).toBe('out_of_stock');
    for (const v of [undefined, null, '', 'InStock', 'available']) expect(mapStockStatus(v)).toBe('unknown');
  });

  it('có giá nhưng không rõ tồn kho thì vẫn là unknown', async () => {
    const offer = await createWooCommerceAdapter(config, fakeWoo({ product: { ...wooProduct, stock_status: null } })).getOffer(ref);
    expect(offer).toMatchObject({ price: '48000', stockStatus: 'unknown' });
  });

  it('đang giảm giá: trả giá gốc', async () => {
    const offer = await createWooCommerceAdapter(config, fakeWoo({ product: { ...wooProduct, price: '40000', on_sale: true } })).getOffer(ref);
    expect(offer).toMatchObject({ price: '40000', regularPrice: '48000', onSale: true });
  });

  it('không có sản phẩm, sản phẩm không bán hoặc chưa đặt giá: null', async () => {
    expect(await createWooCommerceAdapter(config, fakeWoo({ productStatus: 404 })).getOffer(ref)).toBeNull();
    expect(await createWooCommerceAdapter(config, fakeWoo({ product: { ...wooProduct, status: 'draft' } })).getOffer(ref)).toBeNull();
    expect(await createWooCommerceAdapter(config, fakeWoo({ product: { ...wooProduct, price: '' } })).getOffer(ref)).toBeNull();
  });

  it('báo tiền tệ thật của cửa hàng (service mới quyết định có hỗ trợ không)', async () => {
    expect((await createWooCommerceAdapter(config, fakeWoo({ currency: 'USD' })).getOffer(ref))?.currency).toBe('USD');
  });

  it('sản phẩm trả về sai ID hoặc permalink khác trang đã duyệt: lỗi không khớp', async () => {
    await expect(createWooCommerceAdapter(config, fakeWoo({ product: { ...wooProduct, id: 999 } })).getOffer(ref)).rejects.toBeInstanceOf(CommerceProductMismatchError);
    await expect(
      createWooCommerceAdapter(config, fakeWoo({ product: { ...wooProduct, permalink: 'https://hwingroup.com/san-pham/bo-xuyen-tieu/' } })).getOffer(ref),
    ).rejects.toBeInstanceOf(CommerceProductMismatchError);
  });

  it('quá thời gian: CommerceTimeoutError', async () => {
    await expect(createWooCommerceAdapter({ ...config, timeoutMs: 50 }, fakeWoo({ delayMs: 1000 })).getOffer(ref)).rejects.toBeInstanceOf(CommerceTimeoutError);
  });

  it('lỗi HTTP hoặc dữ liệu sai định dạng: ném lỗi không chứa credentials', async () => {
    const errors = await Promise.all([
      createWooCommerceAdapter(config, fakeWoo({ product: { code: 'woocommerce_rest_cannot_view' }, productStatus: 401 })).getOffer(ref).catch((e: Error) => e),
      createWooCommerceAdapter(config, fakeWoo({ product: { ...wooProduct, price: 48000 } })).getOffer(ref).catch((e: Error) => e),
      createWooCommerceAdapter(config, fakeWoo({ product: { ...wooProduct, price: '1e5' } })).getOffer(ref).catch((e: Error) => e),
    ]);
    for (const error of errors) {
      expect(error).toBeInstanceOf(Error);
      expect(`${(error as Error).message} ${(error as Error).stack}`).not.toMatch(/SECRET/);
    }
    expect((errors[0] as Error).message).toBe('WooCommerce trả HTTP 401');
  });
});

describe('resolveCommerceAdapter', () => {
  it('mặc định tắt', () => {
    expect(resolveCommerceAdapter()).toBeNull();
  });

  it('mock chỉ chạy ở local/test', () => {
    vi.stubEnv('COMMERCE_MODE', 'mock');
    vi.stubEnv('APP_ENV', 'local');
    expect(resolveCommerceAdapter()?.dataSource).toBe('mock');
    for (const appEnv of ['staging', 'production']) {
      vi.stubEnv('APP_ENV', appEnv);
      expect(resolveCommerceAdapter()).toBeNull();
    }
  });

  it('woocommerce thiếu credentials: không có adapter, không lui về mock', () => {
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('COMMERCE_MODE', 'woocommerce');
    vi.stubEnv('WOOCOMMERCE_URL', 'https://hwingroup.com');
    vi.stubEnv('WOOCOMMERCE_CONSUMER_KEY', 'ck');
    expect(resolveCommerceAdapter()).toBeNull();
    vi.stubEnv('WOOCOMMERCE_CONSUMER_SECRET', 'cs');
    expect(resolveCommerceAdapter()?.dataSource).toBe('woocommerce');
  });
});
