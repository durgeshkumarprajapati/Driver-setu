'use client';

import { useState, type FormEvent } from 'react';
import { Calendar, Loader2, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { DriverAvailabilityDto } from '@/modules/driver/domain/availability';
import { EmptyState } from '@/components/common/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function DriverAvailabilityPanel({
  initialSlots,
}: {
  initialSlots: DriverAvailabilityDto[];
}) {
  const t = useTranslations('booking');

  const [slots, setSlots] = useState<DriverAvailabilityDto[]>(initialSlots);
  const [startLocal, setStartLocal] = useState(() =>
    new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 16)
  );
  const [endLocal, setEndLocal] = useState(() =>
    new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString().slice(0, 16)
  );
  const [status, setStatus] = useState<'AVAILABLE' | 'UNAVAILABLE'>('AVAILABLE');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch('/api/driver/availability', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { availability: DriverAvailabilityDto[] };
      setSlots(data.availability);
    }
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/driver/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startAt: new Date(startLocal).toISOString(),
          endAt: new Date(endLocal).toISOString(),
          status,
          note: note.trim() || null,
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? t('errorGeneric'));
        return;
      }
      setNote('');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/driver/availability/${id}`, { method: 'DELETE' });
      if (res.ok) await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('availabilityTitle')}</CardTitle>
        <CardDescription>{t('availabilityDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <form onSubmit={handleAdd} className="grid grid-cols-1 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="avail-start" className="text-xs font-medium text-foreground">
              {t('startAtLabel')}
            </label>
            <Input
              id="avail-start"
              type="datetime-local"
              value={startLocal}
              onChange={(e) => setStartLocal(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="avail-end" className="text-xs font-medium text-foreground">
              {t('endAtLabel')}
            </label>
            <Input
              id="avail-end"
              type="datetime-local"
              value={endLocal}
              onChange={(e) => setEndLocal(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-foreground">
              {t('availabilityStatusLabel')}
            </label>
            <Select
              value={status}
              onValueChange={(v) => setStatus(v as 'AVAILABLE' | 'UNAVAILABLE')}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="AVAILABLE">{t('statusAvailable')}</SelectItem>
                <SelectItem value="UNAVAILABLE">{t('statusUnavailable')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="avail-note" className="text-xs font-medium text-foreground">
              {t('noteLabel')}
            </label>
            <Input id="avail-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>

          <Button type="submit" disabled={busy} data-testid="save-availability-btn">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span>{t('saveAvailability')}</span>
          </Button>
        </form>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive-container px-3 py-2 text-sm text-[#68000b]"
          >
            {errorMsg}
          </div>
        ) : null}

        {slots.length === 0 ? (
          <EmptyState
            title={t('noAvailabilityTitle')}
            description={t('noAvailabilityDesc')}
            icon={<Calendar className="h-6 w-6" aria-hidden="true" />}
          />
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {slots.map((slot) => (
              <li
                key={slot.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Badge variant={slot.status === 'AVAILABLE' ? 'success' : 'outline'}>
                      {slot.status === 'AVAILABLE' ? t('statusAvailable') : t('statusUnavailable')}
                    </Badge>
                    <span className="font-mono text-xs tabular-nums">
                      {new Date(slot.startAt).toLocaleString()} →{' '}
                      {new Date(slot.endAt).toLocaleString()}
                    </span>
                  </div>
                  {slot.note ? <p className="text-xs text-muted-foreground">{slot.note}</p> : null}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => handleDelete(slot.id)}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>{t('deleteWindow')}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
