'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import {
  ADMIN_REPLY_STATUSES,
  SUPPORT_MESSAGE_MAX,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
  type SupportTicketPriorityValue,
  type SupportTicketStatusValue,
} from '@/modules/support/domain/support-rules';

const SELECT_CLASS =
  'h-10 w-full rounded-lg border border-input bg-surface-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const TEXTAREA_CLASS =
  'w-full rounded-lg border border-input bg-surface-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function AdminTicketControls({
  ticketId,
  status,
  priority,
  assignedToMe,
}: {
  ticketId: string;
  status: SupportTicketStatusValue;
  priority: SupportTicketPriorityValue;
  assignedToMe: boolean;
}) {
  const t = useTranslations('supportDesk');
  const router = useRouter();
  const uid = useId();
  const [reply, setReply] = useState('');
  const [nextStatus, setNextStatus] = useState<string>('WAITING_FOR_USER');
  const [note, setNote] = useState('');
  const [newStatus, setNewStatus] = useState<string>(status);
  const [newPriority, setNewPriority] = useState<string>(priority);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(method: 'POST' | 'PATCH', url: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(json?.error?.message ?? t('adminActionError'));
        return false;
      }
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  }

  const msgUrl = `/api/admin/support/tickets/${ticketId}/messages`;
  const ticketUrl = `/api/admin/support/tickets/${ticketId}`;

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <form
        className="flex flex-col gap-3 rounded-xl border border-border bg-surface-white p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await send('POST', msgUrl, { kind: 'REPLY', message: reply, nextStatus }))
            setReply('');
        }}
      >
        <label htmlFor={`${uid}-reply`} className="text-sm font-medium">
          {t('adminReplyLabel')}
        </label>
        <textarea
          id={`${uid}-reply`}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          maxLength={SUPPORT_MESSAGE_MAX}
          rows={4}
          className={TEXTAREA_CLASS}
        />
        <div className="flex flex-col gap-1.5 sm:max-w-xs">
          <label htmlFor={`${uid}-next`} className="text-sm font-medium">
            {t('adminReplyStatusLabel')}
          </label>
          <select
            id={`${uid}-next`}
            value={nextStatus}
            onChange={(e) => setNextStatus(e.target.value)}
            className={SELECT_CLASS}
          >
            {ADMIN_REPLY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status_${s}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex justify-end">
          <Button type="submit" disabled={busy || reply.trim().length === 0}>
            {t('sendReply')}
          </Button>
        </div>
      </form>

      <form
        className="flex flex-col gap-3 rounded-xl border border-dashed border-accent bg-accent-container/40 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await send('POST', msgUrl, { kind: 'NOTE', message: note })) setNote('');
        }}
      >
        <label htmlFor={`${uid}-note`} className="text-sm font-medium">
          {t('adminNoteLabel')}
        </label>
        <p className="text-xs text-muted-foreground">{t('adminNoteHint')}</p>
        <textarea
          id={`${uid}-note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={SUPPORT_MESSAGE_MAX}
          rows={3}
          className={TEXTAREA_CLASS}
        />
        <div className="flex justify-end">
          <Button type="submit" variant="outline" disabled={busy || note.trim().length === 0}>
            {t('addNote')}
          </Button>
        </div>
      </form>

      <div className="grid gap-3 rounded-xl border border-border bg-surface-white p-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-status`} className="text-sm font-medium">
            {t('statusLabel')}
          </label>
          <select
            id={`${uid}-status`}
            value={newStatus}
            onChange={(e) => setNewStatus(e.target.value)}
            className={SELECT_CLASS}
          >
            {SUPPORT_TICKET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status_${s}`)}
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || newStatus === status}
            onClick={() => send('PATCH', ticketUrl, { action: 'SET_STATUS', status: newStatus })}
          >
            {t('updateStatus')}
          </Button>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-prio`} className="text-sm font-medium">
            {t('priorityLabel')}
          </label>
          <select
            id={`${uid}-prio`}
            value={newPriority}
            onChange={(e) => setNewPriority(e.target.value)}
            className={SELECT_CLASS}
          >
            {SUPPORT_TICKET_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {t(`priority_${p}`)}
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || newPriority === priority}
            onClick={() =>
              send('PATCH', ticketUrl, { action: 'SET_PRIORITY', priority: newPriority })
            }
          >
            {t('updatePriority')}
          </Button>
        </div>
        <div className="sm:col-span-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || assignedToMe}
            onClick={() => send('PATCH', ticketUrl, { action: 'ASSIGN_TO_ME' })}
          >
            {assignedToMe ? t('assignedToYou') : t('assignToMe')}
          </Button>
        </div>
      </div>
    </div>
  );
}
