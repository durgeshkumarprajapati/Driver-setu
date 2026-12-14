import { ValidationError } from '@/shared/errors';

/**
 * Pure helpers for Razorpay webhook payloads (no I/O). See
 * https://razorpay.com/docs/webhooks/payloads/ for the shapes.
 */
export interface WebhookPaymentEntity {
  id?: string;
  order_id?: string;
  amount?: number;
  currency?: string;
  status?: string;
  error_description?: string;
}

export interface WebhookRefundEntity {
  id?: string;
  payment_id?: string;
  amount?: number;
  currency?: string;
  status?: string;
  /** Unix seconds. */
  created_at?: number;
  receipt?: string | null;
}

export interface ParsedWebhook {
  id?: string;
  event: string;
  payment?: WebhookPaymentEntity;
  refund?: WebhookRefundEntity;
}

export const HANDLED_EVENTS = [
  'payment.captured',
  'payment.failed',
  'refund.created',
  'refund.processed',
  'refund.failed',
] as const;
export type HandledEvent = (typeof HANDLED_EVENTS)[number];

export function isHandledEvent(event: string): event is HandledEvent {
  return (HANDLED_EVENTS as readonly string[]).includes(event);
}

/**
 * A refund webhook can arrive before our own refund row is committed (we call Razorpay first, then
 * commit). Within this window an unmatched refund.processed / refund.failed is answered with 503 so
 * Razorpay retries; afterwards it is treated as a refund made outside the app (logged, 200).
 */
export const REFUND_RETRY_WINDOW_SECONDS = 600;

export function parseWebhookBody(rawBody: string): ParsedWebhook {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    throw new ValidationError('Webhook body is not valid JSON');
  }
  const o = json as {
    id?: unknown;
    event?: unknown;
    payload?: { payment?: { entity?: unknown }; refund?: { entity?: unknown } };
  } | null;
  if (!o || typeof o !== 'object' || typeof o.event !== 'string' || !o.event) {
    throw new ValidationError('Webhook body has no event');
  }
  return {
    id: typeof o.id === 'string' ? o.id : undefined,
    event: o.event,
    payment: (o.payload?.payment?.entity as WebhookPaymentEntity | undefined) ?? undefined,
    refund: (o.payload?.refund?.entity as WebhookRefundEntity | undefined) ?? undefined,
  };
}

/** True only when the provider amount is an integer equal to what we expect and the currency is INR. */
export function amountMatches(
  expectedPaise: number,
  actualPaise: unknown,
  currency: unknown
): boolean {
  if (typeof actualPaise !== 'number' || !Number.isInteger(actualPaise)) return false;
  if (currency !== undefined && currency !== 'INR') return false;
  return actualPaise === expectedPaise;
}

/** Whether an unmatched refund event is still young enough that we should ask the provider to retry. */
export function isWithinRefundRetryWindow(
  refundCreatedAtSeconds: number | undefined,
  nowMs: number
): boolean {
  if (typeof refundCreatedAtSeconds !== 'number') return true;
  return nowMs / 1000 - refundCreatedAtSeconds <= REFUND_RETRY_WINDOW_SECONDS;
}
