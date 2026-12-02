# Phase 9B.3c administrator-only security

CARDS verifies the single canonical `Administrator` role by exact spelling, absence of a case-insensitive duplicate, and effective `ADD_NEW_USER`, `EDIT_USER`, `ADD_NEW_ROLE`, `EDIT_ROLE`, and `CHANGE_USER_PASSWORD` grants. This is the identity check used by offline blocking. Online operations also require their specific effective grant. Live user state and the session credential version are rechecked when authorizing mutations. Password recovery keeps its existing effective reset-authority policy.

The reserved operations are `ADD_NEW_USER`, `EDIT_USER`, `DELETE_USER`, `BLOCK_USER`, `UNBLOCK_USER`, `CHANGE_USER_PASSWORD`, `ADD_NEW_ROLE`, `EDIT_ROLE`, `DELETE_ROLE`, and `IMPORT_USERS`. Users and Roles bulk toggles update ordinary group access without granting or removing reserved operations. Permission synchronization seeds new grants off and normalizes group and view flags. Stored stale reserved grants are preserved until an administrator explicitly revokes them. The permissions response reports those grants as ineffective for ordinary users.

## Review existing grants

No production grant inventory was read or modified during implementation. A verified Administrator can review the Roles matrix before import. A checked reserved permission on any ordinary role is a conflicting stored grant. Revoke it individually in the Roles matrix if authorized, and verify the value is cleared after reloading. Clearing a stored `CHANGE_USER_PASSWORD` grant also removes the legacy effective-grant reset protection for members of that ordinary role. Review those accounts before revoking it. The canonical role retains its administrative grants and supports explicit grant and revocation of `IMPORT_USERS`.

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

Phase 9B.4 can proceed with transactional Users Import. Carry the live Administrator, operation grant, and approved target-role checks into the same transaction as import writes.
