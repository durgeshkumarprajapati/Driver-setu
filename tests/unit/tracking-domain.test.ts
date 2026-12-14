import { describe, expect, it } from 'vitest';
import { bounds } from '@/config/service-area';
import { createBookingSchema } from '@/modules/booking/validation/booking-schema';
import {
  estimateEta,
  etaMinutes,
  haversineKm,
  isInJabalpur,
  isPlausibleDriverPosition,
  isRecordedAtAcceptable,
  isStale,
  isTrackableTripStatus,
  isValidCoordinate,
} from '@/modules/tracking/domain';
import { postLocationSchema } from '@/modules/tracking/validation/tracking-schema';
import {
  buildTileUrl,
  fitView,
  project,
  unproject,
  visibleTiles,
  worldSize,
} from '@/components/map/projection';

describe('haversine', () => {
  it('is zero for identical points and ~111.2 km per degree of latitude', () => {
    expect(haversineKm({ lat: 23.18, lng: 79.98 }, { lat: 23.18, lng: 79.98 })).toBe(0);
    expect(haversineKm({ lat: 23, lng: 80 }, { lat: 24, lng: 80 })).toBeCloseTo(111.2, 0);
  });
  it('is symmetric', () => {
    const a = { lat: 23.1, lng: 79.9 };
    const b = { lat: 23.4, lng: 80.2 };
    expect(haversineKm(a, b)).toBeCloseTo(haversineKm(b, a), 9);
  });
});

describe('ETA', () => {
  it('uses distance * 1.3 / speed, rounded up, minimum 1', () => {
    // 10 km * 1.3 / 26 kmph = 0.5 h = 30 min
    expect(etaMinutes(10, 26)).toBe(30);
    // 10 km * 1.3 / 25 = 31.2 min -> 32
    expect(etaMinutes(10, 25)).toBe(32);
    expect(etaMinutes(0, 25)).toBe(1);
    expect(etaMinutes(0.01, 25)).toBe(1);
  });
  it('rejects bad input', () => {
    expect(() => etaMinutes(-1, 25)).toThrow();
    expect(() => etaMinutes(1, 0)).toThrow();
  });
  it('estimateEta is always approximate', () => {
    const e = estimateEta({ lat: 23.2215, lng: 79.9864 }, { lat: 23.1815, lng: 79.9864 }, 25);
    expect(e.etaApproximate).toBe(true);
    expect(e.distanceKm).toBeCloseTo(4.45, 1);
    expect(e.etaMinutes).toBe(Math.ceil(((4.448 * 1.3) / 25) * 60));
  });
});

describe('staleness and timestamps', () => {
  const now = Date.parse('2026-12-10T10:00:00Z');
  it('is stale only after 2 minutes', () => {
    expect(isStale(now - 119_000, now)).toBe(false);
    expect(isStale(now - 120_000, now)).toBe(false);
    expect(isStale(now - 121_000, now)).toBe(true);
  });
  it('accepts <=2 min future and <=5 min past only', () => {
    expect(isRecordedAtAcceptable(now + 119_000, now)).toBe(true);
    expect(isRecordedAtAcceptable(now + 121_000, now)).toBe(false);
    expect(isRecordedAtAcceptable(now - 299_000, now)).toBe(true);
    expect(isRecordedAtAcceptable(now - 301_000, now)).toBe(false);
  });
  it('knows trackable statuses', () => {
    expect(isTrackableTripStatus('DRIVER_EN_ROUTE')).toBe(true);
    expect(isTrackableTripStatus('DRIVER_ARRIVED')).toBe(true);
    expect(isTrackableTripStatus('TRIP_IN_PROGRESS')).toBe(true);
    expect(isTrackableTripStatus('ACCEPTED_PENDING_START')).toBe(false);
    expect(isTrackableTripStatus('TRIP_COMPLETED')).toBe(false);
  });
});

describe('coordinates and bounds', () => {
  it('validates ranges', () => {
    expect(isValidCoordinate(23, 80)).toBe(true);
    expect(isValidCoordinate(91, 80)).toBe(false);
    expect(isValidCoordinate(23, 181)).toBe(false);
    expect(isValidCoordinate(NaN, 80)).toBe(false);
    expect(isValidCoordinate('23', 80)).toBe(false);
  });
  it('checks the Jabalpur box and the generous ping box', () => {
    expect(isInJabalpur(23.18, 79.98)).toBe(true);
    expect(isInJabalpur(bounds.maxLat + 0.01, 79.98)).toBe(false);
    expect(isPlausibleDriverPosition(bounds.maxLat + 0.2, 79.98)).toBe(true);
    expect(isPlausibleDriverPosition(bounds.maxLat + 0.4, 79.98)).toBe(false);
    expect(isPlausibleDriverPosition(28.6, 77.2)).toBe(false);
  });
});

describe('zod schemas', () => {
  it('post location: strict, ranges, optionals', () => {
    expect(postLocationSchema.safeParse({ lat: 23.2, lng: 79.9 }).success).toBe(true);
    expect(
      postLocationSchema.safeParse({
        lat: 23.2,
        lng: 79.9,
        accuracyM: 5,
        headingDeg: 90,
        speedMps: 3,
        recordedAt: '2026-12-10T10:00:00Z',
      }).success
    ).toBe(true);
    expect(postLocationSchema.safeParse({ lat: 100, lng: 79.9 }).success).toBe(false);
    expect(postLocationSchema.safeParse({ lat: 23.2 }).success).toBe(false);
    expect(postLocationSchema.safeParse({ lat: 23.2, lng: 79.9, phone: 'x' }).success).toBe(false);
    expect(postLocationSchema.safeParse({ lat: '23.2', lng: 79.9 }).success).toBe(false);
  });

  const base = {
    driverProfileId: 'd1',
    bookingType: 'HOURLY' as const,
    pickupAddressText: '10 Napier Town',
    pickupCity: 'Jabalpur',
    scheduledStartAt: '2026-12-20T10:00:00Z',
    durationHours: 2,
    idempotencyKey: 'idem-key-0001',
  };
  it('booking pickup pin: optional, both-or-neither, inside bounds', () => {
    expect(createBookingSchema.safeParse(base).success).toBe(true);
    expect(
      createBookingSchema.safeParse({ ...base, pickupLat: 23.18, pickupLng: 79.98 }).success
    ).toBe(true);
    expect(createBookingSchema.safeParse({ ...base, pickupLat: 23.18 }).success).toBe(false);
    expect(createBookingSchema.safeParse({ ...base, pickupLng: 79.98 }).success).toBe(false);
    expect(
      createBookingSchema.safeParse({ ...base, pickupLat: 28.6, pickupLng: 77.2 }).success
    ).toBe(false);
  });
});

describe('map projection', () => {
  it('projects the origin to the centre of the world', () => {
    const p = project({ lat: 0, lng: 0 }, 2);
    expect(p.x).toBeCloseTo(worldSize(2) / 2, 6);
    expect(p.y).toBeCloseTo(worldSize(2) / 2, 6);
  });
  it('round-trips project/unproject', () => {
    const pt = { lat: 23.1815, lng: 79.9864 };
    const back = unproject(project(pt, 15).x, project(pt, 15).y, 15);
    expect(back.lat).toBeCloseTo(pt.lat, 6);
    expect(back.lng).toBeCloseTo(pt.lng, 6);
  });
  it('matches the slippy tile index for Jabalpur at zoom 12', () => {
    const p = project({ lat: 23.1815, lng: 79.9864 }, 12);
    expect(Math.floor(p.x / 256)).toBe(2958);
    expect(Math.floor(p.y / 256)).toBe(1776);
  });
  it('builds tile urls', () => {
    expect(buildTileUrl('https://t/{z}/{x}/{y}.png', 12, 5, 6)).toBe('https://t/12/5/6.png');
  });
  it('fits points: single -> fixed zoom; two points -> both inside viewport', () => {
    const single = fitView([{ lat: 23.18, lng: 79.98 }], 300, 260);
    expect(single.zoom).toBe(15);
    const a = { lat: 23.18, lng: 79.95 };
    const b = { lat: 23.22, lng: 80.0 };
    const fit = fitView([a, b], 300, 260, { padding: 30, fallback: a });
    const pa = project(a, fit.zoom);
    const pb = project(b, fit.zoom);
    expect(Math.abs(pa.x - pb.x)).toBeLessThanOrEqual(300 - 60);
    expect(Math.abs(pa.y - pb.y)).toBeLessThanOrEqual(260 - 60);
    expect(fitView([], 300, 260, { fallback: a }).center).toEqual(a);
  });
  it('lists tiles covering the viewport with pixel offsets', () => {
    const c = project({ lat: 23.1815, lng: 79.9864 }, 12);
    const tiles = visibleTiles(c, 12, 300, 260);
    expect(tiles.length).toBeGreaterThanOrEqual(4);
    expect(tiles.every((t) => t.left > -256 && t.left < 300 && t.top > -256 && t.top < 260)).toBe(
      true
    );
    expect(new Set(tiles.map((t) => t.key)).size).toBe(tiles.length);
  });
});
