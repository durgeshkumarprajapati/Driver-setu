import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hasPermission } from '@/shared/auth';
import { ForbiddenError, UnauthorizedError } from '@/shared/errors';

const requirePermission = vi.fn();
vi.mock('@/modules/identity', () => ({
  requirePermission: (p: string) => requirePermission(p),
}));

import { GET } from '@/app/api/admin/system-status/route';

describe('GET /api/admin/system-status', () => {
  beforeEach(() => requirePermission.mockReset());

  it('uses the admin:access permission and denies customers and drivers', () => {
    expect(hasPermission(['ADMIN'], 'admin:access')).toBe(true);
    expect(hasPermission(['CUSTOMER'], 'admin:access')).toBe(false);
    expect(hasPermission(['DRIVER'], 'admin:access')).toBe(false);
  });

  it('401 when signed out, 403 for non-admins', async () => {
    requirePermission.mockRejectedValueOnce(new UnauthorizedError());
    expect((await GET()).status).toBe(401);
    requirePermission.mockRejectedValueOnce(new ForbiddenError());
    expect((await GET()).status).toBe(403);
    expect(requirePermission).toHaveBeenCalledWith('admin:access');
  });

  it('returns provider states with no secret values for an admin', async () => {
    requirePermission.mockResolvedValueOnce({ userId: 'u1' });
    const secrets = {
      SESSION_SECRET: 'zzzz-session-secret-0123456789abcdef-zzzz',
      RAZORPAY_KEY_SECRET: 'razorpay-secret-do-not-leak-1234',
      CRON_SECRET: 'cron-secret-do-not-leak-123456',
    };
    const saved = { ...process.env };
    Object.assign(process.env, secrets);
    try {
      const res = await GET();
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const text = await res.text();
      for (const v of Object.values(secrets)) expect(text).not.toContain(v);
      const json = JSON.parse(text) as { status: { providers: { id: string }[] } };
      expect(json.status.providers.map((p) => p.id)).toEqual([
        'payments',
        'sms',
        'email',
        'storage',
        'rateLimiter',
        'push',
        'cron',
      ]);
    } finally {
      for (const k of Object.keys(secrets)) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });
});
