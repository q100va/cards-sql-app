import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { parseHomesImportSource } from '../../shared/dist/schemas/homes-import.schema.js';

const hierarchyFields = ['region', 'district', 'locality'];
const fields = [...hierarchyFields, 'postalAddressPart'];
const oidPattern = /^[\da-f]{24}$/iu;
const knownMalformedDistrict = /^а(?:[-–—]курорта)?\s+\S.*\s(?:городской округ город(?:-курорт)?|муниципальное образование город)$/iu;

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function check(condition, code) {
  if (!condition) throw Error(code);
}

function objectId(row) {
  const id = row?._id?.$oid;
  check(typeof id === 'string' && oidPattern.test(id), 'INVALID_SOURCE_OBJECT_ID');
  return id.toLowerCase();
}

function sourceIndex(rows) {
  const index = new Map();
  for (const row of rows) {
    const id = objectId(row);
    check(!index.has(id), 'DUPLICATE_SOURCE_OBJECT_ID');
    index.set(id, row);
  }
  return index;
}

export function prepareHomeGeographyApproval(source, proposal, digests) {
  const index = sourceIndex(source);
  check([1, 2].includes(proposal?.version) && proposal.sourceSha256 === digests.sourceSha256 &&
    proposal.approvalStatus === 'pending_owner_review' && Array.isArray(proposal.homes), 'PROPOSAL_INVALID');
  const entries = [];
  const seen = new Set();
  for (const home of proposal.homes) {
    const proposed = home.proposedCanonical;
    if (!proposed) continue;
    const raw = index.get(home.legacyOid);
    check(raw?.homeName === home.homeName && !seen.has(home.legacyOid) && proposed.countryId === 143 &&
      raw.countryId === proposed.countryId && !knownMalformedDistrict.test(proposed.district?.name ?? '') &&
      home.candidates?.some(candidate => candidate.eligible === true && hierarchyFields.every(field =>
        isDeepStrictEqual(candidate[field], proposed[field])) &&
        candidate.evidence?.localityParentDistrictId === proposed.district.id &&
        candidate.evidence?.districtParentRegionId === proposed.region.id &&
        (!Object.hasOwn(proposed, 'postalAddressPart') || (proposal.version === 2 &&
          candidate.evidence?.withinPostalColumnLimit === true &&
          candidate.evidence.postalAddressPart === proposed.postalAddressPart))), 'PROPOSAL_INVALID');
    seen.add(home.legacyOid);
    const changes = [];
    for (const field of fields) {
      if (field === 'postalAddressPart' && !Object.hasOwn(proposed, field)) continue;
      const before = raw[field];
      const after = field === 'postalAddressPart' ? proposed[field] : proposed[field]?.name;
      check(Object.hasOwn(raw, field) && (typeof before === 'string' || (field === 'postalAddressPart' && before === null)) &&
        before === home.original?.[field] && typeof after === 'string' &&
        after.trim().length > 0, 'PROPOSAL_ORIGINAL_MISMATCH');
      if (before !== after) changes.push({ field, before, after });
    }
    check(changes.length > 0, 'PROPOSAL_NO_CHANGES');
    entries.push({ legacyOid: home.legacyOid, homeName: home.homeName, changes,
      ...(proposal.version === 2 && { references: { regionId: proposed.region.id,
        districtId: proposed.district.id, localityId: proposed.locality.id }, review: home.finalReview }) });
  }
  const position = new Map([...index.keys()].map((id, index) => [id, index]));
  entries.sort((a, b) => position.get(a.legacyOid) - position.get(b.legacyOid));
  return { version: proposal.version, approvalStatus: 'pending_owner_approval', ...digests, entries };
}

function partnerKey({ legacyOid, slot }) {
  check(typeof legacyOid === 'string' && oidPattern.test(legacyOid) && [1, 2].includes(slot), 'PARTNER_APPROVAL_INVALID');
  return `${legacyOid.toLowerCase()}/${slot}`;
}

function verifyPartnerApprovals(partners, sourceSha256, parsed) {
  check(partners?.version === 1 && partners.sourceSha256 === sourceSha256 && Array.isArray(partners.identityGroups) &&
    Array.isArray(partners.nameClassifications), 'PARTNER_APPROVAL_INVALID');
  const covered = new Set();
  const groups = new Set(parsed.diagnostics.partnerIdentityConflicts.filter(group => group.reason === 'incomplete_name')
    .map(group => group.members.map(partnerKey).sort().join('|')));
  for (const group of partners.identityGroups) {
    check(Array.isArray(group.members) && group.members.length >= 2, 'PARTNER_APPROVAL_INVALID');
    const keys = group.members.map(partnerKey).sort();
    check(groups.delete(keys.join('|')), 'PARTNER_IDENTITY_EVIDENCE_CHANGED');
    for (const key of keys) {
      check(!covered.has(key), 'PARTNER_APPROVAL_INVALID');
      covered.add(key);
    }
  }
  const nameIssues = new Set(parsed.summary.blockingErrors.filter(issue => issue.code === 'HOMES_IMPORT.AMBIGUOUS_PARTNER_NAME')
    .map(partnerKey));
  for (const item of partners.nameClassifications) {
    check(item.secondComponent === 'lastName' && nameIssues.delete(partnerKey(item)), 'PARTNER_NAME_EVIDENCE_CHANGED');
  }
  check(groups.size === 0 && nameIssues.size === 0, 'PARTNER_APPROVAL_INCOMPLETE');
  return { identityGroups: partners.identityGroups.length, identityMembers: covered.size,
    nameClassifications: partners.nameClassifications.length };
}

export function validateHomePartnerApprovals(sourceBytes, partners) {
  return verifyPartnerApprovals(partners, sha256(sourceBytes), parseHomesImportSource(sourceBytes));
}

export function applyApprovedHomeGeography({ sourceBytes, source, expectedPlan, approval, partners }) {
  check(approval?.approvalStatus === 'approved' && approval.version === expectedPlan.version && Array.isArray(approval.entries) &&
    approval.entries.length > 0 && ['sourceSha256', 'proposalSha256', 'partnerApprovalsSha256'].every(field =>
      approval[field] === expectedPlan[field]), 'OWNER_APPROVAL_REQUIRED');
  check(sha256(sourceBytes) === expectedPlan.sourceSha256 &&
    isDeepStrictEqual(JSON.parse(sourceBytes.toString('utf8')), source), 'SOURCE_DIGEST_MISMATCH');
  const incoming = new Map(expectedPlan.entries.map(entry => [entry.legacyOid, entry]));
  const approved = new Map();
  for (const entry of approval.entries) {
    const expected = incoming.get(entry.legacyOid);
    check(expected && entry.homeName === expected.homeName && !approved.has(entry.legacyOid) &&
      Array.isArray(entry.changes) && entry.changes.length, 'APPROVED_ENTRY_INVALID');
    const changes = new Map();
    for (const change of entry.changes) {
      check(!changes.has(change.field) && expected.changes.some(item => isDeepStrictEqual(item, change)), 'APPROVED_FIELD_INVALID');
      changes.set(change.field, change);
    }
    approved.set(entry.legacyOid, changes);
  }

  const report = [];
  const after = source.map(row => {
    const legacyOid = objectId(row);
    const changes = approved.get(legacyOid);
    if (!changes) return row;
    const corrected = { ...row };
    for (const field of fields) {
      const change = changes.get(field);
      if (!change) continue;
      check(Object.hasOwn(row, field) && row[field] === change.before, 'SOURCE_ORIGINAL_MISMATCH');
      corrected[field] = change.after;
      report.push({ legacyOid, homeName: row.homeName, ...change });
    }
    return corrected;
  });

  const correctedBytes = Buffer.from(JSON.stringify(after, null, 2) + '\n');
  const roundTrip = JSON.parse(correctedBytes.toString('utf8'));
  for (const [index, row] of source.entries()) {
    const allowed = approved.get(objectId(row)) ?? new Map();
    const result = roundTrip[index];
    const keys = Object.keys(result);
    check(Object.keys(row).every((key, position) => keys[position] === key) &&
      Object.keys(row).length === keys.length && Object.entries(row).every(([key, value]) =>
        isDeepStrictEqual(result[key], allowed.has(key) ? allowed.get(key).after : value)), 'UNAPPROVED_SOURCE_CHANGE');
  }

  const beforeValidation = parseHomesImportSource(sourceBytes);
  const afterValidation = parseHomesImportSource(correctedBytes);
  check(isDeepStrictEqual(beforeValidation.summary, afterValidation.summary) &&
    isDeepStrictEqual(beforeValidation.diagnostics.partnerIdentityConflicts, afterValidation.diagnostics.partnerIdentityConflicts) &&
    isDeepStrictEqual(beforeValidation.diagnostics.geographicDrafts.map(draft => {
      const address = { ...draft.address };
      for (const [field, change] of approved.get(draft.legacyOid) ?? []) address[field] = change.after;
      return { ...draft, address };
    }), afterValidation.diagnostics.geographicDrafts), 'CORRECTED_SOURCE_VALIDATION_CHANGED');
  const sourceSha256 = sha256(correctedBytes);
  const evidence = verifyPartnerApprovals(partners, expectedPlan.sourceSha256, beforeValidation);
  const rebound = { ...partners, sourceSha256 };
  verifyPartnerApprovals(rebound, sourceSha256, afterValidation);
  return { correctedBytes, rebound, fieldChanges: report, sourceSha256, evidence, homesChanged: approved.size };
}
