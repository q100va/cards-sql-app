import { auditDiffSchema, auditPageSchema } from '../../../shared/dist/schemas/audit.schema.js';

const users = { event: 'import_completed', outcome: 'committed', entityType: 'users', recordCount: 2 };
const seniors = { ...users, entityType: 'seniors', policyVersion: 1, counts: { seniors: 2, mappings: 3 } };
const homes = { ...users, entityType: 'homes', policyVersion: 2, counts: {
  homes: 2, addresses: 2, homeContacts: 0, outdatedNames: 0, updateDates: 1, newPartners: 1,
  reusedPartners: 0, partnerContacts: 1, coordinations: 2, homeSearchRows: 2, partnerSearchRows: 1, exclusions: 0,
} };
const volunteers = { ...users, entityType: 'volunteers', policyVersion: 1, counts: {
  volunteers: 2, addresses: 1, contacts: 4, outdatedNames: 0, institutes: 1, coordinations: 2,
  subscriptions: 0, activeSearches: 2, restrictedSearches: 1, manualGeographies: 0,
  volunteerMappings: 2, instituteMappings: 1,
} };

function row(diff, action = 'create', model = 'import_receipts') {
  return { action, model, diff, entityId: null, actorUserId: 1, correlationId: null,
    ip: null, userAgent: null, createdAt: '2026-05-01T12:00:00.000Z' };
}

test('reads historical Users and detailed import events alongside ordinary changes and authentication', () => {
  const rows = [
    row(users), row(homes), row(seniors), row(volunteers),
    row({ event: 'sign_in', details: { method: 'password' } }, 'auth', 'session'),
    row({ after: { name: 'Synthetic' } }, 'create', 'region'),
    row({ changed: { name: ['First', 'Second'] } }, 'update', 'region'),
    row({ before: { name: 'Second' } }, 'delete', 'region'),
  ].map((item, i) => ({ ...item, id: String(i + 1) }));
  const parsed = auditPageSchema.parse({ rows, count: rows.length });
  expect(parsed.rows.map(item => item.diff)).toEqual(rows.map(item => item.diff));
});

test.each([
  { event: 'import_completed' },
  { event: 'import_completed', details: { token: 'synthetic' } },
  { ...users, event: 'import_started' }, { ...users, outcome: 'pending' },
  { ...users, entityType: 'partners' }, { ...users, entityType: 'seniors' },
  { ...users, recordCount: -1 }, { ...users, recordCount: 1.5 }, { ...users, recordCount: '2' },
  { ...seniors, policyVersion: 0 }, { ...seniors, policyVersion: 1.5 }, { ...seniors, policyVersion: undefined },
  { ...seniors, counts: homes.counts }, { ...seniors, recordCount: 1 },
  { ...homes, counts: { ...homes.counts, exclusions: -1 } },
  { ...volunteers, counts: { ...volunteers.counts, subscriptions: 0.1 } },
  { ...volunteers, counts: { ...volunteers.counts, sourceRow: 1 } },
  { ...users, credentials: [] }, { ...users, token: 'synthetic' }, { ...homes, requestDigest: 'synthetic' },
  { ...seniors, source: [] }, { ...volunteers, mappings: { volunteers: [], institutes: [] } },
].map(diff => [diff]))('rejects malformed or private import diff %#', diff => {
  expect(auditDiffSchema.safeParse(diff).success).toBe(false);
});

test.each([
  row(users, 'auth'), row(seniors, 'create', 'user'), row({ after: { token: 'synthetic' } }),
])('requires the original import action, model and summary format %#', item => {
  expect(auditPageSchema.safeParse({ rows: [{ ...item, id: 1 }], count: 1 }).success).toBe(false);
});
