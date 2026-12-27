# Phase 9C.7 — Homes and Partners integration and security review

> Historical record of the legacy workflow. Paths and settings below identify the earlier evidence. Use the [current production checklist](homes-partners-production-import-checklist.md) for the single-file importer.

**Status** · Accepted, including the receipt-only architecture and its duplicate-detection limitation. This review covers Preview, Commit and receipt recovery. [Import specification](phase9c-homes-partners-import-plan.md) · [Rehearsal evidence](phase9c6-homes-import-commit.md#disposable-postgresql-rehearsal) · [OpenAPI contract](api/openapi.json)

## Findings and fixes

| Severity | Finding | Disposition |
| --- | --- | --- |
| Medium | The approvals were source-bound and included in the signed preview state. Their bytes had no independent integrity check at admission to a new Preview, and the migration API accepted the diagnostic v1 envelope. | Preview and new Commit check `HOMES_IMPORT_RESOLUTION_SHA256` before using the private resolution file and require the owner-approved v2 shape. The approval in turn pins the exact source bytes. The signing digest also covers the approval bytes. Receipt lookup and exact committed replays remain available after gate closure and signing-key removal. |
| Medium | Source limits and per-statement timeouts bounded uploads and SQL calls. The candidate graph could still grow quadratically after catalogue rows were loaded. | Planning refuses to proceed beyond 10,000 catalogue partners, 50,000 partner contacts or 100,000 candidate/comparison steps. It reports a localized blocker and suppresses the incomplete plan. Adjacency checks use sets. |
| Medium | Import-specific PartnerSearch building flattened nested coordination data. Ordinary Partner edits used a different input shape and could drop the coordinated facility and region from search. | Both write paths use the same search builder for nested and flat coordination data. The region comes from the first active address by ID. Active and historical projections apply the same rule. |
| Medium | Angular excluded Users import requests from diagnostics and automatic authenticated replay. The Homes namespace lacked the same integration boundary. | Both import namespaces bypass HTTP error telemetry and automatic authentication replay. The tests cover Preview, Commit and receipt requests. |
| Low | Receipt recovery advertised an empty body but accepted requests carrying one. | Recovery rejects uploads before receipt lookup. Private Preview and receipt transactions use the same sanitized finalization path as Commit. |

## Authorization, transaction and integrity

The three routes use live credential state and the canonical Administrator identity with all four grants. The read paths check them in a bounded read-only snapshot. Commit rechecks the locked actor, user 1, canonical role and grants inside the write transaction. The feature gate controls Preview and fresh Commit. Fresh Commit also requires the maintenance gate. Recovery remains restricted to the original receipt actor with current authority. Both actor and IP rate limits run before upload parsing. Source parsing enforces 2 MiB, 1,000 rows, a depth limit of 16, strict UTF-8 and duplicate-key rejection.

Commit locks the two user rows in ascending ID order, followed by role/grants, geographic references, owners and their child/search tables, and receipts. Under maintenance mode, the locks protect the reviewed database state through acknowledgement. Commit compares the exact request SHA-256 and the signed reviewed state before its first graph write. The write transaction holds the graph, projections, audit and receipt together. An overall deadline terminates the owned connection. A lost or overdue acknowledgement goes through receipt reconciliation. Same actor, key and bytes replay the result. A changed body on the same key or a committed source digest on another key is rejected. Current normalized Home names detect collisions in changed uploads. [PostgreSQL table lock modes](https://www.postgresql.org/docs/16/explicit-locking.html) · [PostgreSQL lock and snapshot behavior](https://www.postgresql.org/docs/16/sql-lock.html)

Review output discloses authorized source references, geographic and review fields, and masked contact occurrences. Receipt and Commit output contain counts and receipt metadata. The receipt keeps the original deployment binding and validated counts independently of the audit event. Request/error diagnostics omit raw bodies, headers and SQL errors.

## Operational controls for production

| Severity | Remaining control |
| --- | --- |
| Medium | Verify corpus privacy settings on the PostgreSQL import sessions, reverse proxy and any SQL audit or tracing extensions before execution. Sequelize bulk SQL may contain contact values in statement text. PostgreSQL can record failing statements and row details depending on logging configuration. The disposable cluster used `log_min_error_statement=panic` and `log_error_verbosity=terse`. Production must also exclude modification/duration sampling and bind values for these sessions. |
| Medium | Apply maintenance mode on every API instance, drain requests admitted before activation, and pause direct SQL, scripts and other writers. PostgreSQL protects the reviewed state through Commit. Ordinary Home-name and Partner-identity prechecks remain application operations during normal service. |
| Low | Duplicate checks rely on the exact source digest and current normalized Home names. A changed upload with different Home names cannot be linked to an earlier batch through legacy ObjectIds. |

Production logging controls include extensions and proxy settings outside the application. [PostgreSQL logging and error detail](https://www.postgresql.org/docs/16/runtime-config-logging.html)

## Verification

Database verification uses disposable PostgreSQL bound to loopback. The authoritative batch test uses synthetic geographic fixtures. It checks approved input checksums, generated foreign keys, child records, both search projections, exclusions, replay and receipt recovery.

The broad Phase 9C.7 verification below preceded the receipt-only correction. The follow-up ran focused checks against the changed integration and contract paths.

| Check | Result |
| --- | --- |
| Server unit | 727 passed across 58 suites |
| OpenAPI | 7 passed in the broad review. The current contract lists Preview, Commit and receipt recovery. |
| Disposable PostgreSQL | 260 tests passed across 20 suites. This includes 61 Homes Import tests, 68 ordinary domain-route tests, 91 role, credential, audit, transaction and logging tests, and 40 Users Import, geographic and identity checks. The 25-user case passed on an isolated rerun after its original 30-second test-harness timeout under parallel load. |
| Shared and frontend compilation | Shared TypeScript build, application and spec type checks, and local Angular development bundle build passed. The bundle emitted existing Angular template and compiler-option warnings. |
| Angular browser tests | All 831 passed in Chrome Headless. Five initial failures were traced to a missing test translation provider and to diagnostics tests expecting translated notifications with empty dictionaries. The fixes load the test messages and preserve the notification and privacy assertions. |
| Maintenance route coverage | All 20 ordinary write operations across Homes, Partners, Seniors and Toponyms returned HTTP 503 in maintenance mode. The six read-only POST operations and private import routes retained their authentication behavior. The private routes also returned `Cache-Control: no-store`. |
| Private-data scan | A marker scan of tracked and pending paths, public assets, the fresh Angular bundle and the disposable PostgreSQL log found zero approved ObjectIds, source email or phone markers, signed confirmations or private-key material. One name-and-position string matched two pending synthetic test fixtures. The matches were confined to those fixtures. |

The approved batch produced 533 Homes and addresses, 305 new Partners, 401 Partner contacts and 359 coordination links. It also produced 632 Home contacts, 28 historical names, 3,523 update dates, 561 HomeSearch rows and 305 PartnerSearch rows. The test found zero imported exclusions, partial records or duplicate associations.

The source SHA-256 remained `9f5fdf9cb76b83378813d590c9f5bb17bf7ef494ded90b60df5c2bfd15451531`. The approved v2 resolution SHA-256 remained `2f8f17891477fd659e76aa3dafe0751c09af55a847125415eca757e8060b6db9`. The other approved output files also matched their initial SHA-256 checksums.

### Receipt-only follow-up

The affected checks passed. These covered 22 Homes integration tests, two Users receipt integration tests, five Homes unit tests, nine Angular diagnostics tests and seven OpenAPI tests. The shared build passed and the regenerated OpenAPI contract verifies 121 mounted operations. The authoritative batch reproduced the counts above. Preview took 1.730 seconds and Commit took 9.273 seconds in this disposable run. The catalogue contained one completed receipt. The retired tables were absent.

## Readiness

The review found no critical or high-severity application findings. Phase 9C.8 reused the accepted authoritative run and completed the remaining acceptance checks. Phase 9C.9 prepared the checklist for separately authorized production execution. All database work for this review ran against disposable PostgreSQL. [Acceptance checks](phase9c6-homes-import-commit.md#automated-checks) · [Production import checklist](homes-partners-production-import-checklist.md)
