'use client';

import { useRouter } from '@/i18n/navigation';
import { CancelBookingButton } from '@/modules/booking/presentation/cancel-booking-dialog';
import { NoShowReportButton } from '@/modules/booking/presentation/no-show-report';

/** Cancel (with the fee shown first) and "driver did not arrive" on the customer's booking detail. */
export function CustomerBookingPolicyActions({
  bookingId,
  canCancel,
}: {
  bookingId: string;
  canCancel: boolean;
}) {
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="detail-policy-actions">
      {canCancel ? (
        <CancelBookingButton bookingId={bookingId} onCancelled={() => router.refresh()} />
      ) : null}
      <NoShowReportButton bookingId={bookingId} onDone={() => router.refresh()} />
    </div>
  );
}
