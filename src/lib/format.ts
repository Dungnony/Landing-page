import type { Money } from './contracts';

export const DISPLAY_TIME_ZONE = 'Asia/Ho_Chi_Minh';

const dateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: DISPLAY_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Hiển thị thời điểm ISO 8601 UTC theo giờ Việt Nam, ví dụ "20:15 16/11/2026". */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new RangeError(`Ngày giờ không hợp lệ: ${iso}`);
  const parts = Object.fromEntries(dateTimeFormatter.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.hour}:${parts.minute} ${parts.day}/${parts.month}/${parts.year}`;
}

/**
 * Hiển thị tiền từ chuỗi thập phân, chỉ thao tác trên chuỗi (không qua float).
 * "639000" VND -> "639.000 ₫"; "12.50" USD -> "12,50 USD".
 */
export function formatMoney({ amount, currency }: Money): string {
  const [integer = '0', fraction = ''] = amount.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const trimmedFraction = fraction.replace(/0+$/, '');
  const number = trimmedFraction ? `${grouped},${fraction}` : grouped;
  return currency === 'VND' ? `${number} ₫` : `${number} ${currency}`;
}
