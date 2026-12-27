# Phase 9C.6 — Homes and Partners import commit

> Historical record of the legacy workflow. Paths and settings below identify the earlier evidence. Use the [current production checklist](homes-partners-production-import-checklist.md) for the single-file importer.

**Status** · Accepted. Phase 9C.8 reused the receipt-only authoritative rehearsal documented below. Phase 9C.9 closes with the production checklist. [Production import checklist](homes-partners-production-import-checklist.md) · [Integration and security review](phase9c7-homes-import-review.md) · [OpenAPI contract](api/openapi.json)

## Admission and maintenance window

All Homes import routes require a current account in the live canonical Administrator role with `IMPORT_HOMES`, `ADD_NEW_HOME`, `ADD_NEW_PARTNER` and `EDIT_PARTNER`. Fresh Commit requires `HOMES_IMPORT_ENABLED=true` and `HOMES_IMPORT_MAINTENANCE=true`. Submit the exact bytes reviewed by Preview with its `Import-Confirmation` header and an opaque `Idempotency-Key` of 16–128 URL-safe characters. Preserve the key privately until reconciliation is complete. Preview confirmation is valid for 15 minutes and binds the source SHA-256, actor, credential version, deployment and database identity, policy version and reviewed-state SHA-256. The review includes the approval-file bytes, applicable current state and proposed records.

Before opening the write window, pause and drain ordinary Homes, Partners, Seniors and Toponyms writers across all instances and pause jobs, scripts or direct SQL with access to those tables. Set maintenance mode on every API instance. The application blocks ordinary writes on those four namespaces during the window. Read endpoints and the private import endpoints remain available. Keep the external writer pause in place through receipt and count reconciliation. Home name preflight and ordinary creation are separate operations, so a preflight outside the maintenance window is insufficient to prevent a post-import duplicate.

Apply `009b4-import-receipts.sql` for installations that lack the receipt schema, then apply `009c6-homes-import-receipts.sql` with `psql --single-transaction --set=ON_ERROR_STOP=1`. Keep the private v2 resolution file, its independently configured `HOMES_IMPORT_RESOLUTION_SHA256`, the dedicated signing key and the stable `HOMES_IMPORT_DEPLOYMENT_ID` from Preview. Publish the exact approved resolution file by replacing it atomically before starting Preview. [Preview configuration](phase9c5-homes-import-preview.md#configuration)

## Atomic write

Commit uses one PostgreSQL `READ COMMITTED` transaction. It locks the actor and historical update author user 1 in ascending ID order, then locks the role and grant tables and verifies canonical authority from the locked state. It takes `SHARE` locks on countries, regions, districts and localities, then `SHARE ROW EXCLUSIVE` locks on Homes and Partners, their address/contact/history and coordination tables, both search tables and the receipt table. The shared review runs only after these locks. It checks receipts, existing Home names, reference data, partner identity and confirmation expiry before the first graph write.

The transaction uses a four-second lock timeout, eight-second statement timeout, 15-second idle-in-transaction timeout and 45-second total deadline. The application closes the transaction connection at the total deadline on PostgreSQL 16. The resolution-file read is bounded separately to three seconds. Commit enables synchronous acknowledgement of PostgreSQL WAL. A deadlock or lock timeout reports `BUSY`. A failed acknowledgement reports `OUTCOME_UNCERTAIN` so the operator can reconcile by idempotency key.

Commit inserts the reviewed graph using validated model operations. It preserves reused Partner scalars and adds their missing contacts and new links. It refreshes live and historical HomeSearch and PartnerSearch with the existing search builders, including existing homes whose partner contacts changed. A single mandatory sanitized audit event records the actor, receipt UUID, correlation ID, policy, outcome and counts. Row-level audit snapshots are suppressed for this import. The graph, search, receipt and audit publish together. The application uses fixed private route labels, suppresses raw database errors in import responses and logs, and sets `Cache-Control: no-store`. Database and external SQL diagnostics for the write window must also exclude statement and parameter payloads.

## Receipt recovery

| Endpoint | Result |
| --- | --- |
| `POST /api/homes/import/commit` | HTTP 201 for a new commit. HTTP 200 with the same receipt and counts for an authorized same-key, same-byte replay, including after gate closure. Reusing a committed key for different bytes returns 409. |
| `POST /api/homes/import/receipt` | Send the original idempotency key and an empty body. A 404 means the receipt is currently invisible, which includes an in-flight attempt. After an uncertain acknowledgement, keep the key and reconcile against the same database. |

`import_receipts` stores the exact source digest, actor/key digest, environment binding and aggregate counts. The partial unique index for the Homes source digest arbitrates concurrent retries even across actors. Actor-scoped recovery validates the environment binding and counts without needing the signing key. Receipts remain recoverable after catalogue changes and audit cleanup.

Legacy ObjectIds identify the drafts and let Commit wire generated PostgreSQL foreign keys in memory. They are discarded when processing ends. Duplicate protection covers exact committed bytes and existing normalized Home names, including restricted Homes. It cannot detect the same legacy Home in different source bytes when its name also differs from the catalogue.

If the original actor is unavailable, an authorized operator can reconcile the committed receipt by UUID or exact source digest in a read-only database session. HTTP recovery always requires the original receipt actor and current authority.

## Disposable PostgreSQL rehearsal

Phase 9C.8 accepts the completed receipt-only authoritative run on dedicated PostgreSQL 16.4 bound to loopback. The catalogue started empty. Geographic lookup used country 143 and 69 synthetic regions, 408 synthetic districts and 499 synthetic localities derived from the validated source. Preview reported zero blockers and 133 warnings. All four excluded records stayed outside the Homes catalogue.

| Persisted rows | Count |
| --- | ---: |
| Homes | 533 |
| Active / restricted homes | 343 / 190 |
| Home addresses | 533 |
| Home contacts | 632 |
| Historical home names | 28 |
| Home update dates | 3,523 |
| New / reused partners | 305 / 0 |
| Partner contacts | 401 |
| Home–partner coordinations | 359 |
| HomeSearch rows | 561 |
| PartnerSearch rows | 305 |
| Import receipts / completion audits | 1 / 1 |

The run reconciled the persisted Homes and restrictions, addresses and geographic references, generated foreign keys, update histories and search rows. Checks found zero duplicate coordination pairs, invalid update histories, missing current PartnerSearch rows and imported exclusions. The original request replayed with the same receipt. A different key for the committed source was rejected.

Preview took 1.730 seconds and Commit took 9.273 seconds. The interval from the first domain lock request to acknowledgement was 8.940 seconds. Recovery and reconciliation took 2.808 seconds.

The source SHA-256 remained `9f5fdf9cb76b83378813d590c9f5bb17bf7ef494ded90b60df5c2bfd15451531`. The approved v2 partner resolution SHA-256 remained `2f8f17891477fd659e76aa3dafe0751c09af55a847125415eca757e8060b6db9`. The file hashes for the other artifacts in the approved output directory also matched before and after verification.

## Automated checks

The Phase 9C.7 report records the broad verification and targeted receipt-only follow-up. Closure added two checks without rerunning the authoritative batch. [Integration and security review](phase9c7-homes-import-review.md#verification)

- The focused Preview integration test passed after updating its receipt lookup assertion to observe the exact-source `findOne` call. It confirmed the read-only repeatable-read snapshot, five-second statement timeout and unchanged row counts.
- A custom-format backup of a one-Home synthetic import restored into a second disposable database. The receipt, aggregate counts, completion audit, generated Home relationships and original binding matched the source database. HTTP receipt recovery on the differently named restore returned `RECEIPT_NOT_VERIFIED`. Backup took 0.648 seconds and restore took 1.408 seconds.

The private full-source test is opt-in. Set `CARDS_PREVIEW_AUTHORITATIVE_CASE=true` for the Homes integration suite with `CARDS_TEST_ENV_FILE` pointing to the verified disposable database configuration and the checksummed inputs in their approved private directory.

## Review items

Production execution requires separate authorization, a confirmed window and operators, target schema and configuration checks, logging privacy verification, a recoverable encrypted backup and a fresh production Preview. [Production import checklist](homes-partners-production-import-checklist.md)
