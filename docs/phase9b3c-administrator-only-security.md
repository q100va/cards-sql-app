# Phase 9B.3c administrator-only security

CARDS verifies the single canonical `Administrator` role by exact spelling, absence of a case-insensitive duplicate, and effective `ADD_NEW_USER`, `EDIT_USER`, `ADD_NEW_ROLE`, `EDIT_ROLE`, and `CHANGE_USER_PASSWORD` grants. This is the identity check used by offline blocking. Online operations also require their specific effective grant. Live user state and the session credential version are rechecked when authorizing mutations. Password recovery keeps its existing effective reset-authority policy.

The reserved mutations and import operations are `ADD_NEW_USER`, `EDIT_USER`, `DELETE_USER`, `BLOCK_USER`, `UNBLOCK_USER`, `CHANGE_USER_PASSWORD`, `ADD_NEW_ROLE`, `EDIT_ROLE`, `DELETE_ROLE`, and `IMPORT_USERS`. Access to the entire Roles group, including the Roles list and audit log, also requires verified Administrator identity. Ordinary roles have `ALL_OPS_USERS` fixed off and can configure `VIEW_USER`, `VIEW_LIMITED_USERS_LIST`, and `VIEW_FULL_USERS_LIST` under the existing dependencies.

## Review existing grants

No production grant inventory was read or modified during implementation. `npm run perms:sync` persists `access: false` and `disabled: true` for `ALL_OPS_USERS` and all Roles operations on ordinary roles. New ordinary roles start with those values. The API and matrix treat those entries as fixed off even before synchronization. Synchronization fences role writes and stops before modifying an Administrator-named role whose identity cannot be verified.

Other stored stale reserved grants are ineffective for ordinary administration and remain eligible for explicit revocation. Clearing a stored `CHANGE_USER_PASSWORD` grant removes legacy reset protection for members of that ordinary role. Review those accounts before revoking it. The canonical role retains its protected grants and explicit `IMPORT_USERS` management. Authorized Users viewers still receive the role-name lookup needed for filtering and user details.

## Account protection and transaction ordering

Additional Administrators are created directly into the verified role and must replace the initial password. Online creation of a restricted Administrator, promotion, demotion, changes to another Administrator's profile, and Administrator block, unblock, deletion, and reset are denied. An Administrator can still edit their own ordinary profile fields and change their own password. A role-only update on an ordinary user revokes refresh sessions and increments their credential version.

Mutating operations lock the actor and target user rows in ID order before fencing roles and role permissions. User and reset writes use shared table locks. Role mutations use a write fence so authorization is stable through commit. Import preview rechecks the actor in its repeatable-read snapshot and retains its read-only transaction. Preview rejects approved-name roles with any stored effective reserved grant. The future import commit must recheck authorization, target roles, and conflicts under its write transaction.

The canonical role has no immutable schema marker. Direct database changes can alter role provenance or create ambiguous role records outside application enforcement. Online administration fails closed when identity cannot be established. Use the [offline recovery](phase9a8-privileged-account-recovery.md) and [offline blocking](phase9b3b-privileged-account-blocking.md) runbooks within their approved scopes. Emergency recovery, additional offline account operations, and Docker deployment are separate work.

## Changed files

- Added `server/security/administrator-authority.js`, `shared/constants/administration.ts` and the corresponding compiled files `shared/dist/constants/administration.js` and `shared/dist/constants/administration.d.ts`, and this report.
- Updated the `auth-api.js`, `users-api.js`, `roles-api.js`, and `users-import-preview-api.js` routes, `require-permission.js` middleware, `apply-all-ops-rule.js` and `preview-users-import.js` controllers, and the `offline-blocking-authority.js`, `password-reset.js`, and `users-import-role-policy.js` security modules.
- Updated Angular `app.routes.ts` and the Roles list, User Details, base layout, advanced details, details dialog, and shared table components and affected templates. Added regression cases to the Roles list, User Details pipeline, and details dialog specs.
- Updated the Users API, Roles API, administrator password reset, credential session, self-service password change, and import preview integration suites, their shared role fixture, and the role routes unit suite.

## Verification and handoff

- Server unit tests passed, 525 tests across 48 suites.
- Disposable PostgreSQL integration tests passed, 103 tests across the Users, Roles, administrator reset, import preview, credential sessions, session API, mandatory password change, and self-service password change suites.
- The bootstrap, offline password recovery, and offline privileged account blocking rehearsal passed on a disposable database.
- The full Angular suite passed, 762 tests. The final run used longer local Karma heartbeat and inactivity timeouts after headless browser disconnects. Repository Karma configuration stayed unchanged.
- Shared compilation, Angular application TypeScript checking, and Git whitespace checks passed.

Phase 9B.4 carried the live Administrator, operation grant, and approved target-role checks into the import write transaction. See the [transactional Users Import report](phase9b4-transactional-users-import.md).

## Final permission matrix correction

- Updated `shared/constants/administration.ts` and its compiled files, `server/shared/operations.js`, and `server/security/administrator-authority.js` to share the matrix policy and reuse canonical identity verification.
- Updated `require-permission.js`, `auth-api.js`, and `roles-api.js` to enforce the policy for API access, new roles, matrix responses and updates. The audit endpoint uses the same permission middleware.
- Updated `apply-all-ops-rule.js` and `sync-permissions.js` to persist the fixed settings while keeping the existing Users view dependencies.
- Updated the Angular Roles list component and template. The existing Roles and Audit route guards consume the effective permissions returned by the server.
- Added coverage in the Roles, audit and credential-session integration suites, permission normalization, synchronization and role route unit suites, and the Angular Roles list spec.

Verification passed with 526 server unit tests, 106 PostgreSQL integration tests across the final successful suite runs, and 74 focused Angular tests. The PostgreSQL tests exercised the permission-sync command on a disposable database and included all 34 import commit and preview tests. Shared compilation, Angular TypeScript, and Git whitespace checks passed.
