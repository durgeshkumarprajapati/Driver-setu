# DriverSetu — Customer Domain Architecture (Phase 3)

## 1. Modular Monolith Boundary (`src/modules/customer/`)
```text
src/modules/customer/
├── domain/
│   ├── customer-profile.ts      # Profile DTO & completion calculation rules
│   ├── saved-location.ts        # PIN/postal & coordinate validation rules
│   └── customer-preferences.ts  # Preference DTO & channel/time types
├── application/
│   ├── customer-profile-service.ts
│   ├── saved-location-service.ts
│   └── customer-preferences-service.ts
├── infrastructure/
│   ├── customer-repository.ts
│   └── saved-location-repository.ts
├── validation/
│   ├── customer-schema.ts
│   ├── saved-location-schema.ts
│   └── customer-preferences-schema.ts
├── presentation/components/
│   ├── customer-portal-nav.tsx
│   ├── customer-profile-panel.tsx
│   ├── saved-locations-panel.tsx
│   └── customer-preferences-panel.tsx
└── index.ts
```

## 2. Integration with Phase 2 Identity
- Reuses `User` and `UserRoleAssignment(CUSTOMER)` from Phase 2—no duplicate customer identity table.
- Reuses `requirePermission('customer:read:self' | 'customer:update:self')` and `getCurrentSession()` from `src/modules/identity/`.
- Derives `userId` strictly from the authenticated server-side session, never from request payloads.
