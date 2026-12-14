import { getRequestConfig } from 'next-intl/server';
import { hasLocale } from 'next-intl';
import { routing } from './routing';
import { DEFAULT_LOCALE } from '@/config/locales';

function deepMergeFallback(
  fallback: Record<string, unknown>,
  target: Record<string, unknown>
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...fallback };
  for (const [key, value] of Object.entries(target)) {
    if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      typeof result[key] === 'object' &&
      result[key] !== null
    ) {
      result[key] = deepMergeFallback(
        result[key] as Record<string, unknown>,
        value as Record<string, unknown>
      );
    } else if (value !== undefined && value !== '') {
      result[key] = value;
    }
  }
  return result;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;

  const defaultMessages = (await import(`../../messages/${DEFAULT_LOCALE}.json`)).default as Record<
    string,
    unknown
  >;

  if (locale === DEFAULT_LOCALE) {
    return { locale, messages: defaultMessages };
  }

  const localeMessages = (await import(`../../messages/${locale}.json`)).default as Record<
    string,
    unknown
  >;

  return {
    locale,
    messages: deepMergeFallback(defaultMessages, localeMessages),
  };
});
