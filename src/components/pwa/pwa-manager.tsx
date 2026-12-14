'use client';

import { useEffect } from 'react';

export async function clearPwaCachesOnLogout(): Promise<void> {
  if (typeof window === 'undefined') return;
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_USER_CACHES' });
  }
  if ('caches' in window) {
    const keys = await window.caches.keys();
    await Promise.all(keys.map((k) => window.caches.delete(k)));
  }
}

export function PwaManager() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Service worker registration is progressive enhancement; never block UI
    });
  }, []);

  return null;
}
