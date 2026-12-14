// v2: v1 served /_next/static assets cache-first, which could pin stale JS/CSS. Bumping the name
// makes `activate` delete the old cache.
const SHELL_CACHE = 'driversetu-shell-v2';
const PRECACHE_URLS = ['/en/offline', '/ur/offline', '/icons/icon.svg'];

const PRIVATE_ROUTE_PREFIXES = ['/api/', '/customer', '/driver', '/admin', '/login', '/reset-password'];

function isPrivateOrApiPath(pathname) {
  const withoutLocale = pathname.replace(/^\/(en|hi|bn|mr|te|ta|gu|ur|kn|or|ml)(?=\/|$)/, '');
  const target = withoutLocale || '/';
  return PRIVATE_ROUTE_PREFIXES.some(
    (prefix) => pathname.startsWith(prefix) || target.startsWith(prefix)
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    // Best-effort precache: one unavailable URL must not abort installation (push needs an active worker)
    caches
      .open(SHELL_CACHE)
      .then((cache) => Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== SHELL_CACHE).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_USER_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    );
  }
});

// ---- Web Push (VAPID) ----------------------------------------------------------------------
// Payloads are produced by the server (title/body already localized, a same-origin path in `url`).
// They never contain OTPs, tokens or personal details. Every push MUST show a notification
// (userVisibleOnly), so a malformed payload still produces a generic one.

function safeNotificationUrl(value) {
  try {
    const url = new URL(typeof value === 'string' ? value : '/', self.location.origin);
    return url.origin === self.location.origin ? url.pathname + url.search : '/';
  } catch {
    return '/';
  }
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'DriverSetu';
  const options = {
    body: typeof data.body === 'string' ? data.body : '',
    icon: '/icons/driversetu_app_icon_square.jpeg',
    data: { url: safeNotificationUrl(data.url) },
  };
  if (typeof data.tag === 'string' && data.tag) {
    options.tag = data.tag;
    options.renotify = true;
  }
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = safeNotificationUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          const focused = await client.focus();
          if (focused && 'navigate' in focused) return focused.navigate(target);
          return focused;
        }
      }
      return self.clients.openWindow(target);
    })
  );
});

// The browser rotated/expired the subscription: re-subscribe with the same key and re-register it.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const key =
          event.oldSubscription &&
          event.oldSubscription.options &&
          event.oldSubscription.options.applicationServerKey;
        if (!key) return;
        const sub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        });
        await fetch('/api/push/subscriptions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(sub.toJSON()),
        });
      } catch {
        // The user can re-enable notifications from the app; nothing else to do here.
      }
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Strict Security Rule: NEVER cache API responses, OTPs, auth, or private portal routes
  if (isPrivateOrApiPath(url.pathname) || request.headers.has('Authorization')) {
    if (request.mode === 'navigate') {
      event.respondWith(
        fetch(request).catch(async () => {
          const fallbackUrl = url.pathname.startsWith('/ur') ? '/ur/offline' : '/en/offline';
          const cached = await caches.match(fallbackUrl);
          return cached || new Response('Offline — connection required', { status: 503 });
        })
      );
    }
    return;
  }

  // Static assets: NETWORK-FIRST. The cache is only an offline fallback, so a new deployment (or a
  // dev rebuild, where chunk URLs are not content-hashed) can never be shadowed by an old copy.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && response.headers.get('Cache-Control') !== 'no-store') {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) || Response.error())
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const fallbackUrl = url.pathname.startsWith('/ur') ? '/ur/offline' : '/en/offline';
        return (
          (await caches.match(fallbackUrl)) ||
          new Response('Offline — please reconnect', { status: 503 })
        );
      })
    );
  }
});
