import { Fragment, type ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getLegalDetails, LEGAL_LAST_UPDATED, type LegalDocKind } from '@/config/legal';
import { getLegalSections } from '@/modules/legal/domain/legal-content';

/** Fills {tokens} and highlights every "[… to be confirmed]" placeholder so none is missed. */
function renderText(text: string, details: Record<string, string>): ReactNode {
  const filled = text.replace(/\{(\w+)\}/g, (_, k: string) => details[k] ?? `{${k}}`);
  // Placeholders inside filled values look like "[Legal business name — to be confirmed]".
  const parts = filled.split(/(\[[^\]]+\])/g);
  return parts.map((part, i) =>
    /^\[[^\]]+\]$/.test(part) ? (
      <mark key={i} className="rounded bg-accent/30 px-1 text-foreground">
        {part}
      </mark>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}

export async function LegalDocument({ kind, locale }: { kind: LegalDocKind; locale: string }) {
  const t = await getTranslations('legal');
  const { sections, lang } = getLegalSections(kind, locale);
  const details = getLegalDetails() as unknown as Record<string, string>;
  const title = t(`${kind}Title` as 'termsTitle' | 'privacyTitle' | 'cancellationTitle');

  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-10" data-testid={`legal-${kind}`}>
      <h1 className="font-heading text-3xl font-bold text-primary">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('lastUpdated', { date: LEGAL_LAST_UPDATED })}
      </p>

      <div
        role="note"
        className="mt-4 rounded-lg border border-accent/50 bg-accent/10 px-4 py-3 text-sm text-foreground"
      >
        {t('draftNotice')}
      </div>
      {lang === 'en' && locale !== 'en' ? (
        <p className="mt-3 text-sm text-muted-foreground">{t('englishOnlyNotice')}</p>
      ) : null}

      <div className="mt-8 space-y-7">
        {sections.map((s) => (
          <section key={s.heading} className="space-y-2">
            <h2 className="font-heading text-lg font-bold text-primary">{s.heading}</h2>
            {s.paragraphs?.map((p) => (
              <p key={p} className="text-sm leading-7 text-foreground/90">
                {renderText(p, details)}
              </p>
            ))}
            {s.bullets ? (
              <ul className="list-disc space-y-1.5 ps-5 text-sm leading-7 text-foreground/90">
                {s.bullets.map((b) => (
                  <li key={b}>{renderText(b, details)}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </div>

      <p className="mt-10">
        <Link href="/" className="text-sm font-semibold text-primary underline">
          {t('backHome')}
        </Link>
      </p>
    </article>
  );
}
