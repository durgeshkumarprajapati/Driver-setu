import { spawnSync } from 'node:child_process';

/**
 * Prisma-shaped access for e2e specs. Playwright runs specs as CommonJS and cannot load the ESM
 * Prisma client, so each call runs `scripts/e2e-db-call.ts` through tsx and returns its JSON.
 * Dates in results come back as ISO strings; pass Dates in arguments freely.
 */
function serialize(value: unknown): string {
  return JSON.stringify(value ?? null, function (this: Record<string, unknown>, key, v) {
    const raw = this[key];
    return raw instanceof Date ? { __date: raw.toISOString() } : v;
  });
}

function call(model: string, method: string, args: unknown): unknown {
  const res = spawnSync('npx', ['tsx', 'scripts/e2e-db-call.ts'], {
    input: `{"model":${JSON.stringify(model)},"method":${JSON.stringify(method)},"args":${serialize(args)}}`,
    encoding: 'utf8',
    cwd: process.cwd(),
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.status !== 0) {
    throw new Error(`db ${model}.${method} failed: ${res.stderr || res.stdout}`);
  }
  const marker = res.stdout.lastIndexOf('@@RESULT@@');
  if (marker < 0) throw new Error(`db ${model}.${method}: no result in output`);
  return JSON.parse(res.stdout.slice(marker + '@@RESULT@@'.length));
}

// Results are untyped JSON by design (the spec reads fields it just wrote).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Delegate = Record<string, (args?: unknown) => Promise<any>>;

/** `{ __hash: 'pw' }` inside create data becomes a password hash in the child process. */
export const hashed = (password: string) => ({ __hash: password });

export const prisma = new Proxy({ $disconnect: async () => undefined } as Record<string, unknown>, {
  get(target, model: string) {
    if (model in target) return target[model];
    if (model === 'then') return undefined;
    return new Proxy(
      {},
      {
        get: (_t, method: string) => async (args?: unknown) => call(model, method, args),
      }
    ) as Delegate;
  },
}) as unknown as Record<string, Delegate> & { $disconnect: () => Promise<void> };

/**
 * Cancels open requests that earlier (failed) runs left on the demo drivers, so fixed time slots
 * never collide with stale data. Only touches requests older than 10 minutes, so it cannot race
 * a booking another spec is making right now.
 */
export async function cancelStaleDemoRequests(ownCustomerName?: string): Promise<void> {
  // A spec's own leftovers (matched by its customer name) are cleared at any age, because that
  // spec is the only one creating them and it is about to create fresh ones.
  if (ownCustomerName) {
    await prisma.booking.updateMany({
      where: { status: 'REQUESTED', customer: { fullName: ownCustomerName } },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
  }
  await prisma.booking.updateMany({
    where: {
      status: 'REQUESTED',
      createdAt: { lt: new Date(Date.now() - 10 * 60_000) },
      driverProfile: { isDemoData: true },
    },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });
}
