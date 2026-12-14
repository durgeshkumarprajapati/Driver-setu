/**
 * Pure payout arithmetic (integer paise, no IO).
 *
 * Payout formula (owner DECISION 1):
 *   available   = onlineNet + feeNet
 *   recovered   = sum of commission of the cash-trip dues recovered (whole entries, oldest first,
 *                 only while the running total stays <= available)
 *   amountPaise = available - recovered            (never below 0 by construction)
 * onlineNet is the sum of driverNetPaise of the unbatched EARNING rows plus the (negative) refund
 * adjustments; feeNet is the sum of driverNetPaise of the PENDING_SETTLEMENT cancellation fees.
 */

export interface CashDueEntry {
  id: string;
  commissionPaise: number;
  createdAt: Date;
}

export interface CashDuesRecovery {
  recoveredIds: string[];
  recoveredPaise: number;
  /** Entries that did not fit: they stay outstanding and carry over to a later payout. */
  carriedOverIds: string[];
  carriedOverPaise: number;
}

/**
 * Oldest-first, whole-entry recovery. Walks the dues in (createdAt, id) order and takes an entry only
 * while the running total stays <= availablePaise; at the first entry that does not fit it stops, so
 * a younger due is never recovered ahead of an older one. Entries with a non-positive commission
 * carry no money and are not selected.
 */
export function selectCashDuesRecovery(
  entries: readonly CashDueEntry[],
  availablePaise: number
): CashDuesRecovery {
  const due = entries
    .filter((e) => e.commissionPaise > 0)
    .slice()
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  const recoveredIds: string[] = [];
  let recoveredPaise = 0;
  let stopped = false;
  const carriedOverIds: string[] = [];
  let carriedOverPaise = 0;
  for (const e of due) {
    if (!stopped && availablePaise > 0 && recoveredPaise + e.commissionPaise <= availablePaise) {
      recoveredIds.push(e.id);
      recoveredPaise += e.commissionPaise;
    } else {
      stopped = true;
      carriedOverIds.push(e.id);
      carriedOverPaise += e.commissionPaise;
    }
  }
  return { recoveredIds, recoveredPaise, carriedOverIds, carriedOverPaise };
}

export interface PayoutComputation {
  onlineNetPaise: number;
  feeNetPaise: number;
  availablePaise: number;
  recoveredIds: string[];
  cashDuesRecoveredPaise: number;
  cashDuesCarriedOverPaise: number;
  amountPaise: number;
  /** True when there is a positive amount to transfer. */
  payable: boolean;
}

export function computePayout(input: {
  onlineNetPaise: number;
  feeNetPaise: number;
  cashDues: readonly CashDueEntry[];
}): PayoutComputation {
  const availablePaise = input.onlineNetPaise + input.feeNetPaise;
  const recovery = selectCashDuesRecovery(input.cashDues, availablePaise);
  const amountPaise = availablePaise - recovery.recoveredPaise;
  return {
    onlineNetPaise: input.onlineNetPaise,
    feeNetPaise: input.feeNetPaise,
    availablePaise,
    recoveredIds: recovery.recoveredIds,
    cashDuesRecoveredPaise: recovery.recoveredPaise,
    cashDuesCarriedOverPaise: recovery.carriedOverPaise,
    amountPaise,
    payable: amountPaise > 0,
  };
}

/** Deterministic idempotency key for the bulk run: one payout per driver per IST day. */
export function bulkPayoutIdempotencyKey(istDateKey: string, driverProfileId: string): string {
  return `bulk-${istDateKey}-${driverProfileId}`;
}
