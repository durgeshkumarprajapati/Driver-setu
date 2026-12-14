'use client';

import { useState } from 'react';
import { ShieldAlert, UserCheck, UserPlus, UserX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AdminManagedUserDto } from '@/modules/administration/infrastructure/admin-repository';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface AdminRolesPanelProps {
  initialUsers: AdminManagedUserDto[];
  currentAdminUserId: string;
}

export function AdminRolesPanel({ initialUsers, currentAdminUserId }: AdminRolesPanelProps) {
  const t = useTranslations('roles');
  const [users, setUsers] = useState<AdminManagedUserDto[]>(initialUsers);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('+91');
  const [password, setPassword] = useState('');
  const [department, setDepartment] = useState('Operations');

  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function refreshUsers() {
    const res = await fetch('/api/admin/users', { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { users?: AdminManagedUserDto[] };
      if (json.users) setUsers(json.users);
    }
  }

  async function handleProvision(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setErr(null);

    try {
      const res = await fetch('/api/admin/users/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email,
          mobileNumber,
          password,
          department,
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setErr(json?.error?.message ?? t('provisionError'));
        return;
      }

      setFullName('');
      setEmail('');
      setMobileNumber('+91');
      setPassword('');
      await refreshUsers();
      setMsg(t('provisionSuccess'));
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(userId: string, status: 'ACTIVE' | 'SUSPENDED') {
    setBusyId(userId);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch(`/api/admin/users/${userId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setErr(json?.error?.message ?? t('statusError'));
        return;
      }
      await refreshUsers();
      setMsg(t('statusUpdated'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-primary" />
            <span>{t('provisionTitle')}</span>
          </CardTitle>
          <CardDescription>{t('pageSubtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleProvision} className="space-y-3">
            <Input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t('fullName')}
              required
              minLength={2}
            />
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('email')}
              required
            />
            <Input
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value)}
              placeholder={t('mobile')}
              required
            />
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('password')}
              required
              minLength={8}
            />
            <Input
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder={t('department')}
            />
            {err ? (
              <p
                role="alert"
                className="flex items-center gap-1.5 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>{err}</span>
              </p>
            ) : null}
            {msg ? (
              <p
                role="status"
                className="rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700"
              >
                {msg}
              </p>
            ) : null}
            <Button type="submit" disabled={saving} className="w-full">
              {t('provisionButton')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle>{t('usersDirectoryTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {users.map((u) => (
            <div
              key={u.id}
              className="rounded-lg border border-border p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <p className="font-semibold text-primary">
                  {u.fullName}
                  {u.department ? ` · ${u.department}` : ''}
                </p>
                <p className="font-mono text-xs text-muted-foreground">
                  {u.email ?? u.mobileNumber ?? u.id}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {u.roles.map((r) => (
                    <Badge key={r} variant={r === 'ADMIN' ? 'gold' : 'outline'}>
                      {r}
                    </Badge>
                  ))}
                  <Badge variant={u.status === 'ACTIVE' ? 'success' : 'destructive'}>
                    {u.status}
                  </Badge>
                </div>
              </div>

              {u.id !== currentAdminUserId ? (
                <div className="flex flex-wrap gap-2">
                  {u.status === 'ACTIVE' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={busyId === u.id}
                      onClick={() => handleStatusChange(u.id, 'SUSPENDED')}
                    >
                      <UserX className="h-3.5 w-3.5 me-1.5" />
                      <span>{t('suspendButton')}</span>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyId === u.id}
                      onClick={() => handleStatusChange(u.id, 'ACTIVE')}
                    >
                      <UserCheck className="h-3.5 w-3.5 me-1.5" />
                      <span>{t('activateButton')}</span>
                    </Button>
                  )}
                </div>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
