# DriverSetu — Driver Discovery Specification (Phase 4)

## 1. Search & Filtering (`src/modules/discovery/`)
- Filters supported: `city` (matches `primaryCity` or `DriverServiceArea.city`), `language` (`languagesSpoken`), `transmission` (`MANUAL` | `AUTOMATIC`), `minExperienceYears`, optional `startAt` + `endAt` availability window, and validated pagination (`page`, `pageSize` 1–50).
- **Real PostgreSQL Queries:** No hardcoded driver arrays or fabricated ratings/review counts.
- **No Maps/Geocoding Assumption:** Address and city-based discovery works without Google Maps/Mapbox or fabricated coordinates.

## 2. Public Profile Privacy
- Exposes only `driverProfileId`, `displayName`, `primaryCity`, `bio`, `experienceYears`, `languagesSpoken`, `transmissionExpertise`, `serviceAreas`, and `isDemoData`.
- Never exposes `mobileNumber`, `email`, `userId`, KYC documents, or private addresses.
