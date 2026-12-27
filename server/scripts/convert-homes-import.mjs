import { readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { prepareHomesPartnerResolutionSource } from '../../shared/dist/schemas/homes-import.schema.js';
import { existingPartnerKey, partnerPairKey, readHomePartnerResolutions, sourceSlotKey } from '../import/home-partner-resolutions.js';
import { resolveHomePartners, resolvePreparedHomePartners } from '../import/resolve-home-partners.js';
import { digest } from '../import/confirmation.js';

const publicCodes = entries => [...new Set(entries.map(({ code }) => code))].sort().join(', ');

export async function convertHomesImport(source, resolution, { partners = [], contacts = [] } = {}) {
  const input = readHomePartnerResolutions(source, resolution, { requireV2: true });
  if (input.problem) throw new Error(input.problem);
  const referenceModels = {
    Partner: { findAll: async () => partners },
    PartnerContact: { findAll: async () => contacts },
  };
  const transaction = {};
  const legacy = await resolveHomePartners(source, { resolutionBytes: resolution, requireV2: true,
    includeReview: true, transaction, referenceModels });
  if (!legacy.plan) throw new Error(publicCodes([...legacy.summary.source.blockingErrors, ...legacy.summary.issues]));
  const upload = { version: 1, homes: [], partners: [], relationships: [], separations: [] };
  for (const { legacyOid, home, address, homeContacts, outdatedNames, updateDates } of legacy.plan.homes) {
    const { isRestricted, isRecoverable, ...postalFields } = address;
    const { homeName, officialName, noAddress, specialHome, acceptableForSchool, comment, infoNote } = home;
    upload.homes.push({ id: legacyOid, homeName, officialName, isActive: !home.isRestricted, noAddress, specialHome,
      acceptableForSchool, comment, infoNote, address: postalFields,
      contacts: homeContacts.map(({ type, content }) => ({ type, content })),
      outdatedNames: outdatedNames.map(({ officialName }) => officialName), updateDates: updateDates.map(({ date }) => date.toISOString()) });
  }
  const idsBySlot = new Map();
  const idsByExisting = new Map();
  const sourcePartners = legacy.plan.partners.some(plan => plan.existingPartnerId) ? new Map(
    prepareHomesPartnerResolutionSource(source, input.surnameClassifications).partnerResolution.partnerDrafts.map(({ candidate }) =>
      [sourceSlotKey(candidate), candidate.partner]),
  ) : new Map();
  for (const [index, plan] of legacy.plan.partners.entries()) {
    const id = `partner-${index + 1}`;
    const { existingPartnerId } = plan;
    const original = plan.newPartner ?? sourcePartners.get(sourceSlotKey(legacy.summary.proposals[index].members[0]));
    const { firstName, lastName, patronymic, position, affiliation, dateOfStart } = original;
    upload.partners.push({ id, firstName, lastName, patronymic, position, affiliation, dateOfStart: new Date(dateOfStart).toISOString(),
      ...(existingPartnerId && { existingPartnerId }),
      contacts: plan.contactsToAdd.map(({ type, content }) => ({ type, content })) });
    if (existingPartnerId) idsByExisting.set(existingPartnerKey(existingPartnerId), id);
    for (const { legacyOid, slots } of plan.homeLinks) {
      upload.relationships.push({ homeId: legacyOid, partnerId: id });
      for (const slot of slots) idsBySlot.set(sourceSlotKey({ legacyOid, slot }), id);
    }
  }
  const decisions = new Map();
  const separate = (left, right) => {
    const partnerId = idsBySlot.get(left);
    const other = idsBySlot.get(right) ?? idsByExisting.get(right);
    const from = other ? { partnerId: other } : { existingPartnerId: Number(right.split(':')[1]) };
    if (!partnerId || other === partnerId || (!other && !Number.isInteger(from.existingPartnerId))) {
      throw new Error('SEPARATION_COULD_NOT_BE_PRESERVED');
    }
    decisions.set(partnerPairKey(partnerId, other ?? right), { partnerId, from });
  };
  for (const { left, right } of input.distinct.values()) separate(left, right);
  for (const entry of legacy.summary.issues.filter(entry => entry.code === 'HOMES_PARTNERS.REVIEWED_IDENTITIES_KEPT_SEPARATE')) {
    if (entry.members.length === 2) separate(...entry.members.map(sourceSlotKey));
  }
  upload.separations = [...decisions.values()];
  const bytes = Buffer.from(JSON.stringify(upload) + '\n');
  const prepared = await resolvePreparedHomePartners(bytes, { transaction, referenceModels });
  if (!prepared.plan) throw new Error(publicCodes([...prepared.summary.source.blockingErrors, ...prepared.summary.issues]
    .filter(entry => entry.severity === 'error')));
  // Compare persistence inputs independently of the old source slots and newly assigned file-local IDs.
  const persistence = plan => ({ homes: plan.homes, partners: plan.partners.map(({ key, homeLinks, ...partner }) => ({
    ...partner, homes: homeLinks.map(({ legacyOid }) => legacyOid),
  })) });
  if (!isDeepStrictEqual(persistence(legacy.plan), persistence(prepared.plan))) {
    throw new Error('CONVERTED_PLAN_DIFFERS');
  }
  return { bytes, homes: upload.homes.length, coordinations: upload.relationships.length, partners: upload.partners.length,
    exclusions: prepared.summary.source.excluded.length, separations: upload.separations.length };
}

async function main() {
  const { values } = parseArgs({ options: {
    source: { type: 'string' }, resolutions: { type: 'string' }, out: { type: 'string' }, catalogue: { type: 'string' },
  } });
  if (!values.source || !values.resolutions || !values.out) throw new Error('EXPECTED_SOURCE_RESOLUTIONS_OUT');
  const [source, resolution, snapshot] = await Promise.all([
    readFile(values.source), readFile(values.resolutions), values.catalogue && readFile(values.catalogue, 'utf8'),
  ]);
  const { bytes, ...counts } = await convertHomesImport(source, resolution, snapshot ? JSON.parse(snapshot) : undefined);
  await writeFile(values.out, bytes, { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ ...counts, sha256: digest(bytes) }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    // Validation codes are fixed; native filesystem and JSON errors can contain private paths or values.
    const code = /^[A-Z][A-Z_.]+(?:, [A-Z][A-Z_.]+)*$/.test(error.message) ? error.message : error.code ?? 'FAILED';
    console.error('Homes import conversion failed:', code);
    process.exitCode = 1;
  });
}
