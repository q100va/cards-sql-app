import { buildHomesPreview, homesReviewedState } from '../../import/homes-preview-summary.js';
import { homesImportPreviewResponseSchema } from '../../../shared/dist/schemas/homes-import-preview.schema.js';

const ref = (row, homeName = `Home ${row}`) => ({ row, homeName, legacyOid: row.toString(16).padStart(24, '0') });
const emptyGeography = { resolved: [], unresolved: [], renderingReferences: [] };
const query = { homeOffset: 0, partnerOffset: 0, issueOffset: 0 };

test('canonicalizes object ordering and binds the exact approvals, records, and warnings', () => {
  const state = { resolutionSha256: 'a', plan: { home: 1, dates: [new Date(0), new Date(1)] }, warnings: [{ code: 'CODE', row: 1 }] };
  expect(homesReviewedState(state)).toBe(homesReviewedState({ warnings: [{ row: 1, code: 'CODE' }],
    plan: { dates: [new Date(0), new Date(1)], home: 1 }, resolutionSha256: 'a' }));
  expect(homesReviewedState({ ...state, warnings: [] })).not.toBe(homesReviewedState(state));
  expect(homesReviewedState({ ...state, resolutionSha256: 'b' })).not.toBe(homesReviewedState(state));
  expect(homesReviewedState({ ...state, plan: { home: 1, dates: [...state.plan.dates].reverse() } })).not.toBe(homesReviewedState(state));
});

test('paginates issue details without losing totals, cross-row references, or localization', () => {
  const rows = [ref(1, 'Home'), ref(2, ' HOME ')];
  const blockingErrors = rows.map(row => ({ ...row, code: 'HOMES_IMPORT.DUPLICATE_HOME_NAME', field: 'homeName', severity: 'error' }));
  const result = {
    summary: { source: { sourceValid: false, totalRecords: 2, eligibleRecords: 2, validRecords: 0, invalidRecords: 2,
      excluded: [], blockingErrors, warnings: Array.from({ length: 30 }, (_, index) => ({ ...rows[1],
        code: 'HOMES_IMPORT.EPOCH_SENTINEL', field: `datesOfUpdates.${index}`, severity: 'warning' })) }, sourceSlots: 0, proposals: [] },
    review: { rows, homes: [], partners: [], existingPartners: [], homeContactOccurrences: new Map() },
  };
  const initial = buildHomesPreview(result, emptyGeography, [], query, 'en');
  expect(initial.blockingIssues[0].members).toEqual(rows);
  expect(initial.pagination.warnings).toEqual({ offset: 0, total: 30, limit: 25 });
  const later = buildHomesPreview(result, emptyGeography, [], { ...query, issueOffset: 25 }, 'ru');
  expect(later.blockingIssues).toEqual([]);
  expect(later.source.ineligibleForWriteRecords).toBe(2);
  expect(later.warnings).toHaveLength(5);
  expect(later.warnings[0].message).toMatch(/эпохи/);
  expect(later.issueTotals).toEqual(initial.issueTotals);
  expect(later.eligibleForConfirmation).toBe(false);
  expect(homesImportPreviewResponseSchema.safeParse({ data: later }).success).toBe(true);
});

test('uses PostgreSQL character counts for formatted postal addresses in the shared response', () => {
  const address = homesImportPreviewResponseSchema.shape.data.shape.homes.element.shape.geography.shape.fullPostalAddress;
  expect(address.safeParse('𐐀'.repeat(255)).success).toBe(true);
  expect(address.safeParse('𐐀'.repeat(256)).success).toBe(false);
});
