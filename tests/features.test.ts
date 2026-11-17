import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getEnv } from '@/server/config/env';
import { assertFeature, getFeatures } from '@/server/config/features';
import { AppError } from '@/server/errors';

const ALL_VARS = [
  'APP_ENV',
  'DATABASE_URL',
  'VISITOR_TOKEN_PEPPER',
  'OPENAI_API_KEY',
  'OPENAI_CHAT_MODEL',
  'COMMERCE_MODE',
  'WOOCOMMERCE_URL',
  'WOOCOMMERCE_CONSUMER_KEY',
  'WOOCOMMERCE_CONSUMER_SECRET',
  'OFFER_TTL_SECONDS',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
];

const PEPPER = 'p'.repeat(32);

beforeEach(() => {
  for (const name of ALL_VARS) vi.stubEnv(name, '');
});

describe('getEnv', () => {
  it('suy APP_ENV từ NODE_ENV khi không khai báo; bản build production là production', () => {
    expect(getEnv().appEnv).toBe('test');
    vi.stubEnv('NODE_ENV', 'production');
    expect(getEnv().appEnv).toBe('production');
    vi.stubEnv('NODE_ENV', 'development');
    expect(getEnv().appEnv).toBe('local');
  });

  it('APP_ENV sai giá trị bị coi là production và được ghi nhận', () => {
    vi.stubEnv('APP_ENV', 'prod');
    const env = getEnv();
    expect(env.appEnv).toBe('production');
    expect(env.invalid).toContain('APP_ENV');
  });

  it('OFFER_TTL_SECONDS sai thì dùng mặc định và được ghi nhận', () => {
    vi.stubEnv('OFFER_TTL_SECONDS', 'abc');
    expect(getEnv().offerTtlSeconds).toBe(300);
    expect(getEnv().invalid).toContain('OFFER_TTL_SECONDS');
    vi.stubEnv('OFFER_TTL_SECONDS', '60');
    expect(getEnv().offerTtlSeconds).toBe(60);
  });
});

describe('getFeatures', () => {
  it('không có cấu hình: mọi tính năng báo rõ thiếu gì, commerce tắt', () => {
    const features = getFeatures();
    expect(features.database).toEqual({ status: 'unconfigured', missing: ['DATABASE_URL'] });
    expect(features.leads.status).toBe('unconfigured');
    expect(features.auth.status).toBe('unconfigured');
    expect(features.commerce).toEqual({ status: 'disabled' });
    expect(features.chat).toEqual({
      status: 'unconfigured',
      missing: ['DATABASE_URL', 'VISITOR_TOKEN_PEPPER', 'OPENAI_API_KEY', 'OPENAI_CHAT_MODEL'],
    });
  });

  it('chat sẵn sàng khi đủ cấu hình (database, pepper, khóa OpenAI, model)', () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://x');
    vi.stubEnv('VISITOR_TOKEN_PEPPER', PEPPER);
    vi.stubEnv('OPENAI_API_KEY', 'k');
    vi.stubEnv('OPENAI_CHAT_MODEL', 'm');
    const features = getFeatures();
    expect(features.chatSessions.status).toBe('available');
    expect(features.chat.status).toBe('available');
  });

  it('pepper quá ngắn là cấu hình sai', () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://x');
    vi.stubEnv('VISITOR_TOKEN_PEPPER', 'ngan');
    expect(getFeatures().chatSessions.status).toBe('misconfigured');
  });

  describe('commerce mock', () => {
    it.each(['local', 'test'])('được phép ở %s', (appEnv) => {
      vi.stubEnv('APP_ENV', appEnv);
      vi.stubEnv('COMMERCE_MODE', 'mock');
      expect(getFeatures().commerce.status).toBe('available');
    });

    it.each(['staging', 'production'])('bị chặn ở %s', (appEnv) => {
      vi.stubEnv('APP_ENV', appEnv);
      vi.stubEnv('COMMERCE_MODE', 'mock');
      expect(getFeatures().commerce.status).toBe('misconfigured');
    });

    it('bị chặn khi APP_ENV sai giá trị (coi như production)', () => {
      vi.stubEnv('APP_ENV', 'dev');
      vi.stubEnv('COMMERCE_MODE', 'mock');
      expect(getFeatures().commerce.status).toBe('misconfigured');
    });
  });

  describe('commerce woocommerce', () => {
    beforeEach(() => vi.stubEnv('COMMERCE_MODE', 'woocommerce'));

    it('báo thiếu biến', () => {
      vi.stubEnv('WOOCOMMERCE_URL', 'https://hwingroup.com');
      expect(getFeatures().commerce).toEqual({
        status: 'unconfigured',
        missing: ['WOOCOMMERCE_CONSUMER_KEY', 'WOOCOMMERCE_CONSUMER_SECRET'],
      });
    });

    it('bắt buộc https', () => {
      vi.stubEnv('WOOCOMMERCE_CONSUMER_KEY', 'ck');
      vi.stubEnv('WOOCOMMERCE_CONSUMER_SECRET', 'cs');
      vi.stubEnv('WOOCOMMERCE_URL', 'http://hwingroup.com');
      expect(getFeatures().commerce.status).toBe('misconfigured');
      vi.stubEnv('WOOCOMMERCE_URL', 'https://hwingroup.com');
      expect(getFeatures().commerce.status).toBe('available');
    });
  });

  it('COMMERCE_MODE lạ là cấu hình sai', () => {
    vi.stubEnv('COMMERCE_MODE', 'shopify');
    expect(getFeatures().commerce.status).toBe('misconfigured');
  });
});

describe('assertFeature', () => {
  it('ném FEATURE_UNAVAILABLE, không đưa tên biến môi trường vào thông báo cho client', () => {
    try {
      assertFeature('database');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const appError = error as AppError;
      expect(appError.code).toBe('FEATURE_UNAVAILABLE');
      expect(appError.status).toBe(503);
      expect(appError.message).not.toContain('DATABASE_URL');
      expect(appError.logDetail).toContain('DATABASE_URL');
    }
  });
});
