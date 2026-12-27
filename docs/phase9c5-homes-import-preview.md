# Phase 9C.5 — Homes and Partners import preview

> Historical record of the legacy workflow. Paths and settings below identify the earlier evidence. Use the [current production checklist](homes-partners-production-import-checklist.md) for the single-file importer.

**Status** · Complete. The implementation report and OpenAPI contract are accepted. [Phase 9C.6 Commit](phase9c6-homes-import-commit.md)

`POST /api/homes/import/preview` accepts the exact UTF-8 bytes of the approved geography-corrected source. Responses and errors use `Cache-Control: no-store`. A current account in the live canonical Administrator role must hold `IMPORT_HOMES`, `ADD_NEW_HOME`, `ADD_NEW_PARTNER` and `EDIT_PARTNER`. `IMPORT_HOMES` is an explicit opt-in in Roles and starts disabled. [API contract](api/openapi.json) · [Approved inputs and digests](phase9c4-homes-partner-resolution.md#authoritative-inputs)

## Configuration

| Deployment setting | Required value |
| --- | --- |
| `HOMES_IMPORT_ENABLED` | `true` during the approved preview window |
| `HOMES_IMPORT_RESOLUTION_FILE` | Server-readable private path to `homes-partner-resolutions.v2.json`. The file contains the SHA-256 of the source it approves. |
| `HOMES_IMPORT_RESOLUTION_SHA256` | Lowercase SHA-256 of the independently approved v2 resolution bytes. Phase 9C.7 added this pin. Use `2f8f17891477fd659e76aa3dafe0751c09af55a847125415eca757e8060b6db9` for the approved batch. |
| `HOMES_IMPORT_CONFIRMATION_KEY` | Dedicated 32 random bytes encoded as unpadded base64url. Use a different key from Users Import and all service authentication secrets. |
| `HOMES_IMPORT_DEPLOYMENT_ID` | Stable identifier for this deployment. It is combined with the configured database host, port and name for confirmation binding. |

Submit `houses_contacts_iof.geography-corrected.json` as `application/json` with optional `charset=utf-8`. The upload limits are 2 MiB, 1,000 records and 16 nested JSON container levels. Duplicate JSON keys, unknown source fields and invalid row schemas remain subject to the established checks. Compressed uploads are rejected. Authorization and actor/IP rate limits run before the body is parsed. The approved resolution file is read separately and bounded at 128 KiB.

## Review behavior

After upload, the request verifies live Administrator authority again. Business diagnostics use one PostgreSQL `REPEATABLE READ, READ ONLY` transaction with a five-second statement timeout. They check user 1, existing Homes including restricted names, geographic references and address length, and current partners and contacts including restricted matches. A committed receipt for the exact source bytes or a normalized name collision with an existing Home blocks confirmation. Legacy ObjectIds identify and link drafts within the upload.

HTTP 200 contains source counts and exclusions, masked contact occurrences, historical names and update dates, rendered postal addresses, partner decisions and coordination links, and field-level issues. Geography can resolve independently of a partner or other source blocker. A skipped geography step is explicit in the per-home checks. `databaseValidation` describes the checks performed on safely examinable rows. Source and approval-file issues still block confirmation regardless of database status. Proposal counts can include inspectable work from a blocked batch. If any error remains, the whole eligible population is ineligible for writing. Issue totals cover the full input.

Use `homeOffset`, `partnerOffset` and `issueOffset` for zero-based paging. Home and partner pages each contain up to 50 items. Blocking issues and warnings each use the same offset and are paged separately at 25 items. Submit the same exact source on each request. `X-Lang: ru` selects Russian issue explanations, with English as the default.

A clean, nonempty proposal receives an expiring confirmation with a 15-minute lifetime. The signed claims bind the actor, credential version, deployment and database identity, policy, exact upload SHA-256, and a canonical review digest. The digest covers the approval bytes, live authority, user 1, receipt and collision checks, selected geographic IDs and rendering attributes, partner evidence and decisions, the proposed records and all warnings. Paging and localization leave the digest unchanged. The response carries the digest inside the signed token and masks every contact value. Import request logging uses fixed route paths and sanitized errors. [Preview implementation](../server/controllers/preview-homes-import.js) · [Shared response schema](../shared/schemas/homes-import-preview.schema.ts)

The Phase 9C.5 deliverable is the preview API and its contract. The Commit and receipt routes are documented in the Phase 9C.6 report.

## Verification

- All 714 server unit tests, the shared TypeScript build, the frontend application type check and all seven OpenAPI tests passed. The generated OpenAPI contract covers 119 operations.
- All 62 tests in five disposable PostgreSQL integration suites passed. They cover the Homes preview, Users preview, live role grants, geography and partner identity resolution. The preview tests verify isolation, read-only mode, statement timeout, unchanged model row counts, signed review stability and redacted errors.
- The end-to-end preview used the exact authorized source and v2 resolution bytes with synthetic geographic references in disposable PostgreSQL. It evaluated 533 eligible homes from 537 source rows, resolved 533 addresses, proposed 305 partners and 401 deduplicated partner contacts, and produced 359 coordination links with zero blocking issues. A confirmation was available, and Homes, Partners and import receipts stayed empty after the request. The source and resolution checksums remained unchanged.
