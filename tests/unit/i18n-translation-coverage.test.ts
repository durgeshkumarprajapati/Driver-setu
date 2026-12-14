import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';
import ur from '../../messages/ur.json';
import bn from '../../messages/bn.json';
import mr from '../../messages/mr.json';
import te from '../../messages/te.json';
import ta from '../../messages/ta.json';
import gu from '../../messages/gu.json';
import kn from '../../messages/kn.json';
import or from '../../messages/or.json';
import ml from '../../messages/ml.json';

function flatten(
  node: unknown,
  prefix = '',
  out: Record<string, string> = {}
): Record<string, string> {
  if (typeof node === 'string') out[prefix] = node;
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  }
  return out;
}

/** Values that are legitimately identical to English: brand name, example placeholders, technical terms. */
const INTENTIONALLY_UNCHANGED = new Set([
  'brand.name',
  'vehicle.makePlaceholder',
  'vehicle.modelPlaceholder',
  'vehicle.makeModelPlaceholder',
  'vehicle.transmissionAMT',
  'vehicle.transmissionCVT',
  'vehicle.transmissionDCT',
  'kyc.fileNamePlaceholder',
  'offers.codePlaceholder',
  // acronyms, numbers and example values that read the same in every language
  'vehicle.registrationPlaceholder',
  'vehicle.categorySUV',
  'vehicle.categoryMUV',
  'vehicle.fuelCNG',
  'customer.channelSms',
  'driverDash.tabKyc',
  'landing.statDriversValue',
  'landing.statRatingValue',
  'driverReg.localitiesPlaceholder',
  'payoutWorkflow.upiLabel',
  'systemStatus.provider_sms',
]);

/** Variable names used by a message, in simple ({name}) or ICU ({name, plural, ...}) form. */
const placeholders = (s: string) =>
  [...new Set([...s.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]))].sort().join(',');

describe.each([
  ['hi', hi],
  ['ur', ur],
  ['bn', bn],
  ['mr', mr],
  ['te', te],
  ['ta', ta],
  ['gu', gu],
  ['kn', kn],
  ['or', or],
  ['ml', ml],
] as const)('%s is genuinely translated', (locale, messages) => {
  const base = flatten(en);
  const loc = flatten(messages);

  it('has no untranslated English strings (identical to en.json) beyond the intentional ones', () => {
    const untranslated = Object.entries(loc)
      .filter(([k, v]) => v === base[k] && /[A-Za-z]{3}/.test(v) && !INTENTIONALLY_UNCHANGED.has(k))
      .map(([k]) => k);
    expect(untranslated).toEqual([]);
  });

  it('has exactly the same keys as en.json', () => {
    expect(Object.keys(loc).sort()).toEqual(Object.keys(base).sort());
  });

  it('keeps every {placeholder} that the English text has (no broken interpolation)', () => {
    const broken = Object.entries(base)
      .filter(([k, v]) => placeholders(v) !== placeholders(loc[k] ?? ''))
      .map(([k]) => k);
    expect(broken).toEqual([]);
  });
});
