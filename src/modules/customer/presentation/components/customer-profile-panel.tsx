'use client';

import { SERVICE_AREA } from '@/config/service-area';
import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { CustomerProfileDto } from '@/modules/customer/domain/customer-profile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export function CustomerProfilePanel({ initialProfile }: { initialProfile: CustomerProfileDto }) {
  const t = useTranslations('customer');
  const [profile, setProfile] = useState<CustomerProfileDto>(initialProfile);

  const [fullName, setFullName] = useState(initialProfile.fullName);
  const [email, setEmail] = useState(initialProfile.email ?? '');
  const [mobileNumber, setMobileNumber] = useState(initialProfile.mobileNumber ?? '');
  const defaultCity = SERVICE_AREA.city;
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch('/api/customer/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email: email.trim() === '' ? null : email.trim(),
          mobileNumber,
          defaultCity: defaultCity.trim() === '' ? null : defaultCity.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        profile?: CustomerProfileDto;
        error?: { message?: string };
      } | null;

      if (!res.ok || !data?.profile) {
        setErrorMsg(data?.error?.message ?? t('errorGeneric'));
        return;
      }

      setProfile(data.profile);
      setSuccessMsg(t('profileSaved'));
    } catch {
      setErrorMsg(t('errorGeneric'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      {/* Overview Card */}
      <Card>
        <CardHeader>
          <CardTitle>{t('profileOverviewTitle')}</CardTitle>
          <CardDescription>{t('profileOverviewDesc')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <p className="text-base font-semibold text-primary">{profile.fullName}</p>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {profile.mobileNumber}
            </p>
            {profile.email ? (
              <p className="text-sm text-muted-foreground">{profile.email}</p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <Badge variant={profile.mobileVerified ? 'success' : 'outline'}>
              {t('mobileLabel')}:{' '}
              {profile.mobileVerified ? t('verifiedBadge') : t('unverifiedBadge')}
            </Badge>
            <Badge variant={profile.emailVerified ? 'success' : 'outline'}>
              {t('emailLabel')}: {profile.emailVerified ? t('verifiedBadge') : t('unverifiedBadge')}
            </Badge>
          </div>

          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span>{t('profileCompletionLabel')}</span>
              <span className="font-mono tabular-nums">{profile.completion.percentage}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-accent transition-all"
                style={{ width: `${profile.completion.percentage}%` }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Edit Profile Form */}
      <Card>
        <CardHeader>
          <CardTitle>{t('editProfileTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg ? (
              <div
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive-container px-3 py-2 text-sm text-[#68000b]"
              >
                {errorMsg}
              </div>
            ) : null}
            {successMsg ? (
              <div
                role="status"
                className="rounded-lg border border-success/30 bg-success-container px-3 py-2 text-sm text-[#003822]"
              >
                {successMsg}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="profile-fullname" className="text-sm font-medium text-foreground">
                  {t('fullNameLabel')}
                </label>
                <Input
                  id="profile-fullname"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-city" className="text-sm font-medium text-foreground">
                  {t('defaultCityLabel')}
                </label>
                <Input id="profile-city" value={defaultCity} readOnly />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-mobile" className="text-sm font-medium text-foreground">
                  {t('mobileLabel')}
                </label>
                <Input
                  id="profile-mobile"
                  type="tel"
                  dir="ltr"
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-email" className="text-sm font-medium text-foreground">
                  {t('emailLabel')}
                </label>
                <Input
                  id="profile-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="pt-2">
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>{saving ? t('saving') : t('saveProfile')}</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
