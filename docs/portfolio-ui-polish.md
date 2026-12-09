# Portfolio UI polish

## Translation audit

The audit compared the English and Russian dictionaries and checked literal references in Angular templates, TypeScript, shared validation contracts, and backend response codes. It also traced enum-backed labels and constructed keys for order and recipient statuses, order filters, occasions, reports and statistics, permission labels, import previews, and senior list updates.

- Order rows and cards now resolve all four API status keys under `ORDER.CARD.STATUS`. Order status, source, and occasion filter labels follow the selected language while their filter values and selected keys stay the same.
- The recipient `PRESENT` status has a translation in each dictionary. The order recipient list continues to display status badges only for exceptions.
- Corrected reversed English open and close occasion labels, the Russian Easter name, gender labels in both languages, the fourth-quarter key, and contact labels for WhatsApp and Telegram.
- Filled in missing location, card creation, history, report, filter, validation, and response-message labels. Localized the audit table, senior-change review, and placeholder page. Delete confirmations now translate the full message, including the recipient count where applicable.
- Default Zod messages use the localized invalid-value label. Backend errors without a recognized translation use the localized HTTP status message and retain their diagnostic context.

The dictionary consistency test checks identical key coverage, nonempty values, and matching interpolation parameters. It also checks the supported order, recipient, and occasion values, the 2022–2040 Easter date keys, report options, and import preview issue keys.

### Intentional language exceptions

- Names, addresses, comments, role names, and other stored record data retain their source spelling. Language picker names are displayed in their own language. Product names and identifiers such as Telegram, WhatsApp, IP, and audit event codes retain their established forms.
- Volunteer correspondence previews show the existing Russian message text prepared for sending. The surrounding controls use the selected UI language.
- Users Import translates its transport codes and source issue identifiers through the Data Import Center's own message mapping. Those raw identifiers do not require separate dictionary entries.

## Table action audit

| Table | Implemented actions retained | Hidden actions and availability |
| --- | --- | --- |
| Users | Open card, block, unblock, delete | Orders, subscribers, and volunteers were wired to empty handlers. Account restrictions and canonical Administrator protections still govern the mutation buttons. |
| Nursing Homes | Open card, block, unblock, delete | Seniors and coordinators were wired to empty handlers. |
| Seniors | Open card, block, unblock, delete | Users, volunteers, and orders were wired to empty handlers. |
| Partners | Open card, block, unblock, delete | Homes was wired to an empty handler. The existing dependency check still applies to blocking and deletion. |
| Volunteers | Open card, block, unblock, delete | Orders, cooperations, and seniors were wired to empty handlers. |
| Orders | Open card, confirm, cancel confirmation, mark expired or declined, delete, restore | Existing status and closed-occasion restrictions still disable the relevant actions. The separate row confirmation control remains gated by edit permission. |
| Occasions | Open or close, delete, create, view, check, and clear recipient lists | Existing status and recipient-count rules still disable incompatible operations. Viewing the recipient list follows its route permissions. |
| Recipients | Delete when authorized and eligible | Row send, row open orders, and bulk send were wired to empty handlers. The reviewer sees no row-menu trigger. |
| Countries, regions, districts, localities | Open card, navigate to authorized lists with the geographic filter, and remove or abolish a place with the applicable grant | Child geography links follow the current level. A single authorized delete reason remains available when only its corresponding grant is present. |
| Roles, audit, reports, statistics, and senior bulk review | Existing permission-gated role controls, audit filters and copy, report generation and export, and senior review actions | These tables do not use the shared owner row menu. Existing page and action guards continue to apply. |

A row-menu trigger appears only when it has an implemented action available to the current user. DemoReviewer can open permitted business cards and follow geographic and occasion navigation. The established reviewer grants provide no business mutation actions. The related-record links and recipient send flow remain unimplemented.

## Verification

- Compared 1,400 dictionary entries per language and inspected 1,093 literal translation references and 130 distinct backend message and permission-label codes. The dictionaries have matching keys, zero empty entries, and matching interpolation parameters.
- Passed 265 focused Angular tests, including both real dictionaries, reviewer menus, geographic navigation, validation messages, and role-lookup regressions.
- Built the optimized demo application locally. The initial bundle is 5,040,445 bytes. It exceeds the existing 2 MB warning threshold and fits within the approved 5.5 MB error budget. Angular also reported template typing and CommonJS warnings.
- Passed `git diff --check`. All verification used local source, build artifacts, or synthetic test data.

## Changed files

- Dictionaries in `public/i18n`, `en.json` and `ru.json`.
- Shared tables in `src/app/shared/table`, `table.component.ts`, `table.component.html`, `table.config.ts`, and `table.component.spec.ts`.
- Order and recipient views in `src/app/pages`, the Orders List and Recipients List component TypeScript, templates and specs, the two Orders List request specs, the Order Details permissions spec, and the Order Filters and Order Recipients templates.
- Reference data and occasions in `src/app/pages`, the Toponyms List component TypeScript, template and loading spec, plus the Toponym Details and Occasions List templates.
- Other localized UI in `src/app/pages`, the Audit Table template, In Progress component TypeScript and template, Reports component TypeScript, Create Role Dialog and Users List component TypeScript, Volunteers List component TypeScript and dialog configuration, Seniors Bulk Update template, and Senior Changes Table component TypeScript and template.
- Message and validation code in `src/app/services/message.service.ts` and `src/app/utils/zod-validator.ts`, their specs, and the new `src/app/testing/translation-consistency.spec.ts`.
