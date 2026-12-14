import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    globals: true,
    clearMocks: true,
    fileParallelism: false,
    // Integration tests sign payments with the built-in test provider's secret; never let a developer's
    // real Razorpay keys in .env redirect them to the live API.
    env: { PAYMENT_PROVIDER: 'test' },
    server: {
      deps: {
        inline: ['next-intl'],
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      'next/navigation': path.resolve(__dirname, './node_modules/next/navigation.js'),
    },
  },
});
