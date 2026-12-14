'use client';

import { useState } from 'react';
import { Car, CheckCircle2, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { CustomerVehicleDto } from '@/modules/vehicle/domain/vehicle-rules';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface CustomerVehiclesPanelProps {
  initialVehicles: CustomerVehicleDto[];
}

type Transmission = 'MANUAL' | 'AUTOMATIC';
type Category = 'HATCHBACK' | 'SEDAN' | 'SUV' | 'LUXURY';
type FuelType = 'PETROL' | 'DIESEL' | 'CNG' | 'ELECTRIC' | 'HYBRID';

const SELECT_CLASS =
  'flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function CustomerVehiclesPanel({ initialVehicles }: CustomerVehiclesPanelProps) {
  const t = useTranslations('vehicle');
  const tCommon = useTranslations('common');

  const [vehicles, setVehicles] = useState<CustomerVehicleDto[]>(initialVehicles);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nickname, setNickname] = useState('');
  const [makeModel, setMakeModel] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [transmission, setTransmission] = useState<Transmission>('MANUAL');
  const [category, setCategory] = useState<Category>('SEDAN');
  const [fuelType, setFuelType] = useState<FuelType>('PETROL');
  const [isDefault, setIsDefault] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CustomerVehicleDto | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  function resetForm() {
    setEditingId(null);
    setNickname('');
    setMakeModel('');
    setRegistrationNumber('');
    setTransmission('MANUAL');
    setCategory('SEDAN');
    setFuelType('PETROL');
    setIsDefault(false);
  }

  function startEdit(v: CustomerVehicleDto) {
    setEditingId(v.id);
    setNickname(v.nickname);
    setMakeModel(v.makeModel);
    setRegistrationNumber(v.registrationNumber);
    setTransmission(v.transmission);
    setCategory(v.category);
    setFuelType(v.fuelType);
    setIsDefault(v.isDefault);
    setErrorMsg(null);
    setSuccessMsg(null);
  }

  async function refreshList() {
    const res = await fetch('/api/customer/vehicles', { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { vehicles?: CustomerVehicleDto[] };
      if (json.vehicles) setVehicles(json.vehicles);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const payload = {
        nickname,
        makeModel,
        registrationNumber,
        transmission,
        category,
        fuelType,
        isDefault,
      };
      const url = editingId ? `/api/customer/vehicles/${editingId}` : '/api/customer/vehicles';
      const method = editingId ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) {
        setErrorMsg(json?.error?.message ?? t('saveError'));
        return;
      }

      await refreshList();
      resetForm();
      setSuccessMsg(t('savedSuccess'));
    } catch {
      setErrorMsg(t('saveError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSetDefault(vehicleId: string) {
    setBusyId(vehicleId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/customer/vehicles/${vehicleId}/default`, { method: 'POST' });
      if (!res.ok) {
        setErrorMsg(t('saveError'));
        return;
      }
      await refreshList();
      setSuccessMsg(t('defaultUpdated'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(vehicleId: string) {
    setPendingDelete(null);
    setBusyId(vehicleId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/customer/vehicles/${vehicleId}`, { method: 'DELETE' });
      if (!res.ok) {
        setErrorMsg(t('saveError'));
        return;
      }
      if (editingId === vehicleId) resetForm();
      await refreshList();
      setSuccessMsg(t('deletedSuccess'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {editingId ? (
              <Pencil className="h-4 w-4 text-primary" />
            ) : (
              <Plus className="h-4 w-4 text-primary" />
            )}
            <span>{editingId ? t('editVehicle') : t('addVehicle')}</span>
          </CardTitle>
          <CardDescription>{t('pageSubtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="veh-nickname" className="text-sm font-medium text-foreground">
                {t('nickname')}
              </label>
              <Input
                id="veh-nickname"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder={t('nicknamePlaceholder')}
                required
                minLength={2}
                maxLength={50}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="veh-makemodel" className="text-sm font-medium text-foreground">
                {t('makeModel')}
              </label>
              <Input
                id="veh-makemodel"
                value={makeModel}
                onChange={(e) => setMakeModel(e.target.value)}
                placeholder={t('makeModelPlaceholder')}
                required
                minLength={2}
                maxLength={80}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="veh-reg" className="text-sm font-medium text-foreground">
                {t('registrationNumber')}
              </label>
              <Input
                id="veh-reg"
                value={registrationNumber}
                onChange={(e) => setRegistrationNumber(e.target.value.toUpperCase())}
                placeholder={t('registrationPlaceholder')}
                className="font-mono uppercase"
                required
                minLength={4}
                maxLength={20}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="veh-trans" className="text-sm font-medium text-foreground">
                  {t('transmission')}
                </label>
                <select
                  id="veh-trans"
                  value={transmission}
                  onChange={(e) => setTransmission(e.target.value as Transmission)}
                  className={SELECT_CLASS}
                >
                  <option value="MANUAL">{t('transmissionMANUAL')}</option>
                  <option value="AUTOMATIC">{t('transmissionAUTOMATIC')}</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="veh-cat" className="text-sm font-medium text-foreground">
                  {t('category')}
                </label>
                <select
                  id="veh-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as Category)}
                  className={SELECT_CLASS}
                >
                  <option value="HATCHBACK">{t('categoryHATCHBACK')}</option>
                  <option value="SEDAN">{t('categorySEDAN')}</option>
                  <option value="SUV">{t('categorySUV')}</option>
                  <option value="LUXURY">{t('categoryLUXURY')}</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="veh-fuel" className="text-sm font-medium text-foreground">
                  {t('fuelType')}
                </label>
                <select
                  id="veh-fuel"
                  value={fuelType}
                  onChange={(e) => setFuelType(e.target.value as FuelType)}
                  className={SELECT_CLASS}
                >
                  <option value="PETROL">{t('fuelPETROL')}</option>
                  <option value="DIESEL">{t('fuelDIESEL')}</option>
                  <option value="CNG">{t('fuelCNG')}</option>
                  <option value="ELECTRIC">{t('fuelELECTRIC')}</option>
                  <option value="HYBRID">{t('fuelHYBRID')}</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 rounded border-border accent-primary"
              />
              <span>{t('isDefaultLabel')}</span>
            </label>

            {errorMsg ? (
              <p
                role="alert"
                className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {errorMsg}
              </p>
            ) : null}
            {successMsg ? (
              <p
                role="status"
                className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700"
              >
                {successMsg}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={submitting} className="flex-1">
                {t('saveVehicle')}
              </Button>
              {editingId ? (
                <Button type="button" variant="outline" onClick={resetForm}>
                  {t('cancelEdit')}
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="lg:col-span-7 space-y-4">
        {vehicles.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center space-y-2">
              <Car className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
              <p className="font-semibold text-foreground">{t('emptyTitle')}</p>
              <p className="text-sm text-muted-foreground">{t('emptyDesc')}</p>
            </CardContent>
          </Card>
        ) : (
          vehicles.map((v) => (
            <Card key={v.id} className={v.isDefault ? 'border-primary/50' : undefined}>
              <CardContent className="pt-6 flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-heading text-lg font-bold text-primary">{v.nickname}</h3>
                    {v.isDefault ? (
                      <Badge variant="gold" className="gap-1">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>{t('defaultBadge')}</span>
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-sm font-medium text-foreground">{v.makeModel}</p>
                  <p className="font-mono text-xs tracking-wider text-muted-foreground">
                    {v.registrationNumber}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <Badge variant="outline">{t(`transmission${v.transmission}`)}</Badge>
                    <Badge variant="outline">{t(`category${v.category}`)}</Badge>
                    <Badge variant="outline">{t(`fuel${v.fuelType}`)}</Badge>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!v.isDefault ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyId === v.id}
                      onClick={() => handleSetDefault(v.id)}
                    >
                      <Star className="h-3.5 w-3.5 me-1.5" />
                      <span>{t('setDefault')}</span>
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === v.id}
                    onClick={() => startEdit(v)}
                  >
                    <Pencil className="h-3.5 w-3.5 me-1.5" />
                    <span>{t('editVehicle')}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={busyId === v.id}
                    onClick={() => setPendingDelete(v)}
                  >
                    <Trash2 className="h-3.5 w-3.5 me-1.5" />
                    <span>{t('deleteVehicle')}</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <Dialog open={pendingDelete !== null} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('deleteConfirmTitle')}</DialogTitle>
            <DialogDescription>
              {pendingDelete
                ? `${pendingDelete.makeModel} · ${pendingDelete.registrationNumber}`
                : ''}
              {' — '}
              {t('deleteConfirmDesc')}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPendingDelete(null)}>
              {tCommon('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="confirm-delete-vehicle-btn"
              onClick={() => pendingDelete && handleDelete(pendingDelete.id)}
            >
              {t('deleteVehicle')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
