-- Cash trips: driver already holds the fare, so the ledger entry is informational (never paid out).
ALTER TYPE "DriverEarningStatus" ADD VALUE IF NOT EXISTS 'CASH_COLLECTED';
