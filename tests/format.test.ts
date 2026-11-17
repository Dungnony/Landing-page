import { describe, expect, it } from 'vitest';
import { formatDateTime, formatMoney } from '@/lib/format';

describe('formatDateTime', () => {
  it('đổi UTC sang giờ Việt Nam (UTC+7), kể cả khi qua ngày', () => {
    expect(formatDateTime('2026-11-16T13:32:06.779Z')).toBe('20:32 16/11/2026');
    expect(formatDateTime('2026-12-31T18:05:00Z')).toBe('01:05 01/01/2027');
  });

  it('báo lỗi với chuỗi không phải ngày giờ', () => {
    expect(() => formatDateTime('không phải ngày')).toThrow(RangeError);
  });
});

describe('formatMoney', () => {
  it('nhóm hàng nghìn cho VND', () => {
    expect(formatMoney({ amount: '639000', currency: 'VND' })).toBe('639.000 ₫');
    expect(formatMoney({ amount: '48000.00', currency: 'VND' })).toBe('48.000 ₫');
    expect(formatMoney({ amount: '0', currency: 'VND' })).toBe('0 ₫');
  });

  it('giữ đúng số lớn và phần thập phân mà không qua float', () => {
    expect(formatMoney({ amount: '9007199254740993', currency: 'VND' })).toBe('9.007.199.254.740.993 ₫');
    expect(formatMoney({ amount: '12.50', currency: 'USD' })).toBe('12,50 USD');
    expect(formatMoney({ amount: '0.1', currency: 'USD' })).toBe('0,1 USD');
  });
});
