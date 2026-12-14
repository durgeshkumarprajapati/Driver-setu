/**
 * Fare estimate shown while booking: configured hourly rate x hours, in integer paise.
 * Pure and dependency-free so it is safe in client components. It must stay identical to
 * `calculateTripPaymentAmountPaise` (payment domain), which sets the real amount after the trip;
 * a unit test enforces that.
 */
export function estimateBookingFarePaise(hourlyBasePaise: number, durationHours: number): number {
  if (!Number.isInteger(hourlyBasePaise) || hourlyBasePaise <= 0) return 0;
  if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 72) return 0;
  return hourlyBasePaise * durationHours;
}
