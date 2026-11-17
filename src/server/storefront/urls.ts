import 'server-only';
import { getEnv } from '../config/env';

/** URL tuyệt đối cho dữ liệu có cấu trúc. Thiếu APP_URL thì trả null (bỏ JSON-LD thay vì đưa URL sai). */
export function absoluteUrl(path: string): string | null {
  const { appUrl } = getEnv();
  if (!appUrl) return null;
  try {
    return new URL(path, appUrl).toString();
  } catch {
    return null;
  }
}
