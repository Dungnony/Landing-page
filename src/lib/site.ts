/**
 * Cấu hình thương hiệu công khai, dùng chung cho server và client.
 * Logo lấy nguyên bản từ header https://hwingroup.com/ (logo-ngang.7795116f.png, 994×234) và favicon chính thức;
 * lưu trong public/brand/. Không chứa secret.
 */
export const BRAND = {
  name: 'HWIN',
  legalName: 'Công ty CP Tập đoàn HWIN',
  tagline: 'Gia dụng & Đời sống · Food',
  /** Website chính thức, nơi mua hàng và thanh toán. */
  officialUrl: 'https://hwingroup.com/',
  logo: { src: '/brand/hwin-logo-horizontal.png', width: 994, height: 234, alt: 'HWIN' },
  icon: { src: '/brand/hwin-icon-192.png', width: 192, height: 192 },
  /** Liên hệ: lấy nguyên văn từ trang Hỗ trợ chính thức (data/snapshots/policy__ho-tro.html), không tự tạo. */
  contact: {
    hotline: { display: '0968.689.785', tel: '0968689785' },
    zalo: 'https://zalo.me/0968689785',
    messenger: 'https://m.me/hwingroup',
    email: 'CeoHwinGroup@gmail.com',
    address: 'Số 01 – 9th AVE và số 114 - MARKET STR - SUNRISE I - Khu đô thị The Manor Central Park, Phường Định Công, TP Hà Nội',
  },
} as const;

export const BRAND_NAME = BRAND.name;
export const SITE_TAGLINE = BRAND.tagline;
