import { describe, expect, it } from 'vitest';
import { redactPii } from '@/server/chat/redact';

describe('redactPii', () => {
  it.each([
    ['0968689785', '[số điện thoại]'],
    ['0968 689 785', '[số điện thoại]'],
    ['+84 968.689.785', '[số điện thoại]'],
    ['84968689785', '[số điện thoại]'],
    ['nguyen.van-a+shop@gmail.com', '[email]'],
    ['CCCD 001203004567', 'CCCD [dãy số]'],
    ['STK 1234 5678 9012', 'STK [dãy số]'],
  ])('che "%s"', (input, expected) => {
    expect(redactPii(input).text).toBe(expected);
  });

  it('giữ nguyên số liệu sản phẩm và giá', () => {
    const text = 'Chảo 24cm giá 639.000đ, lọ 100gr, giao 3-7 ngày, năm 2026';
    expect(redactPii(text)).toEqual({ text, redactions: {} });
  });

  it('đếm số mục đã che theo loại, không giữ giá trị gốc', () => {
    const result = redactPii('Gọi 0968689785 hoặc 0912345678, mail a@b.vn');
    expect(result.redactions).toEqual({ email: 1, phone: 2 });
    expect(result.text).not.toMatch(/\d{9,}/);
  });
});
