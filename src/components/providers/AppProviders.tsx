'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { ChatWidget } from '../chat/ChatWidget';
import { LeadFormDialog } from '../lead/LeadFormDialog';
import { pageContextStore } from '../chat/page-context-store';
import { track } from '@/lib/client/analytics';

export type LeadFormOptions = { productKey: string | null; productName: string | null; sessionId: string | null; source: 'form' | 'chat' };

type Controls = {
  chatOpen: boolean;
  openChat: () => void;
  closeChat: () => void;
  lead: LeadFormOptions | null;
  openLeadForm: (options: Partial<LeadFormOptions>) => void;
  closeLeadForm: () => void;
};

const ControlsContext = createContext<Controls | null>(null);

export function useControls(): Controls {
  const value = useContext(ControlsContext);
  if (!value) throw new Error('useControls phải nằm trong AppProviders');
  return value;
}

/** Khung chat và form tư vấn nằm ở layout, nên giữ nguyên trạng thái khi khách chuyển trang. */
export function AppProviders({ children }: { children: ReactNode }) {
  const [chatOpen, setChatOpen] = useState(false);
  const [lead, setLead] = useState<LeadFormOptions | null>(null);
  const openLeadForm = useCallback(
    (options: Partial<LeadFormOptions>) =>
      setLead({ productKey: options.productKey ?? null, productName: options.productName ?? null, sessionId: options.sessionId ?? null, source: options.source ?? 'form' }),
    [],
  );
  const value = useMemo<Controls>(
    () => ({
      chatOpen,
      openChat: () => {
        if (!chatOpen) track('chat_open', pageContextStore.get());
        setChatOpen(true);
      },
      closeChat: () => setChatOpen(false),
      lead,
      openLeadForm,
      closeLeadForm: () => setLead(null),
    }),
    [chatOpen, lead, openLeadForm],
  );
  return (
    <ControlsContext.Provider value={value}>
      {children}
      <ChatWidget />
      <LeadFormDialog />
    </ControlsContext.Provider>
  );
}
