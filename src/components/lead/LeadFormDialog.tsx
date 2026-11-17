'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { submitLead, validateLead, type LeadFormValues } from '@/lib/client/lead-client';
import { PRIVACY_POLICY_VERSION } from '@/lib/privacy';
import { track } from '@/lib/client/analytics';
import { useControls } from '../providers/AppProviders';
import { BRAND_NAME } from '@/lib/site';

const EMPTY: LeadFormValues = { fullName: '', phone: '', email: '', message: '', consent: false };
type Status = { kind: 'idle' } | { kind: 'submitting' } | { kind: 'error'; message: string } | { kind: 'success' };

/**
 * Form yêu cầu tư vấn. Gửi tới POST /api/leads; chỉ báo thành công khi API xác nhận đã lưu (201).
 * Lỗi thì giữ nguyên nội dung đã nhập; nút gửi bị khóa trong lúc gửi để không gửi trùng.
 * Thông tin chỉ nằm trong bộ nhớ của trang, không lưu vào storage.
 */
export function LeadFormDialog() {
  const { lead, closeLeadForm } = useControls();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<LeadFormValues>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof LeadFormValues, string>>>({});
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const id = useId();
  // Một mã cho một nội dung: gửi lại sau lỗi mạng dùng lại mã này; đổi nội dung hoặc gửi thành công thì tạo mã mới.
  const requestId = useRef<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (lead && !dialog.open) dialog.showModal();
    if (!lead && dialog.open) dialog.close();
  }, [lead]);

  const set = <K extends keyof LeadFormValues>(key: K, value: LeadFormValues[K]) => {
    requestId.current = null;
    setValues((v) => ({ ...v, [key]: value }));
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (status.kind === 'submitting' || !lead) return;
    const found = validateLead(values);
    setErrors(found);
    if (Object.keys(found).length) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setStatus({ kind: 'submitting' });
    requestId.current ??= crypto.randomUUID();
    const result = await submitLead({ ...values, productKey: lead.productKey, sessionId: lead.sessionId, source: lead.source, clientRequestId: requestId.current });
    if (result.ok) {
      setStatus({ kind: 'success' });
      // Chỉ sau khi API xác nhận đã lưu. Không gửi tên, số điện thoại, email hay nội dung.
      track('lead_submit_success', { productKey: lead.productKey });
      requestId.current = null;
      setValues(EMPTY);
      setErrors({});
    } else {
      setErrors(result.fieldErrors);
      setStatus({ kind: 'error', message: result.message });
    }
  };

  const onClose = () => {
    if (status.kind === 'success') setStatus({ kind: 'idle' });
    closeLeadForm();
  };

  const field = (key: 'fullName' | 'phone' | 'email', label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div>
      <label htmlFor={`${id}-${key}`} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={`${id}-${key}`}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
        aria-invalid={errors[key] ? 'true' : undefined}
        aria-describedby={errors[key] ? `${id}-${key}-error` : undefined}
        className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-base aria-invalid:border-red-700"
        {...props}
      />
      {errors[key] && (
        <p id={`${id}-${key}-error`} className="mt-1 text-sm text-red-800">
          {errors[key]}
        </p>
      )}
    </div>
  );

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby={`${id}-title`}
      className="m-auto w-[min(94vw,520px)] max-w-none rounded-2xl bg-paper p-0 text-charcoal"
    >
      <div className="max-h-[90vh] overflow-y-auto p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id={`${id}-title`} className="text-xl font-semibold">
            Yêu cầu tư vấn
          </h2>
          <form method="dialog">
            <button type="submit" className="rounded-full px-3 py-1 text-sm text-muted hover:bg-ivory" aria-label="Đóng form">
              Đóng
            </button>
          </form>
        </div>

        {status.kind === 'success' ? (
          <div role="status" className="mt-4 space-y-3">
            <p className="font-medium">{BRAND_NAME} đã nhận yêu cầu của bạn.</p>
            <p className="text-sm text-muted">Nhân viên tư vấn sẽ liên hệ theo số điện thoại bạn đã để lại.</p>
            <form method="dialog">
              <button type="submit" className="rounded-full bg-copper-dark px-5 py-2 font-semibold text-paper">
                Xong
              </button>
            </form>
          </div>
        ) : (
          <form ref={formRef} onSubmit={(e) => void onSubmit(e)} noValidate className="mt-4 space-y-4">
            {lead?.productName && (
              <p className="rounded-lg bg-ivory px-3 py-2 text-sm">
                Sản phẩm: <span className="font-medium">{lead.productName}</span>
              </p>
            )}
            {field('fullName', 'Họ và tên', { autoComplete: 'name', required: true })}
            {field('phone', 'Số điện thoại', { type: 'tel', inputMode: 'tel', autoComplete: 'tel', required: true })}
            {field('email', 'Email (không bắt buộc)', { type: 'email', autoComplete: 'email' })}
            <div>
              <label htmlFor={`${id}-message`} className="block text-sm font-medium text-ink">
                Bạn cần tư vấn gì? (không bắt buộc)
              </label>
              <textarea
                id={`${id}-message`}
                value={values.message}
                onChange={(e) => set('message', e.target.value)}
                rows={3}
                maxLength={1000}
                aria-invalid={errors.message ? 'true' : undefined}
                className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-base"
              />
            </div>
            <div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={values.consent}
                  onChange={(e) => set('consent', e.target.checked)}
                  aria-invalid={errors.consent ? 'true' : undefined}
                  aria-describedby={`${id}-privacy`}
                  className="mt-1 h-4 w-4 accent-copper-dark"
                />
                <span>Tôi đồng ý để {BRAND_NAME} dùng thông tin trên để liên hệ tư vấn theo yêu cầu này.</span>
              </label>
              {errors.consent && <p className="mt-1 text-sm text-red-800">{errors.consent}</p>}
              <p id={`${id}-privacy`} className="mt-1 text-xs text-muted">
                Xem{' '}
                <a className="underline" href="https://hwingroup.com/chinh-sach-bao-mat-thong-tin/" target="_blank" rel="noopener noreferrer">
                  chính sách bảo mật
                </a>{' '}
                (phiên bản {PRIVACY_POLICY_VERSION}). Bạn không cần để lại thông tin để xem sản phẩm.
              </p>
            </div>
            {status.kind === 'error' && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900">
                {status.message}
              </p>
            )}
            <button
              type="submit"
              disabled={status.kind === 'submitting'}
              aria-disabled={status.kind === 'submitting'}
              className="w-full rounded-full bg-copper-dark px-6 py-3 font-semibold text-paper disabled:opacity-60"
            >
              {status.kind === 'submitting' ? 'Đang gửi…' : 'Gửi yêu cầu'}
            </button>
          </form>
        )}
      </div>
    </dialog>
  );
}
