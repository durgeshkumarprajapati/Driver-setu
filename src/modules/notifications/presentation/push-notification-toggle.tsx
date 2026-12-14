'use client';

import { useCallback, useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type PushState =
  'checking' | 'unsupported' | 'unsupported-ios' | 'not-configured' | 'denied' | 'off' | 'on';

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function bufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (!existing) await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  // `ready` resolves once a worker controls the scope; guard against it never resolving.
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('sw-timeout')), 15_000)),
  ]);
}

async function postJson(url: string, method: 'POST' | 'DELETE', body?: unknown): Promise<Response> {
  return fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/**
 * Lets the signed-in user turn browser (Web Push / VAPID) notifications on or off for THIS
 * device and send themselves a test notification. State reflects the real browser permission,
 * the real subscription, and the server's configuration.
 */
export function PushNotificationToggle() {
  const t = useTranslations('push');
  const [state, setState] = useState<PushState>('checking');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const refresh = useCallback(async () => {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
      setState(isIos ? 'unsupported-ios' : 'unsupported');
      return;
    }

    try {
      const cfgRes = await fetch('/api/push/config', { credentials: 'same-origin' });
      const cfg = cfgRes.ok
        ? ((await cfgRes.json()) as { configured: boolean; publicKey: string | null })
        : { configured: false, publicKey: null };
      if (!cfg.configured || !cfg.publicKey) {
        setState('not-configured');
        return;
      }
      if (Notification.permission === 'denied') {
        setState('denied');
        return;
      }

      const reg = await getRegistration();
      const sub = await reg.pushManager.getSubscription();
      if (!sub || Notification.permission !== 'granted') {
        setState('off');
        return;
      }

      // Server keys rotated since this browser subscribed: that subscription can never receive pushes.
      const subKey = bufferToBase64Url(sub.options.applicationServerKey);
      if (subKey && subKey !== cfg.publicKey) {
        await sub.unsubscribe();
        setState('off');
        return;
      }

      // Re-sync (idempotent) in case the server lost this subscription
      const res = await postJson('/api/push/subscriptions', 'POST', sub.toJSON());
      setState(res.ok ? 'on' : 'off');
    } catch {
      setState('off');
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function enable() {
    setBusy(true);
    setMessage(null);
    try {
      const cfgRes = await fetch('/api/push/config', { credentials: 'same-origin' });
      const cfg = (await cfgRes.json()) as { configured: boolean; publicKey: string | null };
      if (!cfg.configured || !cfg.publicKey) {
        setState('not-configured');
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off');
        return;
      }

      // Each step reports what actually failed (and logs the cause) so problems are diagnosable.
      let reg: ServiceWorkerRegistration;
      try {
        reg = await getRegistration();
      } catch (err) {
        console.error('[push] service worker did not become ready', err);
        setMessage({ kind: 'error', text: t('errorServiceWorker') });
        return;
      }

      let sub: PushSubscription;
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(cfg.publicKey),
        });
      } catch (err) {
        console.error('[push] browser could not subscribe', err);
        setMessage({ kind: 'error', text: t('errorSubscribe') });
        return;
      }

      const res = await postJson('/api/push/subscriptions', 'POST', sub.toJSON());
      if (!res.ok) {
        console.error('[push] server rejected the subscription', res.status);
        await sub.unsubscribe(); // do not leave a browser subscription the server does not know about
        setMessage({ kind: 'error', text: t('errorServer') });
        setState('off');
        return;
      }
      setState('on');
      setMessage({ kind: 'ok', text: t('enabledMessage') });
    } catch (err) {
      console.error('[push] enable failed', err);
      setMessage({ kind: 'error', text: t('errorGeneric') });
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setMessage(null);
    try {
      const reg = await getRegistration();
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await postJson('/api/push/subscriptions', 'DELETE', { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setState('off');
      setMessage({ kind: 'ok', text: t('disabledMessage') });
    } catch {
      setMessage({ kind: 'error', text: t('errorGeneric') });
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await postJson('/api/push/test', 'POST');
      const data = (await res.json().catch(() => null)) as {
        sent?: number;
        total?: number;
        failed?: number;
      } | null;
      if (res.ok && data && (data.sent ?? 0) > 0) {
        setMessage({
          kind: 'ok',
          text: t('testSent', { sent: data.sent ?? 0, total: data.total ?? 0 }),
        });
      } else {
        setMessage({ kind: 'error', text: t('testFailed') });
      }
    } catch {
      setMessage({ kind: 'error', text: t('testFailed') });
    } finally {
      setBusy(false);
    }
  }

  const statusText: Record<PushState, string> = {
    checking: t('statusChecking'),
    unsupported: t('unsupported'),
    'unsupported-ios': t('unsupportedIos'),
    'not-configured': t('notConfigured'),
    denied: t('denied'),
    off: t('statusOff'),
    on: t('statusOn'),
  };

  return (
    <Card data-testid="push-notification-toggle">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <BellRing className="h-5 w-5 text-primary" aria-hidden="true" />
            <span>{t('title')}</span>
          </CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </div>
        <Badge variant={state === 'on' ? 'success' : 'outline'}>
          {state === 'on' ? t('badgeOn') : t('badgeOff')}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground" role="status" data-testid="push-status">
          {statusText[state]}
        </p>
        <div className="flex flex-wrap gap-2">
          {state === 'off' ? (
            <Button size="sm" onClick={enable} disabled={busy}>
              {busy ? t('working') : t('enable')}
            </Button>
          ) : null}
          {state === 'on' ? (
            <>
              <Button size="sm" variant="outline" onClick={sendTest} disabled={busy}>
                {busy ? t('working') : t('sendTest')}
              </Button>
              <Button size="sm" variant="ghost" onClick={disable} disabled={busy}>
                {t('disable')}
              </Button>
            </>
          ) : null}
        </div>
        {message ? (
          <p
            role={message.kind === 'error' ? 'alert' : 'status'}
            className={
              message.kind === 'error' ? 'text-sm text-destructive' : 'text-sm text-success'
            }
          >
            {message.text}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
