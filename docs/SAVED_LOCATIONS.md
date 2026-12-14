# DriverSetu — Saved Locations & Default Consistency (Phase 3)

## 1. Data Model (`CustomerSavedLocation`)
- Belongs exclusively to one `CustomerProfile` (`onDelete: Cascade`).
- Supports `label` (`HOME`, `WORK`, `OTHER`), `customLabel`, `contactName`, `contactMobile`, `addressLine1`, `addressLine2`, `landmark`, `area`, `city`, `district`, `state`, `pinCode`, `country` (default `IN`), optional `latitude`/`longitude`, and `isDefault`.

## 2. Validation Rules
- **Indian PIN Code:** When `country === 'IN'` and `pinCode` is supplied, validates `/^[1-9][0-9]{5}$/`. Non-Indian postal codes allow 3–12 alphanumeric/hyphen/space characters.
- **Coordinates:** Optional, must be provided together as finite numbers (`latitude` in `[-90, 90]`, `longitude` in `[-180, 180]`). Coordinates are never fabricated from addresses (no geocoding integration in Phase 3).

## 3. Atomic Default-Location Consistency
- PostgreSQL enforces at most one default location per customer via a partial unique index:
  `CREATE UNIQUE INDEX "CustomerSavedLocation_one_default_per_customer" ON "CustomerSavedLocation" ("customerProfileId") WHERE "isDefault" = true;`
- Creating, updating, or setting a default location runs inside a `Serializable` `prisma.$transaction` that unsets any previous `isDefault = true` row before setting the new default.
- Deleting a default location removes only that row, leaving zero duplicate defaults.
