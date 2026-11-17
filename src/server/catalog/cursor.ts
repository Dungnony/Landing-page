import { AppError } from '../errors';

/** Cursor mờ đối với client: base64url của JSON {"k": "<khóa sản phẩm cuối trang>"}. */
export function encodeCursor(lastKey: string): string {
  return Buffer.from(JSON.stringify({ k: lastKey }), 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string): string {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof parsed === 'object' && parsed !== null && 'k' in parsed && typeof parsed.k === 'string' && parsed.k) {
      return parsed.k;
    }
  } catch {
    // rơi xuống lỗi bên dưới
  }
  throw new AppError('VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ.', {
    details: [{ path: 'cursor', message: 'Cursor không hợp lệ' }],
  });
}
