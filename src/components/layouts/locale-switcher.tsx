'use client';

import { Globe } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter } from '@/i18n/navigation';
import { LOCALE_METADATA, SUPPORTED_LOCALES, type AppLocale } from '@/config/locales';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function LocaleSwitcher() {
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations('nav');

  function handleLocaleChange(nextLocale: string) {
    router.replace(pathname, { locale: nextLocale as AppLocale });
  }

  return (
    <Select value={locale} onValueChange={handleLocaleChange}>
      <SelectTrigger
        aria-label={t('selectLanguage')}
        className="w-auto min-w-[9.5rem] border-border bg-surface-white text-foreground"
        data-testid="locale-switcher"
      >
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          <SelectValue />
        </div>
      </SelectTrigger>
      <SelectContent>
        {SUPPORTED_LOCALES.map((code) => {
          const meta = LOCALE_METADATA[code];
          return (
            <SelectItem key={code} value={code} data-testid={`locale-option-${code}`}>
              <span>{meta.nativeName}</span>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
