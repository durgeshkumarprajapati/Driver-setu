/** Pure chat rules: when a booking's chat is open, how long history is readable, message normalisation. */

export const CHAT_BODY_MIN = 1;
export const CHAT_BODY_MAX = 500;
/** Raw input is capped before normalisation so a huge payload is rejected cheaply. */
export const CHAT_RAW_BODY_MAX = 4000;
export const CHAT_MAX_MESSAGES_PER_BOOKING = 500;
export const CHAT_RATE_LIMIT = { limit: 20, windowMs: 60_000 } as const;
export const CHAT_DEFAULT_PAGE_SIZE = 50;
export const CHAT_MAX_PAGE_SIZE = 100;
/** Chat stays writable this long after the trip completed (or the scheduled end if never completed). */
export const CHAT_OPEN_AFTER_END_MS = 24 * 60 * 60 * 1000;
/** History stays readable (read-only) this long after the end; afterwards the chat is gone (404). */
export const CHAT_HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
/** At most one "new message" notification per conversation per recipient in this window. */
export const CHAT_NOTIFICATION_WINDOW_MS = 120_000;

export type ChatState = 'OPEN' | 'READ_ONLY' | 'CLOSED';
/** EXPIRED = past the retention window; callers answer 404. */
export type ChatAvailability = ChatState | 'EXPIRED';

export interface ChatBookingFacts {
  status: 'REQUESTED' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  /** Set when the driver accepted or rejected. A CANCELLED booking with this set was accepted first. */
  respondedAt: Date | null;
  cancelledAt: Date | null;
  scheduledEndAt: Date;
  tripCompletedAt: Date | null;
}

/**
 * - REQUESTED / REJECTED / CANCELLED-before-acceptance: CLOSED (no chat).
 * - ACCEPTED: OPEN until 24h after trip completion (or scheduled end), READ_ONLY until 30 days after
 *   that, then EXPIRED. Boundaries: at exactly end+24h it is READ_ONLY; at exactly end+30d it is EXPIRED.
 * - CANCELLED after acceptance: READ_ONLY until 30 days after the cancellation, then EXPIRED.
 */
export function deriveChatAvailability(facts: ChatBookingFacts, now: Date): ChatAvailability {
  const t = now.getTime();
  switch (facts.status) {
    case 'REQUESTED':
    case 'REJECTED':
      return 'CLOSED';
    case 'CANCELLED': {
      if (!facts.respondedAt) return 'CLOSED';
      const end = (facts.cancelledAt ?? facts.scheduledEndAt).getTime();
      return t < end + CHAT_HISTORY_RETENTION_MS ? 'READ_ONLY' : 'EXPIRED';
    }
    case 'ACCEPTED': {
      const end = (facts.tripCompletedAt ?? facts.scheduledEndAt).getTime();
      if (t < end + CHAT_OPEN_AFTER_END_MS) return 'OPEN';
      return t < end + CHAT_HISTORY_RETENTION_MS ? 'READ_ONLY' : 'EXPIRED';
    }
    default:
      return 'CLOSED';
  }
}

/**
 * Normalises a message body: unify newlines, strip control characters, trim, and collapse runs of more
 * than 3 consecutive blank lines down to 3. Returns '' for whitespace-only input. The result is plain
 * text; it must only ever be rendered as text (never as HTML).
 */
export function normalizeChatBody(raw: string): string {
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[​-‍⁠﻿]/g, '')
    .trim();
  return cleaned.replace(/\n(?:[ \t]*\n){4,}/g, '\n\n\n\n');
}

export function chatNotificationKey(
  bookingId: string,
  recipientUserId: string,
  nowMs: number
): string {
  return `chat:${bookingId}:${recipientUserId}:${Math.floor(nowMs / CHAT_NOTIFICATION_WINDOW_MS)}`;
}
