import { describe, expect, it } from 'vitest';
import {
  maskAccountNumber,
  payoutAccountSchema,
} from '@/modules/payout-workflow/domain/payout-account';
import { bulkRunSchema } from '@/modules/payout-workflow/domain/bulk-run';

const valid = {
  accountHolderName: 'Ramesh Kumar',
  accountNumber: '123456789012',
  ifsc: 'HDFC0001234',
};

describe('payout account validation', () => {
  it('accepts a valid account and normalises IFSC case and empty UPI', () => {
    const r = payoutAccountSchema.parse({ ...valid, ifsc: ' hdfc0001234 ', upiId: '' });
    expect(r.ifsc).toBe('HDFC0001234');
    expect(r.upiId).toBeUndefined();
  });

  it('validates IFSC: 4 letters, a zero, 6 alphanumerics', () => {
    for (const ok of ['HDFC0001234', 'SBIN0ABC123', 'ICIC0000001'])
      expect(payoutAccountSchema.safeParse({ ...valid, ifsc: ok }).success).toBe(true);
    for (const bad of [
      'HDFC1001234',
      'HDF0001234',
      'HDFC000123',
      'HDFC00012345',
      '1234C0001234',
      '',
    ])
      expect(payoutAccountSchema.safeParse({ ...valid, ifsc: bad }).success, bad).toBe(false);
  });

  it('validates account number: 9 to 18 digits only', () => {
    for (const ok of ['123456789', '123456789012345678'])
      expect(payoutAccountSchema.safeParse({ ...valid, accountNumber: ok }).success).toBe(true);
    for (const bad of [
      '12345678',
      '1234567890123456789',
      '1234 5678 9012',
      '12345678a',
      '',
      '-123456789',
    ])
      expect(payoutAccountSchema.safeParse({ ...valid, accountNumber: bad }).success, bad).toBe(
        false
      );
  });

  it('validates holder name', () => {
    expect(
      payoutAccountSchema.safeParse({ ...valid, accountHolderName: "Anne-Marie O'Neil" }).success
    ).toBe(true);
    expect(payoutAccountSchema.safeParse({ ...valid, accountHolderName: 'रमेश कुमार' }).success).toBe(
      true
    );
    for (const bad of ['', 'A', '12345', '=cmd()', 'x'.repeat(81)])
      expect(payoutAccountSchema.safeParse({ ...valid, accountHolderName: bad }).success, bad).toBe(
        false
      );
  });

  it('validates the optional UPI VPA', () => {
    for (const ok of ['ramesh@okhdfcbank', 'r.k-1_2@ybl'])
      expect(payoutAccountSchema.safeParse({ ...valid, upiId: ok }).success).toBe(true);
    for (const bad of ['ramesh', '@ybl', 'ra mesh@ybl', 'a@b', 'ramesh@@ybl'])
      expect(payoutAccountSchema.safeParse({ ...valid, upiId: bad }).success, bad).toBe(false);
  });

  it('is strict: unknown keys are rejected', () => {
    expect(payoutAccountSchema.safeParse({ ...valid, accountLast4: '9012' }).success).toBe(false);
  });

  it('masks everything but the last 4 digits', () => {
    expect(maskAccountNumber('9012')).toBe('••••••9012');
  });
});

describe('bulk run schema', () => {
  it('requires explicit confirmation and a bounded driver list', () => {
    expect(bulkRunSchema.safeParse({ confirm: true, driverProfileIds: ['a'] }).success).toBe(true);
    expect(bulkRunSchema.safeParse({ confirm: false, driverProfileIds: ['a'] }).success).toBe(
      false
    );
    expect(bulkRunSchema.safeParse({ driverProfileIds: ['a'] }).success).toBe(false);
    expect(bulkRunSchema.safeParse({ confirm: true, driverProfileIds: [] }).success).toBe(false);
    expect(
      bulkRunSchema.safeParse({ confirm: true, driverProfileIds: Array(201).fill('a') }).success
    ).toBe(false);
    expect(bulkRunSchema.safeParse({ confirm: true, driverProfileIds: ['a'], x: 1 }).success).toBe(
      false
    );
  });
});
