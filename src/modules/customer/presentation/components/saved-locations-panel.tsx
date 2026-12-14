'use client';

import { SERVICE_AREA } from '@/config/service-area';
import { useState, type FormEvent } from 'react';
import { Loader2, MapPin, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { SavedLocationDto } from '@/modules/customer/domain/saved-location';
import { EmptyState } from '@/components/common/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface LocationFormState {
  label: 'HOME' | 'WORK' | 'OTHER';
  customLabel: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  area: string;
  city: string;
  state: string;
  pinCode: string;
  country: string;
  isDefault: boolean;
}

const EMPTY_FORM: LocationFormState = {
  label: 'HOME',
  customLabel: '',
  addressLine1: '',
  addressLine2: '',
  landmark: '',
  area: '',
  city: SERVICE_AREA.city,
  state: SERVICE_AREA.state,
  pinCode: '',
  country: 'IN',
  isDefault: false,
};

export function SavedLocationsPanel({
  initialLocations,
}: {
  initialLocations: SavedLocationDto[];
}) {
  const t = useTranslations('customer');
  const tCommon = useTranslations('common');

  const [locations, setLocations] = useState<SavedLocationDto[]>(initialLocations);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<LocationFormState>(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<SavedLocationDto | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function refreshLocations() {
    const res = await fetch('/api/customer/locations', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { locations: SavedLocationDto[] };
      setLocations(data.locations);
    }
  }

  function openCreateDialog() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setErrorMsg(null);
    setFormOpen(true);
  }

  function openEditDialog(loc: SavedLocationDto) {
    setEditingId(loc.id);
    setForm({
      label: loc.label,
      customLabel: loc.customLabel ?? '',
      addressLine1: loc.addressLine1,
      addressLine2: loc.addressLine2 ?? '',
      landmark: loc.landmark ?? '',
      area: loc.area ?? '',
      city: loc.city,
      state: loc.state,
      pinCode: loc.pinCode ?? '',
      country: loc.country,
      isDefault: loc.isDefault,
    });
    setErrorMsg(null);
    setFormOpen(true);
  }

  async function handleSaveLocation(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);

    const payload = {
      label: form.label,
      customLabel: form.customLabel.trim() || null,
      addressLine1: form.addressLine1.trim(),
      addressLine2: form.addressLine2.trim() || null,
      landmark: form.landmark.trim() || null,
      area: form.area.trim() || null,
      city: form.city.trim(),
      state: form.state.trim(),
      pinCode: form.pinCode.trim() || null,
      country: form.country.trim().toUpperCase() || 'IN',
      isDefault: form.isDefault,
    };

    try {
      const url = editingId ? `/api/customer/locations/${editingId}` : '/api/customer/locations';
      const method = editingId ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;

      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? t('errorGeneric'));
        return;
      }

      await refreshLocations();
      setFormOpen(false);
      setStatusMsg(t('locationSaved'));
    } catch {
      setErrorMsg(t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  async function handleSetDefault(locationId: string) {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/customer/locations/${locationId}/default`, {
        method: 'POST',
      });
      if (!res.ok) {
        setErrorMsg(t('errorGeneric'));
        return;
      }
      await refreshLocations();
      setStatusMsg(t('locationSaved'));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/customer/locations/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        setErrorMsg(t('errorGeneric'));
        return;
      }
      await refreshLocations();
      setDeleteTarget(null);
      setStatusMsg(t('locationDeleted'));
    } finally {
      setBusy(false);
    }
  }

  function renderLabelName(loc: SavedLocationDto) {
    const base =
      loc.label === 'HOME'
        ? t('labelHome')
        : loc.label === 'WORK'
          ? t('labelWork')
          : t('labelOther');
    return loc.customLabel ? `${base} — ${loc.customLabel}` : base;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-xl font-semibold text-primary">{t('locationsTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('locationsDesc')}</p>
        </div>
        <Button onClick={openCreateDialog} data-testid="add-location-btn">
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{t('addLocation')}</span>
        </Button>
      </div>

      {statusMsg ? (
        <div
          role="status"
          className="rounded-lg border border-success/30 bg-success-container px-3 py-2 text-sm text-[#003822]"
        >
          {statusMsg}
        </div>
      ) : null}

      {locations.length === 0 ? (
        <EmptyState
          title={t('noLocationsTitle')}
          description={t('noLocationsDesc')}
          icon={<MapPin className="h-6 w-6" aria-hidden="true" />}
          action={
            <Button onClick={openCreateDialog}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t('addLocation')}</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {locations.map((loc) => (
            <Card key={loc.id} data-testid={`location-card-${loc.id}`}>
              <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle className="text-base">{renderLabelName(loc)}</CardTitle>
                  <CardDescription className="mt-1">
                    {loc.addressLine1}
                    {loc.addressLine2 ? `, ${loc.addressLine2}` : ''}
                  </CardDescription>
                </div>
                {loc.isDefault ? <Badge variant="gold">{t('defaultBadge')}</Badge> : null}
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-muted-foreground">
                  {[loc.area, loc.city, loc.state, loc.pinCode ? `PIN ${loc.pinCode}` : null]
                    .filter(Boolean)
                    .join(' · ')}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  {!loc.isDefault ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => handleSetDefault(loc.id)}
                    >
                      <Star className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('setDefault')}</span>
                    </Button>
                  ) : null}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => openEditDialog(loc)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('edit')}</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => setDeleteTarget(loc)}
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('delete')}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Add / Edit Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? t('editLocation') : t('addLocation')}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveLocation} className="space-y-4">
            {errorMsg ? (
              <div
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive-container px-3 py-2 text-sm text-[#68000b]"
              >
                {errorMsg}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-foreground">{t('labelType')}</label>
                <Select
                  value={form.label}
                  onValueChange={(v) =>
                    setForm((prev) => ({ ...prev, label: v as 'HOME' | 'WORK' | 'OTHER' }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="HOME">{t('labelHome')}</SelectItem>
                    <SelectItem value="WORK">{t('labelWork')}</SelectItem>
                    <SelectItem value="OTHER">{t('labelOther')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="loc-custom-label" className="text-sm font-medium text-foreground">
                  {t('customLabel')}
                </label>
                <Input
                  id="loc-custom-label"
                  value={form.customLabel}
                  onChange={(e) => setForm((p) => ({ ...p, customLabel: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="loc-line1" className="text-sm font-medium text-foreground">
                {t('addressLine1')}
              </label>
              <Input
                id="loc-line1"
                value={form.addressLine1}
                onChange={(e) => setForm((p) => ({ ...p, addressLine1: e.target.value }))}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="loc-city" className="text-sm font-medium text-foreground">
                  {t('city')}
                </label>
                <Input id="loc-city" value={SERVICE_AREA.city} readOnly required />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="loc-state" className="text-sm font-medium text-foreground">
                  {t('state')}
                </label>
                <Input id="loc-state" value={SERVICE_AREA.state} readOnly required />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="loc-pin" className="text-sm font-medium text-foreground">
                  {t('pinCode')}
                </label>
                <Input
                  id="loc-pin"
                  value={form.pinCode}
                  onChange={(e) => setForm((p) => ({ ...p, pinCode: e.target.value }))}
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="loc-country" className="text-sm font-medium text-foreground">
                  {t('country')}
                </label>
                <Input
                  id="loc-country"
                  maxLength={2}
                  value={form.country}
                  onChange={(e) => setForm((p) => ({ ...p, country: e.target.value }))}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(e) => setForm((p) => ({ ...p, isDefault: e.target.checked }))}
                className="h-4 w-4 rounded border-input accent-primary"
              />
              <span>{t('makeDefault')}</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                {tCommon('cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>{busy ? t('saving') : t('saveLocation')}</span>
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('deleteLocationTitle')}</DialogTitle>
            <DialogDescription>{t('deleteLocationDesc')}</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              {tCommon('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={handleConfirmDelete}
            >
              {t('confirmDelete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
