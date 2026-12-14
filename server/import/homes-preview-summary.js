import { normalizePartnerName } from '../../shared/dist/import/homes-import-partners.js';
import { homesPreviewIssueMessage } from './homes-preview-messages.js';
import { digest } from './confirmation.js';

const homePageSize = 50;
const partnerPageSize = 50;
const issuePageSize = 25;
const skippedChecks = { countryId: 'skipped', region: 'skipped', district: 'skipped', locality: 'skipped', fullPostalAddress: 'skipped' };
const resolvedChecks = { countryId: 'resolved', region: 'resolved', district: 'resolved', locality: 'resolved', fullPostalAddress: 'resolved' };

function sourceReference({ row, homeName, legacyOid, slot }) {
  return { row, homeName: homeName ?? null, legacyOid: legacyOid ?? null, ...(slot && { slot }) };
}

function maskedContacts(contacts, occurrences) {
  return contacts.map(({ type }, index) => ({ type, masked: '••••', ...(occurrences && { field: occurrences[index] }) }));
}

function publicIssue(entry, language) {
  const { code, severity, existingPartnerIds = [], members = entry.row ? [entry] : [], ...detail } = entry;
  const slots = new Set(members.map(member => member.slot).filter(Boolean));
  const field = entry.field ?? (slots.size === 2 ? 'partnerIdentity' : slots.has(2) ? 'nameContact2' : slots.has(1) ? 'nameContact' : null);
  return {
    code, severity, field, members: members.map(sourceReference), memberCount: members.length,
    message: homesPreviewIssueMessage(code, field, language),
    existingPartnerIds: existingPartnerIds.slice(0, 25),
    ...(existingPartnerIds.length > 25 && { existingPartnerCount: existingPartnerIds.length }),
    ...(detail.existingHomeIds && { existingHomeIds: detail.existingHomeIds.slice(0, 25), candidateCount: detail.existingHomeIds.length }),
    ...(detail.candidates && { candidateCount: detail.candidateCount, geographicCandidates: detail.candidates.map(candidate => ({
      id: candidate.id, name: candidate.name, isRestricted: candidate.isRestricted, parentId: candidate.parentId ?? null,
    })) }),
    ...(detail.expectedHierarchy && { expectedHierarchy: detail.expectedHierarchy }),
    ...(detail.reason && { reason: detail.reason }),
    ...(detail.fields && { fields: detail.fields }),
    ...(detail.selectedSource && { selectedSource: sourceReference(detail.selectedSource) }),
    ...(Object.hasOwn(detail, 'requestedPartnerId') && { requestedPartnerId: detail.requestedPartnerId }),
    ...(detail.length !== undefined && { length: detail.length, limit: detail.limit }),
  };
}

function issueOrder(left, right) {
  return (left.members?.[0]?.row ?? left.row ?? 0) - (right.members?.[0]?.row ?? right.row ?? 0) ||
    left.code.localeCompare(right.code, 'en') ||
    (left.field ?? '').localeCompare(right.field ?? '', 'en');
}

function page(items, offset, limit) {
  return { items: items.slice(offset, offset + limit), info: { offset, total: items.length, limit } };
}

function relatedSourceIssues(issues) {
  const duplicates = new Map();
  for (const entry of issues) {
    const value = entry.code === 'HOMES_IMPORT.DUPLICATE_OBJECT_ID' ? entry.legacyOid :
      entry.code === 'HOMES_IMPORT.DUPLICATE_HOME_NAME' ? normalizePartnerName(entry.homeName) : null;
    if (!value) continue;
    const key = `${entry.code}:${value}`;
    if (!duplicates.has(key)) duplicates.set(key, []);
    duplicates.get(key).push(entry);
  }
  const membersByIssue = new Map();
  for (const members of duplicates.values()) for (const entry of members) membersByIssue.set(entry, members);
  return issues.map(entry => membersByIssue.has(entry) ? { ...entry, members: membersByIssue.get(entry) } : entry);
}

// Date.toJSON runs before the replacer. Pipeline arrays already carry stable
// ordering and include sequences where order is meaningful.
export function homesReviewedState(snapshot) {
  return digest(JSON.stringify(snapshot, (_key, value) => {
    if (value && Object.getPrototypeOf(value) === Object.prototype) {
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
    }
    return value;
  }));
}

export function buildHomesPreview({ summary, review }, geography, databaseIssues, query, language, confirmation) {
  const { source } = summary;
  const issues = [...relatedSourceIssues(source.blockingErrors), ...source.warnings, ...databaseIssues];
  const blocking = issues.filter(entry => entry.severity === 'error');
  const warning = issues.filter(entry => entry.severity === 'warning');
  const affectedRows = new Set(blocking.flatMap(entry => entry.members?.map(member => member.row) ?? (entry.row ? [entry.row] : [])));
  const fileBlocked = blocking.some(entry => entry.members ? !entry.members.length : !entry.row);
  const databaseFailed = databaseIssues.some(entry => entry.severity === 'error' &&
    !['HOMES_PARTNERS.INVALID_RESOLUTION_INPUT', 'HOMES_PARTNERS.RESOLUTION_SOURCE_MISMATCH',
      'HOMES_PARTNERS.NAME_CLASSIFICATION_STALE', 'HOMES_PARTNERS.OVERLAPPING_RESOLUTIONS'].includes(entry.code));
  const resolved = new Map(geography.resolved.map(entry => [entry.row, entry]));
  const unresolved = new Map(geography.unresolved.map(entry => [entry.row, entry]));
  const references = new Map(geography.renderingReferences.map(entry => [entry.legacyOid, entry]));
  const mappedHomes = new Map(review.homes.map(entry => [entry.legacyOid, entry]));
  const partnerPlans = new Map(review.partners.map(entry => [entry.key, entry]));
  const existingPartners = new Map(review.existingPartners.map(entry => [entry.id, entry]));

  const homes = page(review.rows, query.homeOffset, homePageSize);
  const partners = page(summary.proposals, query.partnerOffset, partnerPageSize);
  const errors = page(blocking.sort(issueOrder), query.issueOffset, issuePageSize);
  const warnings = page(warning.sort(issueOrder), query.issueOffset, issuePageSize);
  const issueCounts = new Map();
  for (const { code, severity } of issues) {
    const key = `${severity}:${code}`;
    if (!issueCounts.has(key)) issueCounts.set(key, { code, severity, count: 0 });
    issueCounts.get(key).count++;
  }

  const restrictedHomes = review.homes.filter(entry => entry.home.isRestricted).length;
  const approvedPartners = summary.proposals.filter(entry => !entry.needsReview);
  const reused = approvedPartners.filter(entry => entry.existingPartnerId !== null).length;
  const counts = { homes: review.homes.length, addresses: geography.resolved.length, homeContacts: 0, outdatedNames: 0, updateDates: 0,
    partners: approvedPartners.length, newPartners: approvedPartners.length - reused, reusedPartners: reused, partnerContacts: 0, coordinations: 0 };
  for (const home of review.homes) {
    counts.homeContacts += home.homeContacts.length;
    counts.outdatedNames += home.outdatedNames.length;
    counts.updateDates += home.updateDates.length;
  }
  for (const proposal of approvedPartners) {
    counts.partnerContacts += proposal.contactsToAddCount;
    counts.coordinations += proposal.homeLinks.length;
  }

  return {
    source: {
      sourceValid: source.sourceValid, totalRecords: source.totalRecords, eligibleRecords: source.eligibleRecords,
      validRecords: source.validRecords, invalidRecords: source.invalidRecords, exclusions: source.excluded.map(sourceReference),
      activeHomes: review.homes.length - restrictedHomes, restrictedHomes,
      unresolvedRecords: fileBlocked ? source.eligibleRecords : affectedRows.size,
      eligibleForWriteRecords: confirmation ? review.homes.length : 0,
      ineligibleForWriteRecords: confirmation ? 0 : source.eligibleRecords,
    },
    databaseValidation: !review.rows.length ? 'not_checked' : databaseFailed ? 'failed' : 'passed',
    geographicDraftsChecked: geography.resolved.length + geography.unresolved.length,
    partnerSlotsChecked: review.partnerChecked ? summary.sourceSlots : 0,
    counts,
    homes: homes.items.map(row => {
      const home = mappedHomes.get(row.legacyOid);
      const resolvedHome = resolved.get(row.row);
      const unresolvedHome = unresolved.get(row.row);
      const refs = references.get(row.legacyOid);
      return {
        source: sourceReference(row), isRestricted: home?.home.isRestricted ?? null,
        geography: {
          status: resolvedHome ? 'resolved' : unresolvedHome ? 'unresolved' : 'skipped',
          checks: resolvedHome ? resolvedChecks : unresolvedHome?.checks ?? skippedChecks,
          path: resolvedHome?.sourceGeography ?? unresolvedHome?.sourceGeography ?? null,
          references: refs ? { countryId: refs.countryId?.id ?? null, regionId: refs.region?.id ?? null,
            districtId: refs.district?.id ?? null, localityId: refs.locality?.id ?? null } : null,
          fullPostalAddress: resolvedHome?.address.fullPostalAddress ?? null,
          isRestricted: resolvedHome?.address.isRestricted ?? null,
        },
        contacts: maskedContacts(home?.homeContacts ?? [], review.homeContactOccurrences.get(row.legacyOid)),
        outdatedNames: home?.outdatedNames.map(entry => entry.officialName) ?? [],
        updateDates: home?.updateDates.map(({ date, isLatest }) => ({ date: date.toISOString(), isLatest })) ?? [],
        firstUpdate: home?.updateDates[0]?.date.toISOString() ?? null,
        lastUpdate: home?.updateDates.at(-1)?.date.toISOString() ?? null,
      };
    }),
    partners: partners.items.map(proposal => {
      const { key, existingPartnerId, decision, needsReview, members, homeLinks, selectedPositionSource } = proposal;
      const plan = partnerPlans.get(key);
      const details = plan?.newPartner ?? existingPartners.get(existingPartnerId);
      return {
        key, existingPartnerId, decision, needsReview, members: members.map(sourceReference), homeLinks,
        selectedPositionSource: selectedPositionSource ? sourceReference(selectedPositionSource) : null,
        position: details?.position ?? null, affiliation: details?.affiliation ?? null,
        contacts: maskedContacts(plan?.contactsToAdd ?? []),
      };
    }),
    blockingIssues: errors.items.map(entry => publicIssue(entry, language)), warnings: warnings.items.map(entry => publicIssue(entry, language)),
    issueTotals: [...issueCounts.values()].sort((left, right) => left.severity.localeCompare(right.severity, 'en') || left.code.localeCompare(right.code, 'en')),
    pagination: { homes: homes.info, partners: partners.info, blockingIssues: errors.info, warnings: warnings.info },
    eligibleForConfirmation: Boolean(confirmation), ...(confirmation && { confirmation }),
  };
}
