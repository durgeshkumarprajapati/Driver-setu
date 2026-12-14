# DriverSetu — Customer Data Privacy (Phase 3)

1. **Private by Default:** Customer profiles, saved addresses, and preferences are accessible only to the owning authenticated customer (`session.userId`) and are never exposed on public routes, static pages, or public metadata.
2. **No Public Caching:** All `/api/customer/*` responses include `Cache-Control: no-store`, and customer portal pages use `export const dynamic = 'force-dynamic'`.
3. **Horizontal Isolation:** All saved-location queries filter by `{ id: locationId, customerProfileId }` derived from `session.userId`.
4. **Mass Assignment Prevention:** Strict Zod schemas reject unexpected fields (`role`, `status`, `userId`, `customerProfileId`, verification timestamps).
5. **Coordinate & Photo Hygiene:** Coordinates are never fabricated; profile photos are stored only as private storage keys (`private/profile-photo/...`), never as raw images in PostgreSQL.
6. **Log Hygiene:** Sensitive personal identifiers are never logged in plaintext.
