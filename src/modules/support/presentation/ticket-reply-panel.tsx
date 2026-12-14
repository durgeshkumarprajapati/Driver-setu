'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import { SUPPORT_MESSAGE_MAX } from '@/modules/support/domain/support-rules';

const TEXTAREA_CLASS =
  'w-full rounded-lg border border-input bg-surface-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Requester reply + close controls. */
export function TicketReplyPanel({ ticketId, closed }: { ticketId: string; closed: boolean }) {
  const t = useTranslations('supportDesk');
  const router = useRouter();
  const uid = useId();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(url: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(json?.error?.message ?? t('replyError'));
        return false;
      }
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await call(`/api/support/tickets/${ticketId}/messages`, { message })) {
      setMessage('');
      router.refresh();
    }
  }

  async function close() {
    if (await call(`/api/support/tickets/${ticketId}/close`)) router.refresh();
  }

  if (closed) {
    return (
      <p className="rounded-lg border border-border bg-muted px-4 py-3 text-sm text-muted-foreground">
        {t('closedNotice')}
      </p>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface-white p-4"
    >
      <label htmlFor={`${uid}-reply`} className="text-sm font-medium">
        {t('replyLabel')}
      </label>
      <textarea
        id={`${uid}-reply`}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        required
        maxLength={SUPPORT_MESSAGE_MAX}
        rows={4}
        className={TEXTAREA_CLASS}
      />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={close} disabled={busy}>
          {t('closeTicket')}
        </Button>
        <Button type="submit" disabled={busy || message.trim().length === 0}>
          {t('sendReply')}
        </Button>
      </div>
    </form>
  );
}
