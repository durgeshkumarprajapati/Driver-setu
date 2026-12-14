import { describe, expect, it } from 'vitest';
import { formatInrFromPaise, rupeesToPaise } from '@/shared/utils/format';
import { indianPhoneSchema, moneyPaiseSchema, validateInput } from '@/shared/validation';
import { ValidationError } from '@/shared/errors';

describe('money & input validation', () => {
  it('formats integer paise as INR currency', () => {
    expect(formatInrFromPaise(29900)).toBe('₹299');
    expect(formatInrFromPaise(125050)).toBe('₹1,250.50');
    expect(rupeesToPaise(299)).toBe(29900);
  });

  it('rejects non-integer paise', () => {
    expect(() => formatInrFromPaise(299.5)).toThrow(RangeError);
    expect(() => validateInput(moneyPaiseSchema, 10.5)).toThrow(ValidationError);
    expect(() => validateInput(moneyPaiseSchema, -100)).toThrow(ValidationError);
    expect(validateInput(moneyPaiseSchema, 29900)).toBe(29900);
  });

  it('validates Indian +91 phone numbers', () => {
    expect(validateInput(indianPhoneSchema, '+919876543210')).toBe('+919876543210');
    expect(() => validateInput(indianPhoneSchema, '9876543210')).toThrow(ValidationError);
  });
});
