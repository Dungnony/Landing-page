import { ApiErrorSchema, LeadResponseSchema } from '../contracts';
import { BRAND_NAME } from '@/lib/site';

/**
 * Gửi yêu cầu tư vấn tới POST /api/leads. Chỉ báo thành công khi API trả 201 và đúng schema (đã lưu).
 * Không lưu thông tin khách vào storage.
 */
export type LeadFormValues = {
  fullName: string;
  phone: string;
  email: string;
  message: string;
  consent: boolean;
};

/** clientRequestId: giữ nguyên khi gửi lại cùng nội dung (sau lỗi mạng) để server không tạo yêu cầu trùng. */
export type LeadSubmitInput = LeadFormValues & { productKey: string | null; sessionId: string | null; source: 'form' | 'chat'; clientRequestId: string };

export type LeadSubmitResult =
  | { ok: true; leadId: string }
  | { ok: false; message: string; fieldErrors: Partial<Record<keyof LeadFormValues, string>>; retryable: boolean };

const FIELD_MESSAGES: Partial<Record<keyof LeadFormValues, string>> = {
  fullName: 'Vui lòng nhập họ tên (ít nhất 2 ký tự).',
  phone: 'Số điện thoại chưa đúng (ví dụ 09xx xxx xxx).',
  email: 'Email chưa đúng định dạng.',
  message: 'Nội dung quá dài (tối đa 1000 ký tự).',
  consent: `Vui lòng đồng ý để ${BRAND_NAME} liên hệ tư vấn.`,
};

/** Kiểm tra nhanh phía trình duyệt; server vẫn kiểm tra lại. */
export function validateLead(values: LeadFormValues): Partial<Record<keyof LeadFormValues, string>> {
  const errors: Partial<Record<keyof LeadFormValues, string>> = {};
  if (values.fullName.trim().length < 2) errors.fullName = FIELD_MESSAGES.fullName;
  if (!/^(?:\+84|0)\d{9,10}$/.test(values.phone.replace(/[\s.\-()]/g, ''))) errors.phone = FIELD_MESSAGES.phone;
  if (values.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) errors.email = FIELD_MESSAGES.email;
  if (values.message.length > 1000) errors.message = FIELD_MESSAGES.message;
  if (!values.consent) errors.consent = FIELD_MESSAGES.consent;
  return errors;
}

export async function submitLead(input: LeadSubmitInput, fetchImpl: typeof fetch = (...args) => fetch(...args)): Promise<LeadSubmitResult> {
  const body = {
    fullName: input.fullName.trim(),
    phone: input.phone,
    ...(input.email.trim() ? { email: input.email.trim() } : {}),
    ...(input.message.trim() ? { message: input.message.trim() } : {}),
    ...(input.productKey ? { productKey: input.productKey } : {}),
    ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    consent: input.consent,
    source: input.source,
    clientRequestId: input.clientRequestId,
  };
  let response: Response;
  try {
    response = await fetchImpl('/api/leads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { ok: false, message: 'Không gửi được do lỗi kết nối. Thông tin bạn nhập vẫn còn, bạn thử gửi lại nhé.', fieldErrors: {}, retryable: true };
  }
  if (response.status === 201) {
    const parsed = LeadResponseSchema.safeParse(await response.json().catch(() => null));
    if (parsed.success) return { ok: true, leadId: parsed.data.leadId };
    return { ok: false, message: 'Chưa xác nhận được yêu cầu đã lưu. Bạn thử gửi lại nhé.', fieldErrors: {}, retryable: true };
  }
  const error = ApiErrorSchema.safeParse(await response.json().catch(() => null));
  const fieldErrors: Partial<Record<keyof LeadFormValues, string>> = {};
  if (error.success) {
    for (const d of error.data.error.details ?? []) {
      const field = d.path.split('.')[0] as keyof LeadFormValues;
      if (field in FIELD_MESSAGES) fieldErrors[field] = FIELD_MESSAGES[field];
    }
  }
  if (response.status === 429) return { ok: false, message: 'Bạn đã gửi nhiều yêu cầu trong thời gian ngắn. Vui lòng thử lại sau ít phút.', fieldErrors, retryable: true };
  if (response.status === 400) return { ok: false, message: 'Vui lòng kiểm tra lại thông tin.', fieldErrors, retryable: false };
  // Phiên chat đã hết hạn: gửi lại một lần, không gắn phiên (yêu cầu vẫn hợp lệ).
  // Lần gửi trước bị từ chối nên chưa lưu gì: nội dung đổi (bỏ phiên) thì dùng mã yêu cầu mới.
  if (response.status === 401 && input.sessionId) return submitLead({ ...input, sessionId: null, clientRequestId: crypto.randomUUID() }, fetchImpl);
  if (response.status === 401) return { ok: false, message: 'Chưa gửi được yêu cầu. Bạn thử gửi lại nhé.', fieldErrors, retryable: true };
  return { ok: false, message: 'Hệ thống chưa nhận được yêu cầu. Thông tin bạn nhập vẫn còn, bạn thử gửi lại nhé.', fieldErrors, retryable: true };
}
