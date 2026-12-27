import { parseHomesImportPackage, prepareHomesPartnerResolutionSource } from '../../shared/dist/schemas/homes-import.schema.js';
import { importContactKey, normalizeImportContact, partnerContactFields } from '../../shared/dist/import/homes-import-contacts.js';
import { normalizePartnerName } from '../../shared/dist/import/homes-import-partners.js';
import { existingPartnerKey, partnerPairKey, readHomePartnerResolutions, sourceSlotKey } from './home-partner-resolutions.js';

const nameFields = ['firstName', 'lastName', 'patronymic'];
const contactTypes = new Set(Object.values(partnerContactFields));
const ambiguousIdentity = 'HOMES_IMPORT.AMBIGUOUS_PARTNER_IDENTITY';
const ambiguousName = 'HOMES_IMPORT.AMBIGUOUS_PARTNER_NAME';
const maxCataloguePartners = 10_000;
const maxCatalogueContacts = 50_000;
const maxIdentityComparisons = 100_000;
const initial = /^\p{L}\.$/u;
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const fold = name => name?.replaceAll('ё', 'е').replace(/[‐‑]/gu, '-').replaceAll('’', "'");

function componentMatch(left, right) {
  if (!left || !right) return 'missing';
  if (left === right) return 'exact';
  if (fold(left) === fold(right)) return 'variant';
  if ((initial.test(left) || initial.test(right)) && [...fold(left)][0] === [...fold(right)][0]) return 'initial';
  return 'conflict';
}

function compareNames(left, right) {
  const first = componentMatch(left.firstName, right.firstName);
  const last = componentMatch(left.lastName, right.lastName);
  const middle = componentMatch(left.patronymic, right.patronymic);
  const compatible = first !== 'conflict' && last !== 'conflict' && middle !== 'conflict';
  const strong = first === 'exact' && last === 'exact' && !initial.test(left.firstName) && !initial.test(left.lastName) &&
    (middle === 'exact' || middle === 'missing');
  const relevant = first !== 'conflict' && ((last !== 'conflict' && last !== 'missing') ||
    (middle !== 'conflict' && middle !== 'missing') ||
    (!left.lastName && !right.lastName && compatible));
  return { compatible, strong, relevant };
}

function normalizedContact({ type, content, isRestricted }, institutional) {
  if (!contactTypes.has(type) || typeof content !== 'string') return null;
  const normalized = normalizeImportContact(type, content);
  const key = importContactKey(type, normalized.content ?? content.trim().normalize('NFC'));
  return {
    typedKey: `${type}/${key}`,
    identityKey: normalized.content && type !== 'website' && type !== 'otherContact' && !institutional.has(key) ? key : null,
    restricted: isRestricted !== false,
    value: { type, content, isRestricted: false },
  };
}

function node(key, partner, rawContacts, institutional, source) {
  const names = Object.fromEntries(nameFields.map(field => [field, partner[field] ? normalizePartnerName(partner[field]) : null]));
  const contacts = rawContacts.map(contact => normalizedContact(contact, institutional)).filter(Boolean);
  return { key, source, partner, names, contacts,
    keys: new Set(contacts.map(contact => contact.identityKey).filter(Boolean)),
    activeKeys: new Set(contacts.filter(contact => !contact.restricted).map(contact => contact.identityKey).filter(Boolean)) };
}

function indexValue(index, key, value) {
  if (!key) return;
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(value);
}

function pairCandidates(sources, all, spendComparison) {
  const names = new Map();
  const initials = new Map();
  const contacts = new Map();
  for (const target of all.values()) {
    const name = fold(target.names.firstName);
    indexValue(names, name, target);
    indexValue(initials, name && [...name][0], target);
    for (const key of target.keys) indexValue(contacts, key, target);
  }
  const sharedKeys = new Set();
  for (const [key, list] of contacts) {
    const sourceOwners = list.filter(target => target.source);
    for (let left = 0; left < sourceOwners.length && !sharedKeys.has(key); left++) {
      for (let right = left + 1; right < sourceOwners.length; right++) {
        if (!spendComparison()) return null;
        if (!compareNames(sourceOwners[left].names, sourceOwners[right].names).compatible) {
          sharedKeys.add(key);
          break;
        }
      }
    }
  }
  const pairs = new Map();
  for (const left of sources) {
    const name = fold(left.names.firstName);
    const first = name && [...name][0];
    const candidates = new Set([
      ...(names.get(name) ?? []), ...(initial.test(name) ? initials.get(first) ?? [] : names.get(`${first}.`) ?? []),
      ...[...left.keys].flatMap(key => contacts.get(key) ?? []),
    ]);
    for (const right of candidates) {
      if (right === left) continue;
      if (!spendComparison()) return null;
      pairs.set(partnerPairKey(left.key, right.key), [left, right]);
    }
  }
  return { pairs, sharedKeys };
}

function hasSameContact(left, right) {
  return [...left.keys].some(key => right.keys.has(key));
}

function strongMatch(left, right, names, sharedKeys) {
  return names.strong && [...left.activeKeys].some(key => right.activeKeys.has(key) && !sharedKeys.has(key));
}

function sourceOrder(left, right) {
  return Number(left.partner.dateOfStart) - Number(right.partner.dateOfStart) || order(left.key, right.key);
}

function completeness(source) {
  return nameFields.reduce((total, field) => {
    const value = source.names[field];
    return total + (value ? (initial.test(value) ? 1 : 2) : 0);
  }, 0);
}

function positionKey(partner) {
  return JSON.stringify([normalizePartnerName(partner.position ?? ''), partner.affiliation]);
}

function issue(code, nodes = [], severity = 'error', details = {}) {
  const members = nodes.filter(entry => entry.source).sort((a, b) => order(a.key, b.key))
    .flatMap(entry => entry.sourceRefs ?? [entry.source]);
  const existingPartnerIds = [...new Set(nodes.filter(entry => !entry.source).map(entry => entry.partner.id))].sort((a, b) => a - b);
  return { code: `HOMES_PARTNERS.${code}`, severity, members, existingPartnerIds, ...details };
}

function buildPartnerProposal(members, existing, reviewed, issues) {
  const byStart = [...members].sort(sourceOrder);
  const first = byStart[0];
  const homes = new Map();
  const incoming = new Map();
  for (const member of byStart) {
    for (const { legacyOid, slot } of member.sourceRefs ?? [member.source]) {
      if (!homes.has(legacyOid)) homes.set(legacyOid, []);
      if (slot) homes.get(legacyOid).push(slot);
    }
    for (const contact of member.contacts) if (!incoming.has(contact.typedKey)) incoming.set(contact.typedKey, contact.value);
  }
  for (const [legacyOid, slots] of homes) {
    if (slots.length > 1) issues.push(issue('DUPLICATE_HOME_SLOTS', members.filter(entry => entry.source.legacyOid === legacyOid), 'warning'));
  }
  const homeLinks = [...homes].sort(([left], [right]) => order(left, right))
    .map(([legacyOid, slots]) => ({ legacyOid, slots: slots.sort((a, b) => a - b) }));
  let newPartner = null;
  const selectedPositionSource = existing ? null : first.source;
  if (existing) {
    const differing = ['firstName', 'lastName', 'patronymic', 'position', 'affiliation', 'dateOfStart'].filter(field => {
      const comparable = value => value instanceof Date ? Number(value) : typeof value === 'string' ? normalizePartnerName(value) : value;
      return members.some(member => comparable(member.partner[field]) !== comparable(existing.partner[field]));
    });
    if (differing.length) issues.push(issue('EXISTING_FIELDS_RETAINED', [...members, existing], 'warning', { fields: differing }));
    const active = new Set(existing.contacts.filter(contact => !contact.restricted).map(contact => contact.typedKey));
    const restricted = new Set(existing.contacts.filter(contact => contact.restricted).map(contact => contact.typedKey));
    const restrictedOnly = members.filter(member => member.contacts.some(contact =>
      !active.has(contact.typedKey) && restricted.has(contact.typedKey)));
    if (restrictedOnly.length) issues.push(issue('RESTRICTED_CONTACT', [...restrictedOnly, existing]));
    for (const key of [...active, ...restricted]) incoming.delete(key);
  } else {
    const [display] = [...members].sort((a, b) => completeness(b) - completeness(a) || sourceOrder(a, b));
    newPartner = { ...display.partner, dateOfStart: first.partner.dateOfStart, position: first.partner.position, affiliation: first.partner.affiliation };
    if (members.some(member => positionKey(member.partner) !== positionKey(first.partner))) {
      issues.push(issue('POSITION_CONFLICT', members, 'warning', { selectedSource: selectedPositionSource }));
    }
  }
  const key = existing ? existing.key : members[0].key;
  const decision = reviewed ? 'reviewed' : (existing || members.length > 1 ? 'automatic' : 'new');
  const contactsToAdd = [...incoming].sort(([left], [right]) => order(left, right)).map(([, value]) => value);
  const proposal = { key, existingPartnerId: existing?.partner.id ?? null, decision, homeLinks, selectedPositionSource,
    members: members.map(member => member.source), contactsToAddCount: contactsToAdd.length };
  return { proposal, plan: { key, existingPartnerId: proposal.existingPartnerId, newPartner, homeLinks, contactsToAdd } };
}

async function readCatalogue(institutional, transaction, referenceModels) {
  const { Partner, PartnerContact } = referenceModels ?? await import('../models/index.js');
  // Include restricted owners and contacts in the same snapshot as the rest of Preview.
  const partners = await Partner.findAll({ attributes: ['id', ...nameFields, 'position', 'affiliation', 'dateOfStart', 'isRestricted'],
    order: [['id', 'ASC']], limit: maxCataloguePartners + 1, raw: true, transaction });
  if (partners.length > maxCataloguePartners) return null;
  const contacts = await PartnerContact.findAll({ attributes: ['id', 'partnerId', 'type', 'content', 'isRestricted'],
    order: [['id', 'ASC']], limit: maxCatalogueContacts + 1, raw: true, transaction });
  if (contacts.length > maxCatalogueContacts) return null;
  const byPartner = new Map();
  for (const contact of contacts) indexValue(byPartner, contact.partnerId, contact);
  return partners.map(partner => node(existingPartnerKey(partner.id), partner, byPartner.get(partner.id) ?? [], institutional));
}

function catalogueEvidence(existing, reviewedKeys) {
  return existing.filter(entry => reviewedKeys.has(entry.key)).map(({ partner, contacts }) => ({
    ...partner, contacts: contacts.map(({ typedKey, restricted }) => ({ typedKey, restricted }))
      .sort((a, b) => order(a.typedKey, b.typedKey) || Number(a.restricted) - Number(b.restricted)),
  }));
}

export async function resolvePreparedHomePartners(bytes, { transaction, referenceModels } = {}) {
  if (!transaction) throw new TypeError('Home partner resolution requires a transaction.');
  const parsed = parseHomesImportPackage(bytes);
  const { homes, partners, relationships, separations } = parsed;
  const { sourceRows: rows, institutionalContactKeys, homeContactOccurrences } = parsed.partnerResolution;
  const issues = [];
  const institutional = new Set(institutionalContactKeys);
  const rowsById = new Map(rows.filter(row => row.legacyOid).map(row => [row.legacyOid, row]));
  const partnersById = new Map();
  const links = new Map();
  for (const partner of partners) {
    if (partnersById.has(partner.id)) issues.push(issue('DUPLICATE_PARTNER_ID', [], 'error', { field: 'partners' }));
    partnersById.set(partner.id, partner);
  }
  for (const { homeId, partnerId } of relationships) {
    const source = rowsById.get(homeId);
    if (!source || !partnersById.has(partnerId)) {
      issues.push(issue('INVALID_RELATIONSHIP', source ? [{ source }] : [], 'error', { field: 'relationships' }));
      continue;
    }
    if (!links.has(partnerId)) links.set(partnerId, new Map());
    const byHome = links.get(partnerId);
    if (byHome.has(homeId)) issues.push(issue('INVALID_RELATIONSHIP', [{ source }], 'error', { field: 'relationships' }));
    byHome.set(homeId, source);
  }

  const sources = [];
  const reuse = new Map();
  const reused = new Set();
  for (const { id, partner, contacts, existingPartnerId } of partnersById.values()) {
    const refs = [...(links.get(id)?.values() ?? [])].sort((a, b) => a.row - b.row);
    if (!refs.length) {
      issues.push(issue('PARTNER_WITHOUT_HOMES', [], 'error', { field: 'relationships' }));
      continue;
    }
    const entry = node(id, partner, contacts, institutional, refs[0]);
    entry.sourceRefs = refs;
    sources.push(entry);
    if (existingPartnerId === undefined) continue;
    const target = existingPartnerKey(existingPartnerId);
    if (reused.has(target)) issues.push(issue('DUPLICATE_REUSE', [entry], 'error', { requestedPartnerId: existingPartnerId }));
    reused.add(target);
    reuse.set(id, target);
  }

  const existing = sources.length ? await readCatalogue(institutional, transaction, referenceModels) : [];
  const reviewedKeys = new Set(reused);
  let results = [];
  if (existing === null) {
    issues.push(issue('WORKLOAD_LIMIT'));
  } else {
    const all = new Map([...sources, ...existing].map(entry => [entry.key, entry]));
    const distinct = new Set();
    const identity = key => reuse.get(key) ?? key;
    for (const { partnerId, from } of separations) {
      const other = 'partnerId' in from ? from.partnerId : existingPartnerKey(from.existingPartnerId);
      const left = all.get(partnerId);
      const right = all.get(other);
      const key = partnerPairKey(identity(partnerId), identity(other));
      if (!left?.source || !right || identity(partnerId) === identity(other) || distinct.has(key) ||
          (!right.source && (right.partner.isRestricted !== false ||
            (!hasSameContact(left, right) && !compareNames(left.names, right.names).relevant)))) {
        issues.push(issue('DISTINCT_DECISION_STALE', [left, right].filter(Boolean), 'error', { field: 'separations' }));
        continue;
      }
      distinct.add(key);
      if (!right.source) reviewedKeys.add(other);
      issues.push(issue('REVIEWED_IDENTITIES_KEPT_SEPARATE', [left, right], 'warning', { field: 'separations' }));
    }
    let remaining = maxIdentityComparisons;
    const candidates = pairCandidates(sources, all, () => remaining-- > 0);
    if (!candidates) {
      issues.push(issue('WORKLOAD_LIMIT'));
    } else {
      for (const [left, right] of candidates.pairs.values()) {
        const names = compareNames(left.names, right.names);
        const sharedContact = hasSameContact(left, right);
        if ((!names.relevant && !sharedContact) || identity(left.key) === identity(right.key)) continue;
        const target = !right.source ? right : !left.source ? left : null;
        if (target) {
          reviewedKeys.add(target.key);
          const source = target === right ? left : right;
          const restricted = [...source.keys].some(key => target.keys.has(key) && !target.activeKeys.has(key));
          if (target.partner.isRestricted !== false || restricted) {
            issues.push(issue(restricted ? 'RESTRICTED_CONTACT' : 'RESTRICTED_PARTNER', [left, right]));
            continue;
          }
        }
        if (distinct.has(partnerPairKey(identity(left.key), identity(right.key)))) continue;
        if (!target && sharedContact && !names.compatible && !names.relevant) {
          issues.push(issue('SHARED_CONTACT_SEPARATE_NAMES', [left, right], 'warning'));
        } else {
          issues.push(issue(sharedContact ? 'IDENTITY_REVIEW_REQUIRED' : 'NAME_WITHOUT_CONTACT', [left, right]));
        }
      }
      results = sources.flatMap(source => {
        const targetKey = reuse.get(source.key);
        const target = all.get(targetKey);
        if (targetKey && !target) {
          issues.push(issue('RESOLUTION_TARGET_MISSING', [source], 'error', {
            requestedPartnerId: partnersById.get(source.key).existingPartnerId,
          }));
          return [];
        }
        if (target) {
          const names = compareNames(source.names, target.names);
          if (target.partner.isRestricted !== false) {
            issues.push(issue('RESTRICTED_PARTNER', [source, target]));
            return [];
          }
          if (!names.compatible || (!names.relevant && !hasSameContact(source, target))) {
            issues.push(issue('REVIEWED_NAME_CONFLICT', [source, target]));
            return [];
          }
        }
        return [buildPartnerProposal([source], target, Boolean(target), issues)];
      });
    }
  }
  const blocked = !parsed.summary.sourceValid || issues.some(entry => entry.severity === 'error');
  const blockedRows = new Set([
    ...issues.filter(entry => entry.severity === 'error').flatMap(entry => entry.members.map(member => member.row)),
    ...parsed.summary.blockingErrors.flatMap(entry => entry.row ?? []),
  ]);
  const proposals = results.map(({ proposal }) => ({ ...proposal,
    needsReview: proposal.members.some(member => blockedRows.has(member.row)) }));
  const plans = results.map(({ plan }) => plan);
  return {
    summary: { source: parsed.summary, blocked, issues, proposals, sourceSlots: partners.length },
    plan: blocked ? null : { homes, partners: plans },
    review: { rows, homes, partners: plans, geographicDrafts: parsed.diagnostics.geographicDrafts, homeContactOccurrences,
      partnerChecked: Boolean(sources.length && existing && !issues.some(entry => entry.code === 'HOMES_PARTNERS.WORKLOAD_LIMIT')),
      existingPartners: catalogueEvidence(existing ?? [], reviewedKeys) },
  };
}

function resolveCandidates(input, sources, existing, issues) {
  const byKey = new Map([...sources, ...existing].map(entry => [entry.key, entry]));
  let comparisons = maxIdentityComparisons;
  const spendComparison = () => comparisons-- > 0;
  const candidates = pairCandidates(sources, byKey, spendComparison);
  function workloadExceeded() {
    issues.push(issue('WORKLOAD_LIMIT'));
    return [];
  }
  if (!candidates) return workloadExceeded();
  const { pairs, sharedKeys } = candidates;
  const explicit = new Set();
  for (const [, group] of [...input.groups].sort(([left], [right]) => order(left, right))) {
    const keys = [...group.members];
    if (group.existingPartnerId) keys.push(existingPartnerKey(group.existingPartnerId));
    if (keys.some(key => !byKey.has(key))) {
      issues.push(issue('RESOLUTION_TARGET_MISSING', keys.map(key => byKey.get(key)).filter(Boolean), 'error', {
        requestedPartnerId: group.existingPartnerId ?? null,
      }));
      continue;
    }
    for (const [index, left] of keys.entries()) for (const right of keys.slice(index + 1)) {
      if (!spendComparison()) return workloadExceeded();
      const key = partnerPairKey(left, right);
      explicit.add(key);
      pairs.set(key, [byKey.get(left), byKey.get(right)]);
    }
  }
  for (const [key, { left, right }] of [...input.distinct].sort(([left], [right]) => order(left, right))) {
    const entries = [byKey.get(left), byKey.get(right)].filter(Boolean);
    if (!pairs.has(key) || entries.length !== 2 ||
        (!hasSameContact(...entries) && !compareNames(entries[0].names, entries[1].names).relevant)) {
      issues.push(issue('DISTINCT_DECISION_STALE', entries));
    }
  }
  const links = new Map();
  function link(left, right) {
    if (!links.has(left)) links.set(left, new Set());
    links.get(left).add(right);
  }
  for (const [key, [left, right]] of [...pairs].sort(([left], [right]) => order(left, right))) {
    if (input.distinct.has(key)) continue;
    const nodes = [left, right];
    const existing = nodes.find(entry => !entry.source);
    const names = compareNames(left.names, right.names);
    const sharedContact = hasSameContact(left, right);
    const reviewed = explicit.has(key);
    if (!reviewed && !sharedContact && !names.relevant) continue;
    const leftGroup = input.claimed.get(left.key);
    const rightGroup = input.claimed.get(right.key);
    if (leftGroup && rightGroup && leftGroup !== rightGroup) {
      issues.push(issue('REVIEWED_IDENTITIES_KEPT_SEPARATE', nodes, 'warning'));
    } else if (existing && existing.partner.isRestricted !== false) {
      issues.push(issue('RESTRICTED_PARTNER', nodes));
    } else if (reviewed && !names.compatible) {
      issues.push(issue('REVIEWED_NAME_CONFLICT', nodes));
    } else if (reviewed || strongMatch(left, right, names, sharedKeys)) {
      link(left.key, right.key);
      link(right.key, left.key);
    } else if (existing && sharedContact) {
      const sourceKeys = nodes.find(entry => entry.source).keys;
      const restricted = [...sourceKeys].some(contact => existing.keys.has(contact) && !existing.activeKeys.has(contact));
      issues.push(issue(restricted ? 'RESTRICTED_CONTACT' : names.compatible ? 'UNCONFIRMED_EXISTING_CONTACT' : 'COMPETING_CONTACT_OWNER', nodes));
    } else if (sharedContact && !names.compatible && !names.relevant) {
      issues.push(issue('SHARED_CONTACT_SEPARATE_NAMES', nodes, 'warning'));
    } else {
      issues.push(issue(sharedContact ? 'IDENTITY_REVIEW_REQUIRED' : 'NAME_WITHOUT_CONTACT', nodes));
    }
  }

  const visited = new Set();
  const results = [];
  for (const source of sources) {
    if (visited.has(source.key)) continue;
    const pending = [source.key];
    const component = [];
    while (pending.length) {
      const key = pending.pop();
      if (visited.has(key)) continue;
      visited.add(key);
      component.push(byKey.get(key));
      for (const linked of links.get(key) ?? []) if (!visited.has(linked)) pending.push(linked);
    }
    const existingNodes = component.filter(entry => !entry.source);
    if (existingNodes.length > 1) {
      issues.push(issue('MULTIPLE_EXISTING_PARTNERS', component));
      continue;
    }
    if (component.some((left, index) => component.slice(index + 1).some(right => !links.get(left.key)?.has(right.key)))) {
      issues.push(issue('INCOMPATIBLE_TRANSITIVE_LINK', component));
      continue;
    }
    const members = component.filter(entry => entry.source).sort((a, b) => order(a.key, b.key));
    const reviewed = members.some(member => input.claimed.has(member.key)) ||
      [...input.distinct.values()].some(({ left, right }) => members.some(member => member.key === left || member.key === right));
    results.push(buildPartnerProposal(members, existingNodes[0], reviewed, issues));
  }
  return results;
}

function approvedSourceIdentity(input, source, entry) {
  const key = sourceSlotKey(entry);
  const conflicts = source.diagnostics.partnerIdentityConflicts.filter(group =>
    ['incomplete_name', 'conflicting_patronymics'].includes(group.reason) && group.members.some(member => sourceSlotKey(member) === key));
  return conflicts.length > 0 && conflicts.every(group => group.members.every(member => {
    const peer = sourceSlotKey(member);
    return peer === key || (input.claimed.has(key) && input.claimed.has(peer)) ||
      input.distinct.has(partnerPairKey(key, peer));
  }));
}

/** Read-only Phase 9C.4 entry point. Only summary can be sent to callers outside the import pipeline. */
export async function resolveHomePartners(sourceBytes, { transaction, resolutionBytes, referenceModels, includeReview = false, requireV2 = false } = {}) {
  if (!transaction) throw new TypeError('Home partner resolution requires a transaction.');
  const input = readHomePartnerResolutions(sourceBytes, resolutionBytes, { requireV2 });
  const original = prepareHomesPartnerResolutionSource(sourceBytes);
  const issues = [];
  if (input.problem) issues.push(issue(input.problem));
  const classified = new Set(original.summary.blockingErrors.filter(entry =>
    entry.code === ambiguousName && entry.reason === 'unclassified_second_component').map(sourceSlotKey));
  if (!input.problem && [...input.surnameClassifications].some(key => !classified.has(key))) issues.push(issue('NAME_CLASSIFICATION_STALE'));
  const source = !issues.length && input.surnameClassifications.size ? prepareHomesPartnerResolutionSource(sourceBytes, input.surnameClassifications) : original;
  const institutional = new Set(source.partnerResolution.institutionalContactKeys);
  const sources = source.partnerResolution.partnerDrafts.filter(({ candidate }) => candidate.partner.dateOfStart != null)
    .map(({ candidate, source }) => node(sourceSlotKey(candidate), candidate.partner, candidate.contacts, institutional,
      { ...source, slot: candidate.slot })).sort((a, b) => order(a.key, b.key));

  let results = [];
  let existing = [];
  let partnerChecked = !issues.length && Boolean(sources.length || input.groups.size || input.distinct.size);
  if (partnerChecked) {
    const catalogue = await readCatalogue(institutional, transaction, referenceModels);
    if (!catalogue) {
      issues.push(issue('WORKLOAD_LIMIT'));
    } else {
      existing = catalogue;
      results = resolveCandidates(input, sources, existing, issues);
    }
    if (issues.some(entry => entry.code === 'HOMES_PARTNERS.WORKLOAD_LIMIT')) partnerChecked = false;
  }

  const sourceBlockingErrors = source.summary.blockingErrors.filter(entry => entry.code !== ambiguousIdentity || input.problem ||
    !approvedSourceIdentity(input, source, entry));
  const invalidRows = new Set(sourceBlockingErrors.flatMap(entry => entry.row ?? []));
  const safeSourceSummary = { ...source.summary, sourceValid: !sourceBlockingErrors.length, blockingErrors: sourceBlockingErrors,
    invalidRecords: invalidRows.size, validRecords: source.summary.eligibleRecords - invalidRows.size };
  const partnerErrors = issues.filter(entry => entry.severity === 'error');
  const blockedSlots = new Set(partnerErrors.flatMap(entry => entry.members.map(sourceSlotKey)));
  const blocked = !safeSourceSummary.sourceValid || partnerErrors.length > 0;
  const homes = source.partnerResolution.homeDrafts.map(({ partners, coordinations, ...home }) => home);
  const partnerPlans = results.map(result => result.plan);
  const reviewedKeys = includeReview ? new Set([
    ...results.map(result => result.plan.key), ...issues.flatMap(entry => entry.existingPartnerIds.map(existingPartnerKey)),
    ...[...input.distinct.values()].map(({ right }) => right),
  ]) : null;
  return {
    summary: { sourceSha256: input.sourceSha256, resolutionSha256: input.resolutionSha256, source: safeSourceSummary, blocked,
      sourceSlots: sources.length, classifiedNames: input.problem || source === original ? 0 : input.surnameClassifications.size,
      issues, proposals: results.map(({ proposal }) => ({ ...proposal,
        needsReview: proposal.members.some(member => blockedSlots.has(sourceSlotKey(member)) || invalidRows.has(member.row)) })) },
    plan: blocked ? null : { homes, partners: partnerPlans },
    ...(includeReview && { review: {
      rows: source.partnerResolution.sourceRows, geographicDrafts: source.diagnostics.geographicDrafts, homes, partners: partnerPlans,
      homeContactOccurrences: source.partnerResolution.homeContactOccurrences, partnerChecked,
      existingPartners: catalogueEvidence(existing, reviewedKeys),
    } }),
  };
}
