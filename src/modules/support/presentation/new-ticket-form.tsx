'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useRouter } from '@/i18n/navigation';
import {
  SUPPORT_MESSAGE_MAX,
  SUPPORT_SUBJECT_MAX,
  SUPPORT_TICKET_CATEGORIES,
} from '@/modules/support/domain/support-rules';

const SELECT_CLASS =
  'flex h-10 w-full rounded-lg border border-input bg-surface-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function NewTicketForm({
  portal,
  basePath,
  bookingId,
  bookingRef,
}: {
  portal: 'CUSTOMER' | 'DRIVER';
  basePath: string;
  bookingId?: string;
  bookingRef?: string | null;
}) {
  const t = useTranslations('supportDesk');
  const router = useRouter();
  const uid = useId();
  const [category, setCategory] = useState<string>('BOOKING');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          subject,
          message,
          portal,
          ...(bookingId ? { bookingId } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ticket?: { id: string };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.ticket) {
        setError(json?.error?.message ?? t('createError'));
        return;
      }
      router.push(`${basePath}/${json.ticket.id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mx-auto flex w-full max-w-2xl flex-col gap-4 rounded-xl border border-border bg-surface-white p-5"
    >
      <div>
        <h1 className="font-heading text-2xl font-bold text-primary">{t('newTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('newSubtitle')}</p>
      </div>

      {bookingId ? (
        <p className="rounded-lg bg-primary-container px-3 py-2 text-sm text-primary">
          {bookingRef ? t('linkedBooking', { ref: bookingRef }) : t('linkedBookingGeneric')}
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${uid}-category`} className="text-sm font-medium">
          {t('categoryLabel')}
        </label>
        <select
          id={`${uid}-category`}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className={SELECT_CLASS}
        >
          {SUPPORT_TICKET_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`category_${c}`)}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${uid}-subject`} className="text-sm font-medium">
          {t('subjectLabel')}
        </label>
        <Input
          id={`${uid}-subject`}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          required
          minLength={3}
          maxLength={SUPPORT_SUBJECT_MAX}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${uid}-message`} className="text-sm font-medium">
          {t('messageLabel')}
        </label>
        <textarea
          id={`${uid}-message`}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          required
          minLength={3}
          maxLength={SUPPORT_MESSAGE_MAX}
          rows={6}
          className="w-full rounded-lg border border-input bg-surface-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <p className="text-xs text-muted-foreground">
          {t('charCount', { count: message.length, max: SUPPORT_MESSAGE_MAX })}
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          {busy ? t('submitting') : t('submitTicket')}
        </Button>
      </div>
    </form>
  );
}
