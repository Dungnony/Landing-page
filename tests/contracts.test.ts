import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  ChatRequestSchema,
  DecimalStringSchema,
  IsoDateTimeSchema,
  KeySchema,
  LeadRequestSchema,
  MoneySchema,
  ProductListQuerySchema,
  ProductOfferSchema,
} from '@/lib/contracts';
import { isAllowedImageUrl } from '@/lib/allowlist';
import { normalizeSearchText } from '@/lib/search';

const UUID = '3f2b8c1e-9d4a-4b6f-8a2e-1c5d7e9f0a1b';

describe('kiểu cơ sở', () => {
  it('khóa chỉ nhận slug chữ thường', () => {
    expect(KeySchema.safeParse('muoi-xuyen-tieu').success).toBe(true);
    for (const bad of ['Muoi', 'a--b', '-a', 'a_b', 'a/b', '']) expect(KeySchema.safeParse(bad).success).toBe(false);
  });

  it('ngày giờ phải là ISO 8601 UTC', () => {
    expect(IsoDateTimeSchema.safeParse('2026-11-16T13:32:06.779Z').success).toBe(true);
    expect(IsoDateTimeSchema.safeParse('2026-11-16T20:32:06+07:00').success).toBe(false);
    expect(IsoDateTimeSchema.safeParse('16/11/2026').success).toBe(false);
  });

  it('tiền là chuỗi thập phân, không nhận number', () => {
    expect(MoneySchema.safeParse({ amount: '639000', currency: 'VND' }).success).toBe(true);
    expect(MoneySchema.safeParse({ amount: 639000, currency: 'VND' }).success).toBe(false);
    for (const bad of ['-1', '1e5', '1,000', '01', '1.', '.5', '']) expect(DecimalStringSchema.safeParse(bad).success).toBe(false);
    expect(DecimalStringSchema.safeParse('12.50').success).toBe(true);
  });
});

describe('ProductListQuery', () => {
  it('dùng limit mặc định và ép kiểu limit từ query string', () => {
    expect(ProductListQuerySchema.parse({}).limit).toBe(20);
    expect(ProductListQuerySchema.parse({ limit: '5' }).limit).toBe(5);
  });

  it('từ chối limit ngoài khoảng và tham số lạ', () => {
    expect(ProductListQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(ProductListQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(ProductListQuerySchema.safeParse({ page: '2' }).success).toBe(false);
  });
});

describe('ProductOffer', () => {
  const base = { productKey: 'muoi-xuyen-tieu', externalProductUrl: 'https://hwingroup.com/san-pham/muoi-xuyen-tieu/', fetchedAt: '2026-11-16T00:00:00Z' };
  const unavailable = { ...base, status: 'unavailable', currency: null, price: null, stockStatus: 'unknown', reason: 'not_configured', expiresAt: null };
  const available = {
    ...base,
    status: 'available',
    currency: 'VND',
    price: '48000',
    regularPrice: null,
    onSale: false,
    stockStatus: 'unknown',
    dataSource: 'woocommerce',
    expiresAt: '2026-11-16T00:05:00Z',
  };

  it('unavailable: không có giá, tồn kho unknown, luôn có link mua đã duyệt và lý do', () => {
    expect(ProductOfferSchema.safeParse(unavailable).success).toBe(true);
    expect(ProductOfferSchema.safeParse({ ...unavailable, price: '48000' }).success).toBe(false);
    expect(ProductOfferSchema.safeParse({ ...unavailable, stockStatus: 'in_stock' }).success).toBe(false);
    expect(ProductOfferSchema.safeParse({ ...unavailable, reason: undefined }).success).toBe(false);
    expect(ProductOfferSchema.safeParse({ ...unavailable, externalProductUrl: undefined }).success).toBe(false);
  });

  it('available: giá dạng chuỗi, có hạn, chỉ VND, tồn kho unknown vẫn hợp lệ', () => {
    expect(ProductOfferSchema.safeParse(available).success).toBe(true);
    expect(ProductOfferSchema.safeParse({ ...available, price: 48000 }).success).toBe(false);
    expect(ProductOfferSchema.safeParse({ ...available, currency: 'USD' }).success).toBe(false);
    expect(ProductOfferSchema.safeParse({ ...available, expiresAt: null }).success).toBe(false);
    expect(ProductOfferSchema.safeParse({ ...available, stockStatus: 'backorder' }).success).toBe(false);
  });

  it('link mua phải là trang sản phẩm HWIN', () => {
    for (const url of ['https://evil.example/san-pham/x/', 'https://hwingroup.com/gio-hang/', 'http://hwingroup.com/san-pham/x/', 'https://hwingroup.com/san-pham/../wp-admin/']) {
      expect(ProductOfferSchema.safeParse({ ...available, externalProductUrl: url }).success).toBe(false);
    }
  });
});

describe('allowlist và tìm kiếm', () => {
  it('ảnh chỉ từ thư mục upload của HWIN', () => {
    expect(isAllowedImageUrl('https://hwingroup.com/wp-content/uploads/2026/11/CHAO-inox-24cm.jpg')).toBe(true);
    for (const url of [
      'https://cdn.evil.example/wp-content/uploads/a.jpg',
      'https://hwingroup.com.evil.example/wp-content/uploads/a.jpg',
      'https://user:pass@hwingroup.com/wp-content/uploads/a.jpg',
      'https://hwingroup.com:8443/wp-content/uploads/a.jpg',
      'https://hwingroup.com/wp-content/plugins/a.jpg',
      'javascript:alert(1)',
    ]) {
      expect(isAllowedImageUrl(url)).toBe(false);
    }
  });

  it('chuẩn hóa có/không dấu', () => {
    expect(normalizeSearchText('Muối Xuyên Tiêu')).toBe('muoi xuyen tieu');
    expect(normalizeSearchText('LỢN ĐEN KHÓI MƠ – VUA ĐỈNH VỊ')).toBe('lon den khoi mo vua dinh vi');
    expect(normalizeSearchText(String.raw`100% _abc_ \ `)).toBe('100 abc');
  });
});

describe('LeadRequest', () => {
  const valid = { fullName: 'Nguyễn Văn A', phone: '0968 689 785', consent: true };

  it('chuẩn hóa số điện thoại và đặt nguồn mặc định', () => {
    const lead = LeadRequestSchema.parse(valid);
    expect(lead.phone).toBe('0968689785');
    expect(lead.source).toBe('form');
    expect(LeadRequestSchema.parse({ ...valid, phone: '+84 968.689.785' }).phone).toBe('+84968689785');
  });

  it('bắt buộc khách đồng ý, số điện thoại hợp lệ và không nhận trường lạ', () => {
    expect(LeadRequestSchema.safeParse({ ...valid, consent: false }).success).toBe(false);
    expect(LeadRequestSchema.safeParse({ ...valid, phone: '12345' }).success).toBe(false);
    expect(LeadRequestSchema.safeParse({ ...valid, status: 'CONTACTED' }).success).toBe(false);
  });
});

describe('ChatRequest', () => {
  it('cắt khoảng trắng và giới hạn độ dài tin nhắn', () => {
    expect(ChatRequestSchema.parse({ sessionId: UUID, clientMessageId: UUID, message: '  xin chào  ' }).message).toBe('xin chào');
    expect(ChatRequestSchema.safeParse({ sessionId: UUID, clientMessageId: UUID, message: '   ' }).success).toBe(false);
    expect(ChatRequestSchema.safeParse({ sessionId: UUID, clientMessageId: UUID, message: 'a'.repeat(2001) }).success).toBe(false);
    expect(ChatRequestSchema.safeParse({ sessionId: 'abc', message: 'hi' }).success).toBe(false);
  });
});

describe('ApiError', () => {
  it('chỉ nhận mã lỗi đã định nghĩa', () => {
    const error = { error: { code: 'NOT_FOUND', message: 'x', requestId: 'r' } };
    expect(ApiErrorSchema.safeParse(error).success).toBe(true);
    expect(ApiErrorSchema.safeParse({ error: { ...error.error, code: 'OOPS' } }).success).toBe(false);
  });
});
