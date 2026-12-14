import {
  Home, HomeAddress, HomeContact, HomeCoordination, HomeOutdatedName, HomeUpdateDate, Partner, PartnerContact,
} from '../models/index.js';
import { refreshImportedSearch } from '../controllers/refresh-home-partner-search.js';

async function insertRows(model, rows, options, checkDeadline, returning = false) {
  const results = [];
  const batchSize = 250;
  for (let start = 0; start < rows.length; start += batchSize) {
    checkDeadline();
    const batch = await model.bulkCreate(rows.slice(start, start + batchSize), { ...options, validate: true, returning });
    if (returning) results.push(...batch);
  }
  return results;
}

export async function persistHomesImport(review, transaction, checkDeadline) {
  const { partnerResult, geography, affectedHomes } = review;
  const { plan } = partnerResult;
  const options = { transaction, skipAudit: true };
  const drafts = [...plan.homes].sort((a, b) => a.legacyOid < b.legacyOid ? -1 : a.legacyOid > b.legacyOid ? 1 : 0);
  const homes = await insertRows(Home, drafts.map(draft => draft.home), options, checkDeadline, true);
  const homeNames = new Map(homes.map(row => [row.homeName, row.id]));
  const homeIds = new Map(drafts.map(draft => [draft.legacyOid, homeNames.get(draft.home.homeName)]));
  if (homeIds.size !== drafts.length || [...homeIds.values()].some(id => !id)) throw new Error('Import Home ID not returned');
  const homeIdFor = legacyOid => {
    const homeId = homeIds.get(legacyOid);
    if (!homeId) throw new Error('Import Home ID missing from graph');
    return homeId;
  };

  const partnerIds = [];
  const partnerContacts = [];
  const links = [];
  let newPartners = 0;
  for (const partner of plan.partners) {
    checkDeadline();
    let partnerId = partner.existingPartnerId;
    if (!partnerId) {
      // Reviewed separations can produce partners with identical scalar fields. Use the ID returned for this insert.
      partnerId = (await Partner.create(partner.newPartner, options)).id;
      newPartners++;
    }
    if (!partnerId) throw new Error('Import Partner ID not returned');
    partnerIds.push(partnerId);
    for (const contact of partner.contactsToAdd) partnerContacts.push({ ...contact, partnerId });
    for (const link of partner.homeLinks) {
      links.push({ homeId: homeIdFor(link.legacyOid), partnerId, isRestricted: false, isRecoverable: true });
    }
  }
  const addresses = geography.resolved.map(({ legacyOid, address }) => ({ ...address, homeId: homeIdFor(legacyOid) }));
  const children = key => drafts.flatMap(draft => draft[key].map(row => ({ ...row, homeId: homeIdFor(draft.legacyOid) })));
  const homeContacts = children('homeContacts');
  const outdatedNames = children('outdatedNames');
  const updateDates = children('updateDates');
  for (const [model, rows] of [[PartnerContact, partnerContacts], [HomeAddress, addresses], [HomeContact, homeContacts],
    [HomeOutdatedName, outdatedNames], [HomeUpdateDate, updateDates], [HomeCoordination, links]]) {
    await insertRows(model, rows, options, checkDeadline);
  }

  const refreshedHomeIds = [...new Set([...homeIds.values(), ...affectedHomes])].sort((a, b) => a - b);
  const search = await refreshImportedSearch(refreshedHomeIds, partnerIds.sort((a, b) => a - b), transaction, checkDeadline);
  return { homes: homes.length, addresses: addresses.length, homeContacts: homeContacts.length,
    outdatedNames: outdatedNames.length, updateDates: updateDates.length, newPartners, reusedPartners: partnerIds.length - newPartners,
    partnerContacts: partnerContacts.length, coordinations: links.length, ...search,
    exclusions: partnerResult.summary.source.excluded.length };
}
