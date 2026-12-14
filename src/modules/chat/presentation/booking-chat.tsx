'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { CHAT_BODY_MAX } from '@/modules/chat/domain/chat-rules';
import { cn } from '@/shared/utils/cn';

type ViewerRole = 'CUSTOMER' | 'DRIVER';
type ChatState = 'OPEN' | 'READ_ONLY' | 'CLOSED';

interface UiMessage {
  id: string;
  mine: boolean;
  body: string;
  createdAt: string;
  pending?: boolean;
}

const POLL_FAST_MS = 5_000;
const POLL_SLOW_MS = 15_000;
const SLOW_AFTER_MS = 120_000;
const BOTTOM_THRESHOLD_PX = 48;

function newClientId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // Fallback for non-secure contexts; only used as an optimistic-row id.
  const hex = (n: number) =>
    Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
}

/**
 * In-app chat between the customer and the driver of one booking. Text only (React escapes everything,
 * nothing is rendered as HTML). `viewerRole` only selects wording; the server decides who may chat.
 */
export function BookingChat({
  bookingId,
  viewerRole,
}: {
  bookingId: string;
  viewerRole: ViewerRole;
}) {
  const t = useTranslations('bookingChat');
  const format = useFormatter();
  const endpoint = `/api/bookings/${encodeURIComponent(bookingId)}/messages`;

  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [chatState, setChatState] = useState<ChatState>('OPEN');
  const [otherName, setOtherName] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [unseen, setUnseen] = useState(0);

  const listRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const lastServerIdRef = useRef<string | null>(null);
  const lastNewAtRef = useRef(0);
  const sendingRef = useRef(false);
  const fetchingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const forceScrollRef = useRef(false);

  const scrollToBottom = useCallback(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    atBottomRef.current = true;
    setUnseen(0);
  }, []);

  const fetchMessages = useCallback(
    async (initial: boolean) => {
      if (fetchingRef.current || sendingRef.current) return;
      fetchingRef.current = true;
      try {
        const qs = !initial && lastServerIdRef.current ? `?after=${lastServerIdRef.current}` : '';
        const res = await fetch(`${endpoint}${qs}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as {
          messages: Array<{ id: string; mine: boolean; body: string; createdAt: string }>;
          chatState: ChatState;
          otherPartyName: string;
        };
        setChatState(data.chatState);
        setOtherName(data.otherPartyName);
        setLoadFailed(false);
        if (data.messages.length > 0) {
          lastServerIdRef.current = data.messages[data.messages.length - 1]!.id;
          if (!initial) lastNewAtRef.current = Date.now();
          const incoming = data.messages.filter((m) => !m.mine).length;
          if (!initial && incoming > 0 && !atBottomRef.current) setUnseen((n) => n + incoming);
          setMessages((prev) => {
            const next = initial ? [] : prev;
            const known = new Set(next.map((m) => m.id));
            return [...next, ...data.messages.filter((m) => !known.has(m.id))];
          });
        }
      } catch {
        setLoadFailed(true);
      } finally {
        fetchingRef.current = false;
        if (initial) setLoading(false);
      }
    },
    [endpoint]
  );

  // Initial load.
  useEffect(() => {
    lastNewAtRef.current = Date.now();
    void fetchMessages(true);
  }, [fetchMessages]);

  // Polling: 5 s while visible, 15 s after 2 minutes without news, paused when hidden, refetch on focus.
  useEffect(() => {
    let cancelled = false;
    const clear = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
    };
    const schedule = () => {
      clear();
      if (cancelled || document.visibilityState !== 'visible') return;
      const idle = Date.now() - lastNewAtRef.current > SLOW_AFTER_MS;
      timerRef.current = setTimeout(
        async () => {
          await fetchMessages(false);
          schedule();
        },
        idle ? POLL_SLOW_MS : POLL_FAST_MS
      );
    };
    const onWake = () => {
      if (document.visibilityState !== 'visible') {
        clear();
        return;
      }
      clear();
      void fetchMessages(false).then(schedule);
    };
    schedule();
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      cancelled = true;
      clear();
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [fetchMessages]);

  // Auto-scroll only when the reader was already at the bottom (or just sent a message).
  useEffect(() => {
    if (forceScrollRef.current || atBottomRef.current) {
      forceScrollRef.current = false;
      scrollToBottom();
    }
  }, [messages, loading, scrollToBottom]);

  function onScroll() {
    const el = listRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_THRESHOLD_PX;
    atBottomRef.current = atBottom;
    if (atBottom) setUnseen(0);
  }

  async function send() {
    const body = draft.trim();
    if (!body || sendingRef.current || chatState !== 'OPEN') return;
    const clientMessageId = newClientId();
    const tempId = `tmp-${clientMessageId}`;
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    setDraft('');
    forceScrollRef.current = true;
    setMessages((prev) => [
      ...prev,
      { id: tempId, mine: true, body, createdAt: new Date().toISOString(), pending: true },
    ]);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, clientMessageId }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as {
          error?: { code?: string; message?: string };
        } | null;
        if (res.status === 429) throw new Error('rate');
        if (res.status === 409) {
          if (err?.error?.message?.includes('limit')) throw new Error('limit');
          throw new Error('closed');
        }
        throw new Error('generic');
      }
      const data = (await res.json()) as {
        message: { id: string; mine: boolean; body: string; createdAt: string };
      };
      lastServerIdRef.current = data.message.id;
      lastNewAtRef.current = Date.now();
      setMessages((prev) => {
        const without = prev.filter((m) => m.id !== tempId && m.id !== data.message.id);
        return [...without, data.message];
      });
    } catch (e) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setDraft(body);
      const reason = e instanceof Error ? e.message : 'generic';
      setSendError(
        reason === 'rate'
          ? t('tooFast')
          : reason === 'limit'
            ? t('limitReached')
            : reason === 'closed'
              ? t('readOnlyBanner')
              : t('sendError')
      );
      if (reason === 'closed') void fetchMessages(true);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  const time = (iso: string) =>
    format.dateTime(new Date(iso), { timeStyle: 'short', timeZone: 'Asia/Kolkata' });

  const title = otherName
    ? t('title', { name: otherName })
    : viewerRole === 'CUSTOMER'
      ? t('titleCustomerSide')
      : t('titleDriverSide');
  const canWrite = chatState === 'OPEN';

  return (
    <section
      aria-label={title}
      data-testid="booking-chat"
      data-chat-state={chatState}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface-white p-4"
    >
      <h3 className="font-heading text-base font-bold text-primary break-words">{title}</h3>

      {chatState === 'CLOSED' ? (
        <p
          data-testid="chat-closed-banner"
          className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
        >
          {viewerRole === 'DRIVER' ? t('closedBannerDriver') : t('closedBanner')}
        </p>
      ) : (
        <>
          {chatState === 'READ_ONLY' ? (
            <p
              data-testid="chat-readonly-banner"
              role="status"
              className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
            >
              {t('readOnlyBanner')}
            </p>
          ) : null}

          <div className="relative">
            <div
              ref={listRef}
              onScroll={onScroll}
              role="log"
              aria-live="polite"
              aria-relevant="additions"
              aria-label={t('logLabel')}
              aria-busy={loading}
              tabIndex={0}
              data-testid="chat-log"
              className="flex max-h-80 min-h-40 flex-col gap-2 overflow-y-auto overflow-x-hidden rounded-lg border border-border bg-background p-3"
            >
              {loading ? (
                <div data-testid="chat-skeleton" role="status" aria-label={t('loading')}>
                  <div className="flex flex-col gap-2 animate-pulse" aria-hidden="true">
                    <div className="h-8 w-2/3 rounded-lg bg-muted" />
                    <div className="h-8 w-1/2 self-end rounded-lg bg-muted" />
                    <div className="h-8 w-3/5 rounded-lg bg-muted" />
                  </div>
                </div>
              ) : messages.length === 0 ? (
                <p
                  data-testid="chat-empty"
                  className="m-auto text-center text-sm text-muted-foreground"
                >
                  {t('empty')}
                </p>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    data-testid="chat-message"
                    data-mine={m.mine ? 'true' : 'false'}
                    className={cn(
                      'flex max-w-[85%] flex-col gap-0.5',
                      m.mine ? 'items-end self-end' : 'items-start self-start'
                    )}
                  >
                    <p
                      className={cn(
                        'whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm',
                        m.mine
                          ? 'bg-primary text-primary-foreground'
                          : 'border border-border bg-surface-white text-foreground',
                        m.pending && 'opacity-60'
                      )}
                    >
                      {m.body}
                    </p>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {m.mine ? `${t('you')} · ` : ''}
                      {time(m.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
            {unseen > 0 ? (
              <button
                type="button"
                data-testid="chat-unread-indicator"
                onClick={scrollToBottom}
                className="absolute bottom-2 end-2 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground shadow"
              >
                {t('newMessages', { count: unseen })} · {t('newMessagesButton')}
              </button>
            ) : null}
          </div>

          {loadFailed ? (
            <p role="alert" className="text-xs text-destructive">
              {t('loadError')}
            </p>
          ) : null}

          {canWrite ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <label htmlFor={`chat-input-${bookingId}`} className="sr-only">
                {t('messageLabel')}
              </label>
              <textarea
                id={`chat-input-${bookingId}`}
                data-testid="chat-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                maxLength={CHAT_BODY_MAX}
                rows={2}
                placeholder={t('placeholder')}
                aria-describedby={`chat-hint-${bookingId}`}
                className="w-full resize-none rounded-lg border border-border bg-surface-white px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <div className="flex items-center justify-between gap-3">
                <p id={`chat-hint-${bookingId}`} className="min-w-0 text-xs text-muted-foreground">
                  {t('hint')}
                </p>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {t('charCount', { count: draft.length, max: CHAT_BODY_MAX })}
                </span>
              </div>
              {sendError ? (
                <p role="alert" data-testid="chat-send-error" className="text-sm text-destructive">
                  {sendError}
                </p>
              ) : null}
              <Button
                type="submit"
                data-testid="chat-send"
                disabled={sending || draft.trim().length === 0}
                className="self-end"
              >
                {sending ? t('sending') : t('send')}
              </Button>
            </form>
          ) : null}
        </>
      )}
    </section>
  );
}
