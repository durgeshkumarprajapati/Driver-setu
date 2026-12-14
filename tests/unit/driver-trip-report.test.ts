import { describe, expect, it } from 'vitest';
import {
  buildCsv,
  buildDriverTripCsv,
  buildDriverTripCsvFilename,
  buildDriverTripReportWhere,
  CSV_BOM,
  deriveDriverTripRowStatus,
  DRIVER_TRIP_CSV_HEADERS,
  escapeCsvText,
  formatIstDateTime,
  formatPaiseAsInrNumber,
  type DriverTripReportRow,
} from '@/modules/trip/domain/driver-trip-report';
import {
  driverTripExportQuerySchema,
  driverTripReportQuerySchema,
  pickDriverTripParams,
} from '@/modules/trip/validation/driver-trip-report-schema';

const row = (over: Partial<DriverTripReportRow> = {}): DriverTripReportRow => ({
  bookingId: 'b1',
  tripId: 't1',
  bookingRef: 'DS-100001',
  scheduledStartAt: '2026-12-10T20:00:00.000Z',
  status: 'COMPLETED',
  durationHours: 4,
  pickupCity: 'Jabalpur',
  paymentMethod: 'CASH',
  grossPaise: 119_600,
  commissionPaise: 17_940,
  netPaise: 101_660,
  earningStatus: 'CASH_COLLECTED',
  ...over,
});

describe('driver trip report: money + dates', () => {
  it('formats integer paise as rupees with two decimals', () => {
    expect(formatPaiseAsInrNumber(0)).toBe('0.00');
    expect(formatPaiseAsInrNumber(5)).toBe('0.05');
    expect(formatPaiseAsInrNumber(119_600)).toBe('1196.00');
    expect(formatPaiseAsInrNumber(-1050)).toBe('-10.50');
    expect(() => formatPaiseAsInrNumber(10.5)).toThrow(RangeError);
  });

  it('renders timestamps in IST', () => {
    expect(formatIstDateTime('2026-12-10T20:00:00.000Z')).toBe('2026-12-11 01:30');
    expect(formatIstDateTime('2026-12-10T18:29:00.000Z')).toBe('2026-12-10 23:59');
  });
});

describe('driver trip report: CSV', () => {
  it('starts with a UTF-8 BOM and uses CRLF line endings', () => {
    const csv = buildDriverTripCsv([row()]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe(DRIVER_TRIP_CSV_HEADERS.join(','));
    expect(lines[1]).toBe(
      '2026-12-11 01:30,DS-100001,COMPLETED,4,Jabalpur,CASH,1196.00,179.40,1016.60,CASH_COLLECTED'
    );
    expect(lines[2]).toBe('');
  });

  it('writes only the header for an empty report', () => {
    const csv = buildDriverTripCsv([]);
    expect(csv).toBe(`${CSV_BOM}${DRIVER_TRIP_CSV_HEADERS.join(',')}\r\n`);
  });

  it('quotes commas, quotes and newlines', () => {
    expect(escapeCsvText('Napier Town, Jabalpur')).toBe('"Napier Town, Jabalpur"');
    expect(escapeCsvText('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvText('a\nb')).toBe('"a\nb"');
    expect(escapeCsvText('plain')).toBe('plain');
  });

  it('neutralises formula injection in text cells', () => {
    expect(escapeCsvText('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(escapeCsvText('+1+1')).toBe("'+1+1");
    expect(escapeCsvText('-2+3')).toBe("'-2+3");
    expect(escapeCsvText('@cmd')).toBe("'@cmd");
    expect(escapeCsvText('\t=1')).toBe("'\t=1");
    // prefix first, then quote when needed
    expect(escapeCsvText('=HYPERLINK("x","y")')).toBe('"\'=HYPERLINK(""x"",""y"")"');
    const csv = buildDriverTripCsv([row({ pickupCity: '=cmd|"/c calc"!A1' })]);
    expect(csv).toContain(`"'=cmd|""/c calc""!A1"`);
  });

  it('keeps negative money values numeric (refund adjustments) but never user text', () => {
    const csv = buildDriverTripCsv([
      row({ grossPaise: -5000, commissionPaise: -750, netPaise: -4250 }),
    ]);
    expect(csv).toContain(',-50.00,-7.50,-42.50,');
    expect(buildCsv(['h'], [['-5']])).toContain("'-5");
  });

  it('writes blanks for unknown payment method / earning status', () => {
    const csv = buildDriverTripCsv([row({ paymentMethod: null, earningStatus: null })]);
    expect(csv.trim().split('\r\n')[1]).toMatch(/Jabalpur,,1196\.00,.*,$/);
  });

  it('builds the filename from the range', () => {
    expect(buildDriverTripCsvFilename('2026-12-01', '2026-12-31')).toBe(
      'driversetu-trips_2026-12-01_2026-12-31.csv'
    );
    expect(buildDriverTripCsvFilename()).toBe('driversetu-trips_start_today.csv');
  });
});

describe('driver trip report: status + where builder', () => {
  it('derives row status', () => {
    expect(deriveDriverTripRowStatus('CANCELLED', 'ACCEPTED_PENDING_START')).toBe('CANCELLED');
    expect(deriveDriverTripRowStatus('ACCEPTED', 'TRIP_COMPLETED')).toBe('COMPLETED');
    expect(deriveDriverTripRowStatus('ACCEPTED', 'TRIP_IN_PROGRESS')).toBe('IN_PROGRESS');
    expect(deriveDriverTripRowStatus('ACCEPTED', null)).toBe('UPCOMING');
  });

  const clauses = (w: ReturnType<typeof buildDriverTripReportWhere>) =>
    (w.AND ?? []) as Array<Record<string, unknown>>;

  it('always scopes to the driver and excludes declined / unpaid-prepaid bookings', () => {
    const c = clauses(buildDriverTripReportWhere('drv1', { status: 'ALL', payment: 'ALL' }));
    expect(c[0]).toEqual({ driverProfile: { userId: 'drv1' } });
    expect(c[1]).toEqual({ status: { in: ['ACCEPTED', 'CANCELLED'] } });
    expect(JSON.stringify(c[2])).toContain('prepayRequired');
    expect(c).toHaveLength(3);
  });

  it('applies status, range, search and payment filters', () => {
    const c = clauses(
      buildDriverTripReportWhere('drv1', {
        status: 'COMPLETED',
        payment: 'CASH',
        from: '2026-12-01',
        to: '2026-12-10',
        q: 'ds-1',
      })
    );
    expect(c).toHaveLength(7);
    expect(JSON.stringify(c)).toContain('TRIP_COMPLETED');
    expect(JSON.stringify(c)).toContain('"provider":"cash"');
    expect(JSON.stringify(c)).toContain('"ds-1"');
  });

  it('ONLINE means a non-cash payment, or an online preference when unpaid', () => {
    const c = clauses(buildDriverTripReportWhere('d', { status: 'ALL', payment: 'ONLINE' }));
    const json = JSON.stringify(c[3]);
    expect(json).toContain('"not":"cash"');
    expect(json).toContain('"preferredPaymentMethod":"ONLINE"');
  });

  it('rejects invalid ranges', () => {
    expect(() =>
      buildDriverTripReportWhere('d', {
        status: 'ALL',
        payment: 'ALL',
        from: '2026-12-10',
        to: '2026-12-01',
      })
    ).toThrow();
  });
});

describe('driver trip report: schemas', () => {
  it('defaults', () => {
    expect(driverTripReportQuerySchema.parse({})).toEqual({
      status: 'ALL',
      payment: 'ALL',
      page: 1,
      pageSize: 10,
    });
    expect(driverTripExportQuerySchema.parse({})).toEqual({ status: 'ALL', payment: 'ALL' });
  });

  it('rejects unknown keys, bad enums, bad pageSize and ranges', () => {
    expect(driverTripReportQuerySchema.safeParse({ foo: 1 }).success).toBe(false);
    expect(driverTripExportQuerySchema.safeParse({ page: 1 }).success).toBe(false);
    expect(driverTripReportQuerySchema.safeParse({ status: 'DONE' }).success).toBe(false);
    expect(driverTripReportQuerySchema.safeParse({ payment: 'UPI' }).success).toBe(false);
    expect(driverTripReportQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
    expect(
      driverTripExportQuerySchema.safeParse({ from: '2020-01-01', to: '2026-01-01' }).success
    ).toBe(false);
    expect(
      driverTripExportQuerySchema.safeParse({ from: '2026-12-02', to: '2026-12-01' }).success
    ).toBe(false);
  });

  it('pickDriverTripParams ignores unknown keys', () => {
    expect(
      pickDriverTripParams(new URLSearchParams('status=CASH&x=1&q='), ['status', 'q'])
    ).toEqual({
      status: 'CASH',
    });
  });
});
