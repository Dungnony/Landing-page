'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CHAT_MESSAGE_MAX_LENGTH, type ChatResponse } from '@/lib/contracts';
import { browserSessionStore, createChatApi, sendMessage, type ChatFailure } from '@/lib/client/chat-client';
import { useControls } from '../providers/AppProviders';
import { pageContextStore } from './page-context-store';
import { ChatAnswer } from './ChatAnswer';
import Image from 'next/image';
import { BRAND, BRAND_NAME } from '@/lib/site';
import { useLauncherAvoidance } from './launcher-avoid';

type UserMessage = { id: string; role: 'user'; text: string; status: 'sending' | 'sent' | 'failed'; failure: ChatFailure | null };
type AssistantMessage = { id: string; role: 'assistant'; response: ChatResponse };
type Message = UserMessage | AssistantMessage;

const api = createChatApi();

const QUICK_QUESTIONS = [
  'Chảo inox 24cm có dùng được bếp từ không?',
  'Cơm cháy có những vị gì?',
  'Chính sách giao hàng & kiểm hàng?',
  'Cách đặt mua sản phẩm?',
] as const;

const PENDING_STEPS = [
  'Đang tra cứu thông tin sản phẩm…',
  'Đang đối chiếu nguồn đã duyệt…',
  'Đang hoàn thiện câu trả lời…',
] as const;

/**
 * Khung chat. Gửi đúng 1 tin nhắn mỗi lượt (không gửi đồng thời), kèm trang đang xem tại thời điểm gửi.
 * Không gửi system prompt hay lịch sử: lịch sử chính thức do server giữ.
 * Hội thoại chỉ nằm trong bộ nhớ trang (không localStorage); chuyển trang trong site vẫn giữ vì widget ở layout.
 */
export function ChatWidget() {
  const { chatOpen, openChat, closeChat, openLeadForm } = useControls();
  const pathname = usePathname();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [pendingStep, setPendingStep] = useState(0);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const onProductPage = pathname.startsWith('/san-pham/');
  const avoid = useLauncherAvoidance(pathname);

  useEffect(() => {
    if (chatOpen) inputRef.current?.focus();
  }, [chatOpen]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, pending]);

  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => {
      setPendingStep((s) => (s + 1 < PENDING_STEPS.length ? s + 1 : s));
    }, 4000);
    return () => window.clearInterval(timer);
  }, [pending]);

  const sendQuickQuestion = (question: string) => {
    if (pending) return;
    const id = crypto.randomUUID();
    setPendingStep(0);
    setMessages((list) => [...list, { id, role: 'user', text: question, status: 'sending', failure: null }]);
    void deliver(id, question);
  };

  const deliver = async (id: string, text: string) => {
    if (pending) return;
    setPending(true);
    setMessages((list) => list.map((m) => (m.id === id && m.role === 'user' ? { ...m, status: 'sending', failure: null } : m)));
    // Trang hiện tại đọc lúc gửi (kể cả khi thử lại sau khi đã chuyển trang).
    const result = await sendMessage(api, browserSessionStore, { clientMessageId: id, message: text, pageContext: pageContextStore.get() });
    setMessages((list) => {
      const updated = list.map((m) => (m.id === id && m.role === 'user' ? { ...m, status: result.ok ? ('sent' as const) : ('failed' as const), failure: result.ok ? null : result } : m));
      return result.ok ? [...updated, { id: result.response.messageId, role: 'assistant', response: result.response }] : updated;
    });
    setPending(false);
    inputRef.current?.focus();
  };

  const onSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || pending) return;
    const id = crypto.randomUUID();
    setPendingStep(0);
    setMessages((list) => [...list, { id, role: 'user', text, status: 'sending', failure: null }]);
    setInput('');
    void deliver(id, text);
  };

  const onInputKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSubmit();
    }
  };

  const close = () => {
    closeChat();
    requestAnimationFrame(() => launcherRef.current?.focus());
  };

  const openLead = (productKey: string | null, productName: string | null) =>
    openLeadForm({ productKey, productName, sessionId: browserSessionStore.get(), source: 'chat' });

  if (!chatOpen) {
    return (
      <button
        ref={launcherRef}
        type="button"
        onClick={openChat}
        aria-label="Mở trợ lý tư vấn HWIN"
        hidden={avoid}
        className={`chat-launcher fixed right-4 z-30 flex items-center gap-2 rounded-full bg-copper-dark p-1.5 text-sm font-semibold text-paper shadow-lg hover:bg-charcoal md:right-6 md:pr-4 ${onProductPage ? 'chat-launcher--above-bar' : ''}`}
      >
        <Image src={BRAND.icon.src} alt="" width={40} height={40} className="h-10 w-10 rounded-full bg-paper p-1" />
        <span className="hidden md:inline">Hỏi trợ lý</span>
      </button>
    );
  }

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="chat-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      }}
      className="fixed inset-x-0 top-0 z-[60] flex h-[100dvh] flex-col bg-paper pb-[env(safe-area-inset-bottom)] text-charcoal shadow-2xl md:inset-auto md:bottom-6 md:right-6 md:top-auto md:h-[min(640px,calc(100dvh-3rem))] md:pb-0 md:w-[380px] md:rounded-2xl md:border md:border-line"
    >
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <Image src={BRAND.icon.src} alt="" width={32} height={32} className="h-8 w-8 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 id="chat-title" className="font-semibold">
            Trợ lý tư vấn {BRAND_NAME}
          </h2>
          <p className="text-xs text-muted">Trả lời dựa trên thông tin đã duyệt, kèm nguồn</p>
        </div>
        <button type="button" onClick={close} className="rounded-full px-3 py-1 text-sm text-muted hover:bg-ivory" aria-label="Đóng trợ lý (Esc)">
          Đóng
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite" aria-relevant="additions" aria-busy={pending}>
        <div className="rounded-xl bg-ivory px-3 py-2 text-sm">
          <p>Xin chào! Bạn có thể hỏi về thành phần, cách dùng, cách bảo quản hoặc giá của sản phẩm Gia dụng & Đời sống và Food tại {BRAND_NAME}.</p>
          <p className="mt-1 text-xs text-muted">Vui lòng không gửi số điện thoại hay thông tin cá nhân trong khung chat. Cần tư vấn trực tiếp, hãy dùng form yêu cầu tư vấn.</p>
        </div>

        {messages.length === 0 && !pending && (
          <div className="space-y-1.5" aria-label="Gợi ý câu hỏi nhanh">
            <p className="text-xs font-medium text-muted">Gợi ý câu hỏi nhanh:</p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => sendQuickQuestion(q)}
                  className="rounded-full border border-line bg-paper px-3 py-1.5 text-left text-xs font-medium text-charcoal hover:border-copper hover:bg-copper-soft"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex flex-col items-end">
              <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-charcoal px-3 py-2 text-sm text-paper">{m.text}</p>
              {m.status === 'failed' && m.failure && (
                <div role="alert" className="mt-1 flex max-w-[85%] flex-wrap items-center justify-end gap-2 text-xs text-red-800">
                  <span>{m.failure.message}</span>
                  {m.failure.kind !== 'invalid' && (
                    <button type="button" disabled={pending} onClick={() => void deliver(m.id, m.text)} className="rounded-full border border-red-800 px-2 py-0.5 font-medium disabled:opacity-50">
                      Thử lại
                    </button>
                  )}
                  {m.failure.kind === 'unavailable' && (
                    <button type="button" onClick={() => openLead(pageContextStore.get().productKey, null)} className="rounded-full border border-copper-dark px-2 py-0.5 font-medium text-copper-dark">
                      Yêu cầu tư vấn
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <ChatAnswer key={m.id} response={m.response} onOpenLead={openLead} onNavigate={() => window.matchMedia('(max-width: 767px)').matches && closeChat()} />
          ),
        )}

        {pending && (
          <p className="text-sm text-muted" role="status">
            <span className="motion-safe:animate-pulse">{PENDING_STEPS[pendingStep]}</span>
          </p>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={onSubmit} className="border-t border-line p-3">
        <label htmlFor="chat-input" className="sr-only">
          Câu hỏi của bạn
        </label>
        <div className="flex items-end gap-2">
          <textarea
            id="chat-input"
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onInputKeyDown}
            rows={2}
            maxLength={CHAT_MESSAGE_MAX_LENGTH}
            placeholder="Nhập câu hỏi…"
            className="min-h-11 flex-1 resize-none rounded-xl border border-line bg-ivory px-3 py-2 text-base focus:border-copper-dark focus:outline-none"
          />
          <button type="submit" disabled={pending || !input.trim()} className="rounded-full bg-copper-dark px-4 py-2.5 font-semibold text-paper disabled:opacity-50">
            Gửi
          </button>
        </div>
        <p className="mt-2 text-xs text-muted">Câu trả lời tự động có thể chưa chính xác. Giá cuối cùng theo trang HWIN.</p>
      </form>
    </section>
  );
}
