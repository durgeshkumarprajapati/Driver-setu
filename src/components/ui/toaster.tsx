'use client';

import { Toaster as SonnerToaster } from 'sonner';

export function Toaster() {
  return (
    <SonnerToaster
      position="bottom-right"
      toastOptions={{
        style: {
          background: '#FFFFFF',
          color: '#263445',
          border: '1px solid #E0E2EB',
        },
      }}
    />
  );
}
