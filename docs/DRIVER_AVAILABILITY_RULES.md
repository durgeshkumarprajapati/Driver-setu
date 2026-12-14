# DriverSetu — Driver Availability Rules (Phase 4)

1. **UTC Storage:** All `DriverAvailability.startAt` and `endAt` timestamps are stored in UTC (`timestamp(3)`).
2. **Minimum & Maximum Duration:** Minimum 30 minutes; maximum 30 days per window.
3. **Database-Level Overlap Protection:** PostgreSQL `btree_gist` exclusion constraint `DriverAvailability_no_overlapping_windows` prevents any overlapping `AVAILABLE` or `UNAVAILABLE` windows for the same `driverProfileId`.
4. **Ownership:** Only the authenticated `DRIVER` owning `DriverProfile` (`driver:availability:manage`) can list, create, update, or delete their own availability windows.
