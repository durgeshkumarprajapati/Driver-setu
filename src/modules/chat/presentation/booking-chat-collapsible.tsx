'use client';

import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { BookingChat } from '@/modules/chat/presentation/booking-chat';

/** Collapsible chat for the driver's booking cards. Polling only runs while expanded. */
export function BookingChatCollapsible({ bookingId }: { bookingId: string }) {
  const t = useTranslations('bookingChat');
  const [open, setOpen] = useState(false);
  const panelId = `chat-panel-${bookingId}`;
  return (
    <div className="flex flex-col gap-2" data-testid="driver-chat-toggle-wrap">
      <button
        type="button"
        data-testid="driver-chat-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-11 items-center gap-2 self-start rounded-lg border border-border bg-surface-white px-3 text-sm font-semibold text-primary hover:border-primary"
      >
        <MessageCircle className="h-4 w-4" aria-hidden="true" />
        {open ? t('toggleHide') : t('toggleShow')}
      </button>
      <div id={panelId} hidden={!open}>
        {open ? <BookingChat bookingId={bookingId} viewerRole="DRIVER" /> : null}
      </div>
    </div>
  );
}
