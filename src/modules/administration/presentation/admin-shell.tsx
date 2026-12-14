import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/layouts/site-footer';
import {
  BarChart3,
  Gavel,
  Headset,
  Landmark,
  ScrollText,
  History,
  KeyRound,
  LayoutDashboard,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  type LucideIcon,
} from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { prisma } from '@/shared/database/prisma';
import { PortalLogoutButtons } from '@/modules/identity/presentation/portal-logout-buttons';
import { LocaleSwitcher } from '@/components/layouts/locale-switcher';
import { cn } from '@/shared/utils/cn';

export type AdminNavKey =
  | 'dashboard'
  | 'kyc'
  | 'disputes'
  | 'offers'
  | 'pricing'
  | 'audit'
  | 'roles'
  | 'support'
  | 'analytics'
  | 'settlements'
  | 'policies';

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'AD'
  );
}

/**
 * Shared Admin Console shell (Stitch admin_portal_* screens): dark Midnight Navy sidebar,
 * sticky top bar, and a scrollable nav strip below `lg`. Only routes that exist are linked.
 */
export async function AdminShell({
  active,
  title,
  titleAsHeading = false,
  fullName,
  userId,
  children,
}: {
  active: AdminNavKey;
  title?: string;
  /** Render the top-bar title as the page <h1> (dashboard). Other pages keep their own <h1>. */
  titleAsHeading?: boolean;
  fullName: string;
  userId: string;
  children: ReactNode;
}) {
  const [
    tNav,
    tBrand,
    tAdmin,
    tDash,
    tDisputes,
    tOffers,
    tAudit,
    tRoles,
    tFeat,
    pendingKyc,
    adminProfile,
  ] = await Promise.all([
    getTranslations('nav'),
    getTranslations('brand'),
    getTranslations('admin'),
    getTranslations('adminDashboard'),
    getTranslations('disputes'),
    getTranslations('offers'),
    getTranslations('audit'),
    getTranslations('roles'),
    getTranslations('featureNav'),
    prisma.driverKycDocument.count({ where: { status: 'PENDING' } }),
    prisma.adminProfile.findUnique({ where: { userId }, select: { isSuperAdmin: true } }),
  ]);

  const items: Array<{
    key: AdminNavKey;
    href: string;
    label: string;
    icon: LucideIcon;
    badge?: number;
  }> = [
    { key: 'dashboard', href: '/admin', label: tDash('navDashboard'), icon: LayoutDashboard },
    {
      key: 'kyc',
      href: '/admin/kyc',
      label: tAdmin('navKycWorkspace'),
      icon: ShieldCheck,
      badge: pendingKyc > 0 ? pendingKyc : undefined,
    },
    { key: 'disputes', href: '/admin/disputes', label: tDisputes('navAdminDisputes'), icon: Gavel },
    { key: 'offers', href: '/admin/offers', label: tOffers('navAdminOffers'), icon: Tag },
    {
      key: 'pricing',
      href: '/admin/pricing',
      label: tAdmin('navPricingConfig'),
      icon: SlidersHorizontal,
    },
    { key: 'support', href: '/admin/support', label: tFeat('navSupportTickets'), icon: Headset },
    { key: 'analytics', href: '/admin/analytics', label: tFeat('navAnalytics'), icon: BarChart3 },
    {
      key: 'settlements',
      href: '/admin/settlements',
      label: tFeat('navSettlements'),
      icon: Landmark,
    },
    { key: 'policies', href: '/admin/policies', label: tFeat('navPolicies'), icon: ScrollText },
    { key: 'audit', href: '/admin/audit', label: tAudit('navAdminAudit'), icon: History },
    { key: 'roles', href: '/admin/roles', label: tRoles('navAdminRoles'), icon: KeyRound },
  ];

  const TitleTag = titleAsHeading ? 'h1' : 'p';

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      <aside className="hidden lg:flex lg:flex-col lg:w-64 shrink-0 bg-primary text-primary-foreground min-h-screen border-e border-primary-foreground/15">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-primary-foreground/15">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icons/driversetu_pwa_icon_svg.svg"
            alt=""
            width={32}
            height={32}
            className="h-8 w-8 rounded-lg shrink-0"
          />
          <div className="min-w-0">
            <span className="font-heading text-base font-bold leading-tight block">
              {tBrand('name')}
            </span>
            <span className="text-xs text-accent block truncate">{tNav('adminConsole')}</span>
          </div>
        </div>

        <nav aria-label={tDash('navAria')} className="flex-1 px-2.5 py-4 flex flex-col gap-1">
          {items.map(({ key, href, label, icon: Icon, badge }) => (
            <Link
              key={key}
              href={href}
              aria-current={active === key ? 'page' : undefined}
              className={cn(
                'flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors',
                active === key
                  ? 'bg-primary-foreground/15 text-accent'
                  : 'text-primary-foreground/85 hover:bg-primary-foreground/10 hover:text-primary-foreground'
              )}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </span>
              {badge ? (
                <span className="px-2 py-0.5 rounded-full bg-accent text-primary text-xs font-bold tabular-nums">
                  {badge}
                </span>
              ) : null}
            </Link>
          ))}
        </nav>

        <div className="p-4 border-t border-primary-foreground/15 flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-accent text-primary font-heading font-bold flex items-center justify-center shrink-0">
            {initials(fullName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate">{fullName}</p>
            <p className="text-xs text-primary-foreground/70 truncate">
              {adminProfile?.isSuperAdmin ? tDash('roleSuperAdmin') : tDash('roleAdmin')}
            </p>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 min-h-16 py-2 lg:py-0 bg-surface-white border-b border-border px-4 lg:px-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <TitleTag className="font-heading text-lg font-bold text-primary min-w-0">
            {title ?? tNav('adminConsole')}
          </TitleTag>
          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 min-w-0 max-w-full">
            <LocaleSwitcher />
            {pendingKyc > 0 ? (
              <Link
                href="/admin/kyc"
                className="inline-flex items-center rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                {tDash('reviewKyc', { count: pendingKyc })}
              </Link>
            ) : null}
            <PortalLogoutButtons loginPath="/admin/login" />
          </div>
        </header>

        <nav
          aria-label={tDash('navAria')}
          className="lg:hidden bg-surface-white border-b border-border px-4 py-2 flex gap-2 overflow-x-auto"
        >
          {items.map(({ key, href, label, icon: Icon }) => (
            <Link
              key={key}
              href={href}
              aria-current={active === key ? 'page' : undefined}
              className={cn(
                'shrink-0 inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold',
                active === key
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-surface-white text-foreground border-border'
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>

        <div className="flex-1 min-w-0">{children}</div>
        <SiteFooter audience="admin" className="pb-8" />
      </div>
    </div>
  );
}
