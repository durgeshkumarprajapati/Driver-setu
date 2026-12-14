'use client';

import { SERVICE_AREA } from '@/config/service-area';
import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import {
  PrepayNowButton,
  runPrepayCheckout,
  usePrepayMessages,
} from '@/modules/payment/presentation/booking-prepay';
import { estimateBookingFarePaise } from '@/modules/booking/domain/booking-fare';
import { formatInrFromPaise } from '@/shared/utils/format';
import type { CustomerVehicleDto } from '@/modules/vehicle/domain/vehicle-rules';
import type { SavedLocationDto } from '@/modules/customer/domain/saved-location';
import type { PublicDriverSummaryDto } from '@/modules/discovery/infrastructure/discovery-repository';
import { PickupPinPicker, type PickupPin } from '@/modules/tracking/presentation/pickup-pin-picker';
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

type Step = 'details' | 'review' | 'confirmed';
type BookingType = 'HOURLY' | 'HALF_DAY' | 'FULL_DAY' | 'OUTSTATION';

/** Packages with a fixed length; HOURLY and OUTSTATION let the customer choose the hours. */
const FIXED_HOURS: Partial<Record<BookingType, number>> = { HALF_DAY: 4, FULL_DAY: 8 };

export function CreateBookingForm({
  driver,
  savedLocations,
  hourlyBasePaise,
  isDemoPricing,
  vehicles,
  rating,
  onlinePrepay,
}: {
  driver: PublicDriverSummaryDto;
  savedLocations: SavedLocationDto[];
  /** Configured per-hour rate in integer paise (same source the payment step uses). */
  hourlyBasePaise: number;
  isDemoPricing: boolean;
  vehicles: CustomerVehicleDto[];
  /** Average over all published reviews (null when there are none) and the review count. */
  rating: { average: string | null; count: number };
  /** True when online payments are live: choosing Online then charges the full fare now. */
  onlinePrepay: boolean;
}) {
  const t = useTranslations('booking');
  const tDisc = useTranslations('discovery');
  const prepayMsgs = usePrepayMessages();
  const router = useRouter();

  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState<Step>('details');
  const [confirmedRef, setConfirmedRef] = useState<string | null>(null);
  const [confirmedId, setConfirmedId] = useState<string | null>(null);
  // Prepaid booking whose payment has not been completed yet (driver is not notified until it is)
  const [awaitingPayment, setAwaitingPayment] = useState(false);
  const [wasPrepaid, setWasPrepaid] = useState(false);
  const [bookingType, setBookingType] = useState<BookingType>('HOURLY');
  const [vehicleId, setVehicleId] = useState<string>(
    () => (vehicles.find((v) => v.isDefault) ?? vehicles[0])?.id ?? ''
  );
  const [paymentPref, setPaymentPref] = useState<'ONLINE' | 'CASH'>('ONLINE');
  const [pickupLocationId, setPickupLocationId] = useState<string>(
    savedLocations.find((l) => l.isDefault)?.id ?? 'MANUAL'
  );
  const [pickupAddressText, setPickupAddressText] = useState('');
  const pickupCity = SERVICE_AREA.city;
  const [destinationText, setDestinationText] = useState('');
  const [pickupPin, setPickupPin] = useState<PickupPin | null>(null);

  // Default to tomorrow 10:00 local time
  const [startLocal, setStartLocal] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    // datetime-local expects LOCAL time; toISOString() would be UTC and show the wrong hour
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [durationHours, setDurationHours] = useState(4);
  const [customerNotes, setCustomerNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const estimatedFarePaise = estimateBookingFarePaise(hourlyBasePaise, durationHours);

  const prepayApplies = onlinePrepay && paymentPref === 'ONLINE';
  const selectedVehicle = vehicles.find((v) => v.id === vehicleId) ?? null;
  const vehicleSummary = selectedVehicle
    ? `${selectedVehicle.makeModel} · ${selectedVehicle.registrationNumber}`
    : '';

  const pickupSummary =
    pickupLocationId === 'MANUAL'
      ? `${pickupAddressText}, ${pickupCity}`
      : (() => {
          const loc = savedLocations.find((l) => l.id === pickupLocationId);
          return loc ? `${loc.label} — ${loc.addressLine1}, ${loc.city}` : '';
        })();

  function goReview(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStep('review');
  }

  function changeBookingType(v: BookingType) {
    setBookingType(v);
    const fixed = FIXED_HOURS[v];
    if (fixed) setDurationHours(fixed);
  }

  async function handleSubmit() {
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const scheduledStartAt = new Date(startLocal).toISOString();
      const body = {
        driverProfileId: driver.driverProfileId,
        bookingType,
        ...(pickupLocationId !== 'MANUAL'
          ? { pickupLocationId }
          : { pickupAddressText, pickupCity }),
        ...(pickupPin ? { pickupLat: pickupPin.lat, pickupLng: pickupPin.lng } : {}),
        ...(destinationText.trim() ? { destinationText: destinationText.trim() } : {}),
        scheduledStartAt,
        durationHours: Number(durationHours),
        ...(customerNotes.trim() ? { customerNotes: customerNotes.trim() } : {}),
        ...(vehicleId ? { vehicleId } : {}),
        preferredPaymentMethod: paymentPref,
        idempotencyKey,
      };

      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = (await res.json().catch(() => null)) as {
        booking?: { id?: string; bookingRef?: string; prepay?: string };
        error?: { message?: string };
      } | null;
      if (!res.ok) {
        setErrorMsg(data?.error?.message ?? t('errorGeneric'));
        return;
      }

      setConfirmedRef(data?.booking?.bookingRef ?? null);
      setConfirmedId(data?.booking?.id ?? null);

      if (data?.booking?.prepay === 'AWAITING_PAYMENT' && data.booking.id) {
        setWasPrepaid(true);
        const paid = await runPrepayCheckout(data.booking.id, prepayMsgs);
        if (paid.status === 'paid') {
          setAwaitingPayment(false);
        } else {
          // Booking exists but is unpaid: the confirmation card offers "Pay now" until it expires
          setAwaitingPayment(true);
          if (paid.status === 'failed') setErrorMsg(paid.message);
        }
      }
      setStep('confirmed');
      router.refresh();
    } catch {
      setErrorMsg(t('errorGeneric'));
    } finally {
      setSubmitting(false);
    }
  }

  const steps: Array<{ key: Step; label: string }> = [
    { key: 'details', label: t('stepDetails') },
    { key: 'review', label: t('stepReview') },
    { key: 'confirmed', label: t('stepConfirmed') },
  ];
  const stepIndex = steps.findIndex((x) => x.key === step);
  const startDisplay = new Date(startLocal).toLocaleString();
  const typeLabel: Record<BookingType, string> = {
    HOURLY: t('typeHourly'),
    HALF_DAY: t('typeHalfDay'),
    FULL_DAY: t('typeFullDay'),
    OUTSTATION: t('typeOutstation'),
  };
  const labelCls = 'text-sm font-medium text-foreground';
  const row = 'flex items-start justify-between gap-3 text-sm';

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2 space-y-4">
        <ol
          aria-label={t('createTitle')}
          className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-surface-white p-2"
        >
          {steps.map((x, i) => {
            const done = i < stepIndex;
            const active = i === stepIndex;
            return (
              <li
                key={x.key}
                aria-current={active ? 'step' : undefined}
                className={`flex items-center justify-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold sm:text-sm ${
                  active
                    ? 'bg-primary text-primary-foreground'
                    : done
                      ? 'bg-success-container text-[#003822]'
                      : 'text-muted-foreground'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] tabular-nums ${
                    active ? 'bg-accent text-primary' : 'border border-current'
                  }`}
                >
                  {done ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : i + 1}
                </span>
                <span className="truncate">{x.label}</span>
              </li>
            );
          })}
        </ol>

        {step === 'details' ? (
          <Card>
            <CardHeader>
              <CardTitle>{t('createTitle')}</CardTitle>
              <CardDescription>{t('detailsSubtitle')}</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={goReview} className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="bk-type" className={labelCls}>
                      {t('bookingTypeLabel')}
                    </label>
                    <Select
                      value={bookingType}
                      onValueChange={(v) => changeBookingType(v as BookingType)}
                    >
                      <SelectTrigger id="bk-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="HOURLY">{t('typeHourly')}</SelectItem>
                        <SelectItem value="HALF_DAY">{t('typeHalfDay')}</SelectItem>
                        <SelectItem value="FULL_DAY">{t('typeFullDay')}</SelectItem>
                        <SelectItem value="OUTSTATION">{t('typeOutstation')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="bk-saved" className={labelCls}>
                      {t('savedPickupLabel')}
                    </label>
                    <Select value={pickupLocationId} onValueChange={setPickupLocationId}>
                      <SelectTrigger id="bk-saved">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="MANUAL">{t('customPickupOption')}</SelectItem>
                        {savedLocations.map((loc) => (
                          <SelectItem key={loc.id} value={loc.id}>
                            {loc.label} — {loc.addressLine1}, {loc.city}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {pickupLocationId === 'MANUAL' ? (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label htmlFor="bk-pickup-addr" className={labelCls}>
                        {t('pickupAddressLabel')}
                      </label>
                      <Input
                        id="bk-pickup-addr"
                        value={pickupAddressText}
                        onChange={(e) => setPickupAddressText(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="bk-pickup-city" className={labelCls}>
                        {t('pickupCityLabel')}
                      </label>
                      <Input id="bk-pickup-city" value={pickupCity} readOnly required />
                    </div>
                  </div>
                ) : null}

                <PickupPinPicker value={pickupPin} onChange={setPickupPin} />

                <div className="space-y-1.5">
                  <label htmlFor="bk-dest" className={labelCls}>
                    {t('destinationLabel')}
                  </label>
                  <Input
                    id="bk-dest"
                    value={destinationText}
                    onChange={(e) => setDestinationText(e.target.value)}
                    required={bookingType === 'OUTSTATION'}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="bk-start" className={labelCls}>
                      {t('startTimeLabel')}
                    </label>
                    <Input
                      id="bk-start"
                      type="datetime-local"
                      value={startLocal}
                      onChange={(e) => setStartLocal(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="bk-duration" className={labelCls}>
                      {t('durationLabel')}
                    </label>
                    <Input
                      id="bk-duration"
                      type="number"
                      min={1}
                      max={72}
                      value={durationHours}
                      disabled={FIXED_HOURS[bookingType] !== undefined}
                      onChange={(e) => setDurationHours(Number(e.target.value))}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="bk-vehicle" className={labelCls}>
                    {t('vehicleLabel')}
                  </label>
                  {vehicles.length > 0 ? (
                    <Select value={vehicleId} onValueChange={setVehicleId}>
                      <SelectTrigger id="bk-vehicle" data-testid="booking-vehicle-select">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {vehicles.map((v) => (
                          <SelectItem key={v.id} value={v.id}>
                            {v.makeModel} · {v.registrationNumber}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted-foreground">
                      {t('noVehicles')}{' '}
                      <Link
                        href="/customer/vehicles"
                        className="font-semibold text-primary underline"
                      >
                        {t('addVehicleLink')}
                      </Link>
                    </p>
                  )}
                  {vehicles.length > 0 ? (
                    <p className="text-xs text-muted-foreground">{t('vehicleHint')}</p>
                  ) : null}
                </div>

                <fieldset className="space-y-2">
                  <legend className={labelCls}>{t('payPrefLabel')}</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        ['ONLINE', t('payPrefOnline')],
                        ['CASH', t('payPrefCash')],
                      ] as const
                    ).map(([value, label]) => (
                      <label
                        key={value}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm ${
                          paymentPref === value
                            ? 'border-primary bg-primary/5 font-semibold text-primary'
                            : 'border-border'
                        }`}
                      >
                        <input
                          type="radio"
                          name="bk-pay-pref"
                          value={value}
                          checked={paymentPref === value}
                          onChange={() => setPaymentPref(value)}
                          data-testid={`pay-pref-${value.toLowerCase()}`}
                          className="accent-[var(--primary)]"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {prepayApplies || (onlinePrepay && paymentPref === 'CASH')
                      ? t('payPrefNotePrepay')
                      : t('payPrefNote')}
                  </p>
                </fieldset>

                <div className="space-y-1.5">
                  <label htmlFor="bk-notes" className={labelCls}>
                    {t('notesLabel')}
                  </label>
                  <textarea
                    id="bk-notes"
                    rows={3}
                    maxLength={500}
                    value={customerNotes}
                    onChange={(e) => setCustomerNotes(e.target.value)}
                    className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <Button type="submit" size="lg" data-testid="review-booking-btn">
                  <span>{t('nextReview')}</span>
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : null}

        {step === 'review' ? (
          <Card>
            <CardHeader>
              <CardTitle>{t('reviewTitle')}</CardTitle>
              <CardDescription>{t('reviewSubtitle')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {errorMsg ? (
                <div
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive-container px-3 py-2 text-sm text-[#68000b]"
                >
                  {errorMsg}
                </div>
              ) : null}

              <dl className="space-y-3 rounded-lg border border-border bg-background p-4">
                <div className={row}>
                  <dt className="text-muted-foreground">{t('reviewDriver')}</dt>
                  <dd className="font-semibold text-primary text-end">{driver.displayName}</dd>
                </div>
                <div className={row}>
                  <dt className="text-muted-foreground">{t('bookingTypeLabel')}</dt>
                  <dd className="font-semibold text-primary text-end">{typeLabel[bookingType]}</dd>
                </div>
                <div className={row}>
                  <dt className="text-muted-foreground">{t('pickupAddressLabel')}</dt>
                  <dd className="font-semibold text-primary text-end break-words">
                    {pickupSummary}
                  </dd>
                </div>
                {destinationText.trim() ? (
                  <div className={row}>
                    <dt className="text-muted-foreground">{t('destinationLabel')}</dt>
                    <dd className="font-semibold text-primary text-end break-words">
                      {destinationText.trim()}
                    </dd>
                  </div>
                ) : null}
                <div className={row}>
                  <dt className="text-muted-foreground">{t('startTimeLabel')}</dt>
                  <dd className="font-semibold text-primary text-end tabular-nums">
                    {startDisplay}
                  </dd>
                </div>
                <div className={row}>
                  <dt className="text-muted-foreground">{t('durationLabel')}</dt>
                  <dd className="font-semibold text-primary text-end tabular-nums">
                    {durationHours}
                  </dd>
                </div>
                {vehicleSummary ? (
                  <div className={row}>
                    <dt className="text-muted-foreground">{t('vehicleLabel')}</dt>
                    <dd className="font-semibold text-primary text-end break-words">
                      {vehicleSummary}
                    </dd>
                  </div>
                ) : null}
                <div className={row}>
                  <dt className="text-muted-foreground">{t('preferredPayment')}</dt>
                  <dd className="font-semibold text-primary text-end">
                    {paymentPref === 'CASH' ? t('payCashShort') : t('payOnlineShort')}
                  </dd>
                </div>
                {customerNotes.trim() ? (
                  <div className={row}>
                    <dt className="text-muted-foreground">{t('notesLabel')}</dt>
                    <dd className="font-semibold text-primary text-end break-words">
                      {customerNotes.trim()}
                    </dd>
                  </div>
                ) : null}
              </dl>

              <p className="text-xs text-muted-foreground">
                {prepayApplies ? t('payToSendDesc') : t('reviewNotice')}
              </p>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => {
                    setErrorMsg(null);
                    setStep('details');
                  }}
                  data-testid="edit-booking-btn"
                >
                  {t('backEdit')}
                </Button>
                <Button
                  type="button"
                  size="lg"
                  disabled={submitting}
                  onClick={handleSubmit}
                  data-testid="submit-booking-btn"
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  <span>
                    {submitting
                      ? t('submitting')
                      : prepayApplies
                        ? t('confirmPay', { amount: formatInrFromPaise(estimatedFarePaise) })
                        : t('confirmSubmit')}
                  </span>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {step === 'confirmed' ? (
          <Card data-testid="booking-confirmed">
            <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
              <CheckCircle2 className="h-14 w-14 text-success" aria-hidden="true" />
              <h2 className="font-heading text-2xl font-bold text-primary">
                {awaitingPayment ? t('payToSendTitle') : t('confirmedTitle')}
              </h2>
              <p className="max-w-md text-sm text-muted-foreground">
                {awaitingPayment
                  ? t('payToSendDesc')
                  : wasPrepaid
                    ? t('confirmedPaidDesc', { driver: driver.displayName })
                    : t('confirmedDesc', { driver: driver.displayName })}
              </p>
              {awaitingPayment && errorMsg ? (
                <p role="alert" className="text-sm text-destructive">
                  {errorMsg}
                </p>
              ) : null}
              {awaitingPayment && confirmedId ? (
                <PrepayNowButton
                  bookingId={confirmedId}
                  size="lg"
                  onPaid={() => {
                    setAwaitingPayment(false);
                    setErrorMsg(null);
                    router.refresh();
                  }}
                />
              ) : null}
              {confirmedRef ? (
                <p className="rounded-lg border border-border bg-background px-4 py-2 text-sm">
                  <span className="text-muted-foreground">{t('bookingRefLabel')}: </span>
                  <span dir="ltr" className="font-mono font-semibold tabular-nums text-primary">
                    {confirmedRef}
                  </span>
                </p>
              ) : null}
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild>
                  <Link href="/customer/bookings">{t('viewBookings')}</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/customer">{t('backToDashboard')}</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>

      <aside className="lg:col-span-1">
        <div className="rounded-xl border border-border bg-surface-white p-5 space-y-4 lg:sticky lg:top-24">
          <div className="flex items-center justify-between gap-2">
            <p className="font-heading text-base font-bold text-primary">{driver.displayName}</p>
            <Badge variant="gold">{isDemoPricing ? t('fareDemo') : t('reviewDriver')}</Badge>
          </div>

          {rating.average ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Star className="h-4 w-4 fill-accent text-accent" aria-hidden="true" />
              <span className="font-semibold tabular-nums text-primary">{rating.average}</span>
              <span>· {tDisc('reviewsCount', { count: rating.count })}</span>
            </p>
          ) : null}

          <h2 className="font-heading text-sm font-bold uppercase tracking-wider text-muted-foreground">
            {t('fareTitle')}
          </h2>
          <dl className="space-y-2">
            <div className={row}>
              <dt className="text-muted-foreground">{t('fareRate')}</dt>
              <dd className="font-mono font-semibold tabular-nums text-primary">
                {formatInrFromPaise(hourlyBasePaise)}
              </dd>
            </div>
            <div className={row}>
              <dt className="text-muted-foreground">{t('durationLabel')}</dt>
              <dd className="font-mono font-semibold tabular-nums text-primary">
                × {Number.isFinite(durationHours) ? durationHours : 0}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
              <dt className="font-heading font-bold text-primary">{t('fareEstimate')}</dt>
              <dd
                data-testid="fare-estimate"
                className="font-heading text-2xl font-bold tabular-nums text-primary"
              >
                {formatInrFromPaise(estimatedFarePaise)}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground">
            {prepayApplies ? t('refundNote') : t('fareNote')}
          </p>
        </div>
      </aside>
    </div>
  );
}
