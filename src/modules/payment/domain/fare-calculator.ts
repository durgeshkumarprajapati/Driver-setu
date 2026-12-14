import { ValidationError } from '@/shared/errors';

export interface FareCommissionBreakdownDto {
  hourlyBasePaise: number;
  durationHours: number;
  commissionBps: number;
  grossFarePaise: number;
  platformCommissionPaise: number;
  estimatedDriverPayoutPaise: number;
}

/**
 * Computes transparent fare & commission breakdown in integer paise.
 * Does NOT apply GST/TDS (pending CA confirmation under OBD-03).
 */
export function calculateFareCommissionBreakdownPaise(input: {
  hourlyBasePaise: number;
  durationHours: number;
  commissionBps: number;
}): FareCommissionBreakdownDto {
  if (!Number.isInteger(input.hourlyBasePaise) || input.hourlyBasePaise <= 0) {
    throw new ValidationError('Hourly base rate must be a positive integer in paise');
  }
  if (
    !Number.isInteger(input.durationHours) ||
    input.durationHours < 1 ||
    input.durationHours > 72
  ) {
    throw new ValidationError('Duration hours must be an integer between 1 and 72');
  }
  if (
    !Number.isInteger(input.commissionBps) ||
    input.commissionBps < 0 ||
    input.commissionBps > 5000
  ) {
    throw new ValidationError('Commission basis points must be an integer between 0 and 5000');
  }

  const grossFarePaise = input.hourlyBasePaise * input.durationHours;
  const platformCommissionPaise = Math.floor((grossFarePaise * input.commissionBps) / 10_000);
  const estimatedDriverPayoutPaise = grossFarePaise - platformCommissionPaise;

  return {
    hourlyBasePaise: input.hourlyBasePaise,
    durationHours: input.durationHours,
    commissionBps: input.commissionBps,
    grossFarePaise,
    platformCommissionPaise,
    estimatedDriverPayoutPaise,
  };
}
