# Phase 9A.9 — Password management UI polish

## UI changes

- My Profile groups identity fields in a compact Material card and places Security in a separate card. The field labels and values use distinct typography. Full name is labeled “Full name” in English and “ФИО” in Russian. The page uses the available name components from the existing session contract.
- The shared password form uses Material form fields, localized policy guidance, and per-field eye controls with accessible labels and pressed states. Material error styling covers validation and server feedback. Voluntary Cancel clears credentials and visibility state, closes the form, and returns focus to the Change password action. While a write is pending or its outcome is uncertain, the form keeps the existing recovery path available and disables Cancel.
- Mandatory password change reuses the sign-in postcard artwork and centered card layout. The card can expand within the viewport on narrow screens. The shared form provides the same field controls and guidance, with language switching and sign-out below it.
- The administrator dialog groups the temporary value in a labeled, bordered field. The confirmation uses a neutral secondary Cancel button and spaced, wrapping actions. Masking, reveal, copy and cleanup continue to use the established dialog state.

The routes remain lazy-loaded and the account menu link stays in its existing location. This phase changes Angular presentation and voluntary cancellation. Password validation, normalization, credential APIs, authorization and session invalidation follow the existing contracts.

## Initial UI polish verification

Verification uses synthetic fixtures on localhost. Cypress browser runs use stubbed APIs and disable screenshots and video. The production initial bundle is measured from the emitted styles, scripts and module preloads referenced by the production entry point. The approved error budget is 5,500,000 bytes and the warning threshold is 2,000,000 bytes.

| Check | Result |
| --- | --- |
| Focused Angular password, profile, sign-in and routing tests | 52 passed |
| Full Angular suite | 754 passed |
| Cypress password-management stub browser spec | 3 passed, including mandatory change at 375 × 667 |
| Cypress safety suite | 208 passed |
| TypeScript | Shared, app and spec configurations passed with `--noEmit` |
| Production build | Passed. The existing 2 MB initial-bundle warning still applies |
| Git whitespace check | Passed for tracked changes and new Phase 9A.9 files |

The stub scenarios verify voluntary cancellation without a password request, normalized password submission, recovery after an invalid current password, return to sign-in after successful voluntary and mandatory changes, and explicit administrator reveal and dialog cleanup. Angular tests also cover the reset dialog clipboard action and error handling.

The production initial bundle is **5,006,452 bytes**, up **701 bytes** from Phase 9A.8 (5,005,751 bytes). It leaves **493,548 bytes** under the approved 5.5 MB error budget. The production output includes separate lazy chunks for My Profile, mandatory password change, and the reset dialog.

## Manual verification fixes

- The Material button template reference resolved to the Material component instance. Typing the query as an `ElementRef` did not change the runtime query result, so its `nativeElement` was undefined. My Profile now explicitly reads the DOM element and restores focus after rendering if the button remains connected. Angular cancels the pending render callback with the profile's lifecycle. Cancelling clears inputs, visibility and errors before closing, including after an expected incorrect-current-password response.
- The shared submit button previously checked request and recovery state alone. It now also reflects reactive form validity in voluntary and mandatory mode. The current field uses the shared exact-value schema, while new-password normalization and normalized confirmation matching continue to use the existing rules. The submit handler still checks validity before sending a request. Incorrect current passwords continue to receive HTTP 422 from the API.
- User Details previously evaluated password reset authority independently of the owner card's mode. Reset now also requires the existing edit-mode signal on an existing-user card. The self-account link to My Profile retains its existing behavior. Password reset remains a separate action from saving user details.

The updated stub browser scenarios passed all three workflows, including focus restoration and clean reopening after HTTP 422, mandatory submission at 375 × 667, and password reset from edit mode with initial masking. The live Cypress scenarios were updated to enter edit mode before reset. Verification used the stub suite only.

| Check | Result |
| --- | --- |
| Focused Angular suite | 57 passed |
| Full Angular suite | 758 passed |
| Cypress password-management stub browser suite | 3 passed |
| Cypress safety suite | 208 passed |
| TypeScript | Shared, app and spec configurations passed with `--noEmit` |
| Production build | Passed |
| Git whitespace check | Passed for tracked changes and updated untracked files |

The new production initial bundle is **5,006,514 bytes**, up **62 bytes** from the initial Phase 9A.9 build and **763 bytes** from Phase 9A.8. It leaves **493,486 bytes** under the unchanged 5.5 MB error budget. The 2 MB warning still applies, and the three password-management screens retain their separate lazy chunks.
