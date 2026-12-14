import { describe, expect, it } from 'vitest';
import {
  CHAT_HISTORY_RETENTION_MS,
  CHAT_OPEN_AFTER_END_MS,
  chatNotificationKey,
  deriveChatAvailability,
  normalizeChatBody,
  type ChatBookingFacts,
} from '@/modules/chat/domain/chat-rules';
import { listMessagesQuerySchema, sendMessageSchema } from '@/modules/chat/validation/chat-schema';

const END = new Date('2026-06-10T12:00:00Z');
const at = (ms: number) => new Date(END.getTime() + ms);
const facts = (over: Partial<ChatBookingFacts>): ChatBookingFacts => ({
  status: 'ACCEPTED',
  respondedAt: new Date('2026-06-01T00:00:00Z'),
  cancelledAt: null,
  scheduledEndAt: END,
  tripCompletedAt: null,
  ...over,
});

describe('deriveChatAvailability', () => {
  it('is CLOSED for REQUESTED, REJECTED and CANCELLED-before-acceptance', () => {
    expect(deriveChatAvailability(facts({ status: 'REQUESTED', respondedAt: null }), END)).toBe(
      'CLOSED'
    );
    expect(deriveChatAvailability(facts({ status: 'REJECTED' }), END)).toBe('CLOSED');
    expect(
      deriveChatAvailability(
        facts({ status: 'CANCELLED', respondedAt: null, cancelledAt: END }),
        END
      )
    ).toBe('CLOSED');
  });

  it('is OPEN for ACCEPTED until 24h after the scheduled end, READ_ONLY after, EXPIRED after 30 days', () => {
    const f = facts({});
    expect(deriveChatAvailability(f, at(-3 * 3_600_000))).toBe('OPEN');
    expect(deriveChatAvailability(f, at(CHAT_OPEN_AFTER_END_MS - 1))).toBe('OPEN');
    expect(deriveChatAvailability(f, at(CHAT_OPEN_AFTER_END_MS))).toBe('READ_ONLY');
    expect(deriveChatAvailability(f, at(CHAT_HISTORY_RETENTION_MS - 1))).toBe('READ_ONLY');
    expect(deriveChatAvailability(f, at(CHAT_HISTORY_RETENTION_MS))).toBe('EXPIRED');
  });

  it('uses the trip completion time instead of the scheduled end when present', () => {
    const completed = at(-2 * 3_600_000);
    const f = facts({ tripCompletedAt: completed });
    expect(
      deriveChatAvailability(f, new Date(completed.getTime() + CHAT_OPEN_AFTER_END_MS - 1))
    ).toBe('OPEN');
    expect(deriveChatAvailability(f, new Date(completed.getTime() + CHAT_OPEN_AFTER_END_MS))).toBe(
      'READ_ONLY'
    );
    expect(
      deriveChatAvailability(f, new Date(completed.getTime() + CHAT_HISTORY_RETENTION_MS))
    ).toBe('EXPIRED');
  });

  it('keeps a booking cancelled after acceptance read-only for 30 days from cancellation', () => {
    const cancelledAt = at(-5 * 3_600_000);
    const f = facts({ status: 'CANCELLED', cancelledAt });
    expect(deriveChatAvailability(f, new Date(cancelledAt.getTime() + 1000))).toBe('READ_ONLY');
    expect(
      deriveChatAvailability(f, new Date(cancelledAt.getTime() + CHAT_HISTORY_RETENTION_MS - 1))
    ).toBe('READ_ONLY');
    expect(
      deriveChatAvailability(f, new Date(cancelledAt.getTime() + CHAT_HISTORY_RETENTION_MS))
    ).toBe('EXPIRED');
  });
});

describe('normalizeChatBody', () => {
  it('trims and keeps ordinary text', () => {
    expect(normalizeChatBody('  hello there  ')).toBe('hello there');
  });
  it('returns empty for whitespace-only input', () => {
    expect(normalizeChatBody('   \n\t \n ')).toBe('');
  });
  it('normalises CRLF and strips control characters', () => {
    expect(normalizeChatBody('a\r\nb\u0000c\u0007')).toBe('a\nbc');
  });
  it('collapses more than 3 consecutive blank lines to 3 and leaves 3 alone', () => {
    expect(normalizeChatBody('a\n\n\n\n\n\n\nb')).toBe('a\n\n\n\nb');
    expect(normalizeChatBody('a\n\n\n\nb')).toBe('a\n\n\n\nb');
    expect(normalizeChatBody('a\n\nb')).toBe('a\n\nb');
  });
  it('does not alter HTML (it is only ever rendered as text)', () => {
    expect(normalizeChatBody('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('chat schemas', () => {
  it('accepts a normal body and normalises it', () => {
    const r = sendMessageSchema.safeParse({ body: '  Hi!  ' });
    expect(r.success && r.data.body).toBe('Hi!');
  });
  it('rejects empty, whitespace-only, over-500 and unknown keys', () => {
    expect(sendMessageSchema.safeParse({ body: '' }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ body: '   \n  ' }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ body: 'x'.repeat(501) }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ body: 'x'.repeat(500) }).success).toBe(true);
    expect(sendMessageSchema.safeParse({ body: 'hi', role: 'ADMIN' }).success).toBe(false);
    expect(sendMessageSchema.safeParse({}).success).toBe(false);
  });
  it('validates the optional clientMessageId as uuid', () => {
    expect(
      sendMessageSchema.safeParse({
        body: 'hi',
        clientMessageId: '3f2b8c1e-5d4a-4b6f-9a1c-2e7d8f0a1b2c',
      }).success
    ).toBe(true);
    expect(sendMessageSchema.safeParse({ body: 'hi', clientMessageId: 'nope' }).success).toBe(
      false
    );
  });
  it('validates list query bounds', () => {
    expect(listMessagesQuerySchema.safeParse({ limit: '50' }).success).toBe(true);
    expect(listMessagesQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(listMessagesQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(listMessagesQuerySchema.safeParse({ extra: '1' }).success).toBe(false);
  });
});

describe('chatNotificationKey', () => {
  it('is stable within a 2-minute window and changes across windows', () => {
    const base = 1_800_000_000_000 - (1_800_000_000_000 % 120_000);
    expect(chatNotificationKey('b', 'u', base)).toBe(chatNotificationKey('b', 'u', base + 119_999));
    expect(chatNotificationKey('b', 'u', base)).not.toBe(
      chatNotificationKey('b', 'u', base + 120_000)
    );
    expect(chatNotificationKey('b', 'u1', base)).not.toBe(chatNotificationKey('b', 'u2', base));
  });
});
