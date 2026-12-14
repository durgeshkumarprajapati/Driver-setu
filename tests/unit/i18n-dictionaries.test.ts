import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  getLocaleDirection,
  LOCALE_METADATA,
  SUPPORTED_LOCALES,
} from '@/config/locales';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      keys.push(...collectKeys(value as Record<string, unknown>, fullKey));
    } else {
      keys.push(fullKey);
    }
  }
  return keys.sort();
}

describe('i18n locales and dictionaries', () => {
  it('supports English plus 10 Indian languages with Urdu RTL', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect(SUPPORTED_LOCALES).toHaveLength(11);
    expect(getLocaleDirection('ur')).toBe('rtl');

    for (const locale of SUPPORTED_LOCALES) {
      expect(LOCALE_METADATA[locale]).toBeDefined();
      if (locale !== 'ur') {
        expect(getLocaleDirection(locale)).toBe('ltr');
      }
    }
  });

  it('ensures every locale dictionary matches en.json keys with non-empty strings', () => {
    const messagesDir = path.resolve(process.cwd(), 'messages');
    const enRaw = fs.readFileSync(path.join(messagesDir, 'en.json'), 'utf-8');
    const enJson = JSON.parse(enRaw) as Record<string, unknown>;
    const enKeys = collectKeys(enJson);

    expect(enKeys.length).toBeGreaterThan(0);

    for (const locale of SUPPORTED_LOCALES) {
      const filePath = path.join(messagesDir, `${locale}.json`);
      expect(fs.existsSync(filePath)).toBe(true);
      const localeJson = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
      const localeKeys = collectKeys(localeJson);

      expect(localeKeys, `Key mismatch in messages/${locale}.json`).toEqual(enKeys);

      for (const key of localeKeys) {
        const value = key
          .split('.')
          .reduce<unknown>((acc, part) => (acc as Record<string, unknown>)[part], localeJson);
        expect(typeof value).toBe('string');
        expect((value as string).trim().length, `Empty value for ${locale}.${key}`).toBeGreaterThan(
          0
        );
      }
    }
  });
});
