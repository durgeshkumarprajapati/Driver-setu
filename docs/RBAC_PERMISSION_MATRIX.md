# DriverSetu — RBAC Permission Matrix (Phase 2)

## 1. Roles
- `CUSTOMER`: Vehicle owners booking professional drivers.
- `DRIVER`: Professional drivers (account creation does **not** imply KYC/operational approval).
- `ADMIN`: Platform administrators (provisioned via controlled bootstrap or admin-only endpoint).

## 2. Centralized Permissions
| Permission | `CUSTOMER` | `DRIVER` | `ADMIN` | Scope / Notes |
| :--- | :---: | :---: | :---: | :--- |
| `identity:read:self` | Allow | Allow | Allow | Read own user identity & active sessions |
| `identity:update:self` | Allow | Allow | Allow | Update own name, preferred locale |
| `identity:manage` | Deny | Deny | Allow | Admin user status management |
| `customer:read:self` | Allow | Deny | Deny | Access customer portal & profile |
| `customer:update:self` | Allow | Deny | Deny | Update own customer profile |
| `driver:read:self` | Deny | Allow | Deny | Access driver portal & onboarding status |
| `driver:update:self` | Deny | Allow | Deny | Update own driver profile |
| `admin:access` | Deny | Deny | Allow | Access admin console & audit logs |
| `admin:manage_users` | Deny | Deny | Allow | Suspend/activate/disable accounts |
| `admin:manage_roles` | Deny | Deny | Allow | Assign/revoke roles & provision admins |

## 3. Server-Side Enforcement Helpers (`src/shared/auth/index.ts` & `src/modules/identity/application/guards.ts`)
- `requireAuthenticatedUser()`: Validates `ds_session` cookie against PostgreSQL, checks `revokedAt IS NULL`, `expiresAt > now()`, and `user.status !== SUSPENDED/DISABLED`. Throws `UnauthorizedError` (401).
- `requireRole(role | roles[])`: Verifies authenticated user holds at least one required role. Throws `ForbiddenError` (403).
- `requirePermission(permission)`: Evaluates centralized role-to-permission map. Throws `ForbiddenError` (403).
- `requireAdmin()`: Shorthand for `requirePermission('admin:access')`.
- `requireSelfOrPermission(targetUserId, permission)`: Enforces ownership (`session.userId === targetUserId`) or explicit privileged permission. Prevents horizontal privilege escalation.

## 4. Boundary Rules
- **Default Deny:** Unrecognized roles or missing permissions always fail closed (`403 Forbidden`).
- **API vs. Pages:** Protected API routes return JSON `401`/`403` (never HTML redirects). Protected RSC pages redirect unauthenticated users to `/[locale]/login` (or `/[locale]/admin/login`) and block wrong-role users cleanly.
- **Middleware/Proxy:** `src/proxy.ts` handles locale routing only; authorization is **always** enforced on the server in RSC/Server Actions/API handlers.
