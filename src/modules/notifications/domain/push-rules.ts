import { z } from 'zod';
import { DEFAULT_LOCALE, isSupportedLocale, type AppLocale } from '@/config/locales';

/** Max subscriptions kept per user (one per browser/device); oldest are pruned beyond this. */
export const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10;
/** A subscription that fails this many times in a row is treated as dead and removed. */
export const MAX_PUSH_FAILURES = 5;

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/**
 * Shape of `PushSubscription.toJSON()` from the browser. Only HTTPS endpoints are accepted and
 * key material is length/charset-bounded, so arbitrary data cannot be stored or fetched.
 */
export const pushSubscriptionSchema = z
  .object({
    // Browsers include this in PushSubscription.toJSON() (usually null); it is accepted and ignored.
    expirationTime: z.number().nullable().optional(),
    endpoint: z
      .string()
      .trim()
      .max(2048)
      .refine((v) => {
        try {
          const u = new URL(v);
          return u.protocol === 'https:' && !u.username && !u.password;
        } catch {
          return false;
        }
      }, 'Push endpoint must be an https URL'),
    keys: z
      .object({
        p256dh: z.string().trim().min(80).max(200).regex(BASE64URL),
        auth: z.string().trim().min(16).max(64).regex(BASE64URL),
      })
      .strict(),
  })
  .strict();

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushUnsubscribeSchema = z
  .object({ endpoint: z.string().trim().min(1).max(2048) })
  .strict();

export interface PushPayload {
  title: string;
  body: string;
  /** Same-origin path the notification opens, already locale-prefixed. */
  url: string;
  /** Collapses duplicate notifications for the same event on the device. */
  tag: string;
  notificationId?: string;
}

export function resolvePushLocale(value: string | null | undefined): AppLocale {
  return value && isSupportedLocale(value) ? value : DEFAULT_LOCALE;
}

/** Only same-origin relative paths are ever placed in a payload (no open redirect via click). */
export function toSafeLocalizedUrl(
  locale: AppLocale,
  actionUrl: string | null | undefined
): string {
  const path =
    actionUrl && actionUrl.startsWith('/') && !actionUrl.startsWith('//') ? actionUrl : '/';
  return `/${locale}${path === '/' ? '' : path}`;
}

/** Fills `{name}` placeholders. Unknown placeholders are left untouched. */
export function interpolate(
  template: string,
  params: Record<string, string | number | boolean>
): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match
  );
}

export function lookupMessage(messages: unknown, dottedKey: string): string | null {
  let cur: unknown = messages;
  for (const part of dottedKey.split('.')) {
    if (typeof cur !== 'object' || cur === null || !(part in cur)) return null;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === 'string' ? cur : null;
}

export function buildPushPayload(input: {
  title: string;
  body: string;
  locale: AppLocale;
  actionUrl?: string | null;
  tag: string;
  notificationId?: string;
}): PushPayload {
  return {
    title: input.title.slice(0, 120),
    body: input.body.slice(0, 300),
    url: toSafeLocalizedUrl(input.locale, input.actionUrl),
    tag: input.tag.slice(0, 80),
    ...(input.notificationId ? { notificationId: input.notificationId } : {}),
  };
}
