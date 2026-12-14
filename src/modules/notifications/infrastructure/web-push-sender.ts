import { WebPushError, sendNotification } from 'web-push';
import type { PushPayload } from '@/modules/notifications/domain/push-rules';

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export type VapidStatus =
  { configured: true; config: VapidConfig } | { configured: false; reason: string };

function decodeBase64Url(value: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return null;
  try {
    return Buffer.from(value, 'base64url');
  } catch {
    return null;
  }
}

/** VAPID is enabled only when all three variables are present, the subject is valid and the keys are well-formed P-256 keys. */
export function getVapidStatus(env: Record<string, string | undefined> = process.env): VapidStatus {
  const publicKey = env['VAPID_PUBLIC_KEY']?.trim();
  const privateKey = env['VAPID_PRIVATE_KEY']?.trim();
  const subject = env['VAPID_SUBJECT']?.trim();
  if (!publicKey || !privateKey || !subject) {
    return {
      configured: false,
      reason:
        'Web Push VAPID keys (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT) are not configured.',
    };
  }
  if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/.test(subject)) {
    return {
      configured: false,
      reason: 'VAPID_SUBJECT must be a mailto: address or an https:// URL.',
    };
  }
  // Public key: 65-byte uncompressed P-256 point (0x04 prefix). Private key: 32 bytes.
  const pub = decodeBase64Url(publicKey);
  if (!pub || pub.length !== 65 || pub[0] !== 0x04) {
    return {
      configured: false,
      reason:
        'VAPID_PUBLIC_KEY is not a valid P-256 public key. Regenerate with: npx web-push generate-vapid-keys',
    };
  }
  const priv = decodeBase64Url(privateKey);
  if (!priv || priv.length !== 32) {
    return {
      configured: false,
      reason:
        'VAPID_PRIVATE_KEY is not a valid P-256 private key. Regenerate with: npx web-push generate-vapid-keys',
    };
  }
  return { configured: true, config: { publicKey, privateKey, subject } };
}

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  p256dhKey: string;
  authKey: string;
}

export interface PushSendResult {
  ok: boolean;
  /** HTTP status returned by the browser vendor's push service, when there was a response. */
  statusCode: number | null;
  /** 404/410: the subscription no longer exists and must be deleted. */
  gone: boolean;
  error: string | null;
}

type SendFn = typeof sendNotification;

/** Seconds a push is held by the push service if the device is offline. Booking requests go stale quickly. */
const PUSH_TTL_SECONDS = 60 * 60;
const PUSH_TIMEOUT_MS = 5_000;

/**
 * Sends one encrypted Web Push message. Success means the browser vendor's push service
 * (FCM / Mozilla / Apple) ACCEPTED the message (HTTP 2xx); it queues it for the device.
 * Errors never include the subscription endpoint or key material.
 */
export async function sendWebPush(
  subscription: StoredPushSubscription,
  payload: PushPayload,
  config: VapidConfig,
  send: SendFn = sendNotification
): Promise<PushSendResult> {
  try {
    const res = await send(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dhKey, auth: subscription.authKey },
      },
      JSON.stringify(payload),
      {
        vapidDetails: {
          subject: config.subject,
          publicKey: config.publicKey,
          privateKey: config.privateKey,
        },
        TTL: PUSH_TTL_SECONDS,
        urgency: 'high',
        timeout: PUSH_TIMEOUT_MS,
      }
    );
    return { ok: true, statusCode: res.statusCode, gone: false, error: null };
  } catch (err) {
    if (err instanceof WebPushError) {
      const gone = err.statusCode === 404 || err.statusCode === 410;
      return {
        ok: false,
        statusCode: err.statusCode,
        gone,
        error: `Push service responded with HTTP ${err.statusCode}`,
      };
    }
    return {
      ok: false,
      statusCode: null,
      gone: false,
      error: 'Push request failed before a response was received',
    };
  }
}
