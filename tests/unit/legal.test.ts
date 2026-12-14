import { describe, expect, it } from 'vitest';
import { LEGAL_DOCS } from '@/config/legal';
import { getLegalSections } from '@/modules/legal/domain/legal-content';
import {
  customerRegisterSchema,
  driverRegisterSchema,
} from '@/modules/identity/validation/schemas';

const base = {
  fullName: 'Test User',
  mobileNumber: '9876543210',
  password: 'Password123',
  preferredLocale: 'en' as const,
};

describe('legal pages content', () => {
  const KNOWN = [
    'business',
    'address',
    'grievanceName',
    'grievanceEmail',
    'supportEmail',
    'supportPhone',
  ];

  it.each(LEGAL_DOCS)('%s exists in English and Hindi with the same structure', (kind) => {
    const en = getLegalSections(kind, 'en');
    const hi = getLegalSections(kind, 'hi');
    expect(en.lang).toBe('en');
    expect(hi.lang).toBe('hi');
    expect(en.sections.length).toBeGreaterThan(3);
    expect(hi.sections.length).toBe(en.sections.length);
    for (let i = 0; i < en.sections.length; i += 1) {
      expect(hi.sections[i]!.bullets?.length ?? 0).toBe(en.sections[i]!.bullets?.length ?? 0);
      expect(hi.sections[i]!.paragraphs?.length ?? 0).toBe(en.sections[i]!.paragraphs?.length ?? 0);
    }
  });

  it('only uses known {tokens} and falls back to English for other languages', () => {
    for (const kind of LEGAL_DOCS) {
      for (const locale of ['en', 'hi']) {
        const text = JSON.stringify(getLegalSections(kind, locale).sections);
        for (const m of text.matchAll(/\{(\w+)\}/g)) expect(KNOWN).toContain(m[1]);
      }
      expect(getLegalSections(kind, 'ta').lang).toBe('en');
    }
  });

  it('keeps undecided items visible as placeholders and states the Jabalpur-only scope', () => {
    const terms = JSON.stringify(getLegalSections('terms', 'en').sections);
    expect(terms).toMatch(/to be confirmed/);
    expect(terms).toMatch(/Jabalpur/);
    expect(JSON.stringify(getLegalSections('cancellation', 'en').sections)).toMatch(
      /full refund|refunded in full/i
    );
  });
});

describe('registration requires accepting the terms', () => {
  it.each([
    ['customer', customerRegisterSchema],
    ['driver', driverRegisterSchema],
  ] as const)('%s sign-up is rejected without acceptance', (_name, schema) => {
    expect(schema.safeParse(base).success).toBe(false);
    expect(schema.safeParse({ ...base, acceptedTerms: false }).success).toBe(false);
    expect(schema.safeParse({ ...base, acceptedTerms: 'true' }).success).toBe(false);
    expect(schema.safeParse({ ...base, acceptedTerms: true }).success).toBe(true);
  });
});
