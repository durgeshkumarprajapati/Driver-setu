export const SUPPORTED_LOCALES = [
  'en',
  'hi',
  'bn',
  'mr',
  'te',
  'ta',
  'gu',
  'ur',
  'kn',
  'or',
  'ml',
] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = 'en';

export interface LocaleMetadata {
  code: AppLocale;
  englishName: string;
  nativeName: string;
  direction: 'ltr' | 'rtl';
}

export const LOCALE_METADATA: Record<AppLocale, LocaleMetadata> = {
  en: { code: 'en', englishName: 'English', nativeName: 'English', direction: 'ltr' },
  hi: { code: 'hi', englishName: 'Hindi', nativeName: 'हिन्दी', direction: 'ltr' },
  bn: { code: 'bn', englishName: 'Bengali', nativeName: 'বাংলা', direction: 'ltr' },
  mr: { code: 'mr', englishName: 'Marathi', nativeName: 'मराठी', direction: 'ltr' },
  te: { code: 'te', englishName: 'Telugu', nativeName: 'తెలుగు', direction: 'ltr' },
  ta: { code: 'ta', englishName: 'Tamil', nativeName: 'தமிழ்', direction: 'ltr' },
  gu: { code: 'gu', englishName: 'Gujarati', nativeName: 'ગુજરાતી', direction: 'ltr' },
  ur: { code: 'ur', englishName: 'Urdu', nativeName: 'اردو', direction: 'rtl' },
  kn: { code: 'kn', englishName: 'Kannada', nativeName: 'ಕನ್ನಡ', direction: 'ltr' },
  or: { code: 'or', englishName: 'Odia', nativeName: 'ଓଡ଼ିଆ', direction: 'ltr' },
  ml: { code: 'ml', englishName: 'Malayalam', nativeName: 'മലയാളം', direction: 'ltr' },
};

export function isSupportedLocale(value: string): value is AppLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function getLocaleDirection(locale: AppLocale): 'ltr' | 'rtl' {
  return LOCALE_METADATA[locale].direction;
}
