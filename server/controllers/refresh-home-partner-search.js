import { Op } from 'sequelize';
import { Home, HomeSearch, Partner, PartnerSearch } from '../models/index.js';
import { createOutdatedSearchStringFor, createSearchStringFor } from './ctrl-search-string.js';
import { HOME_DETAILS_INCLUDE, PARTNER_DETAILS_INCLUDE } from './home-partner-details.js';

async function refreshSearch(ids, kind, Owner, Search, include, transaction, checkDeadline) {
  const ownerKey = `${kind}Id`;
  const options = { transaction, skipAudit: true };
  const batchSize = 60;
  let rowCount = 0;
  for (let start = 0; start < ids.length; start += batchSize) {
    checkDeadline();
    const owners = await Owner.findAll({ where: { id: ids.slice(start, start + batchSize) }, order: [['id', 'ASC']],
      include: include.map(association => ({ ...association, separate: true, order: [['id', 'ASC']] })), transaction });
    if (owners.length !== Math.min(batchSize, ids.length - start)) throw new Error('Import search owner missing');
    const indexing = [];
    const noHistory = [];
    for (const row of owners) {
      const record = row.get({ plain: true });
      indexing.push({ [ownerKey]: row.id, isRestricted: false, content: createSearchStringFor(kind, record) });
      const historical = createOutdatedSearchStringFor(kind, record);
      if (historical) indexing.push({ [ownerKey]: row.id, isRestricted: true, content: historical });
      else noHistory.push(row.id);
    }
    await Search.bulkCreate(indexing, { ...options, validate: true, conflictAttributes: [ownerKey, 'isRestricted'],
      updateOnDuplicate: ['content', 'updatedAt'] });
    if (noHistory.length) await Search.destroy({ ...options, where: { [ownerKey]: { [Op.in]: noHistory }, isRestricted: true } });
    rowCount += indexing.length;
  }
  return rowCount;
}

export async function refreshImportedSearch(homeIds, partnerIds, transaction, checkDeadline) {
  const homeSearchRows = await refreshSearch(homeIds, 'home', Home, HomeSearch, HOME_DETAILS_INCLUDE, transaction, checkDeadline);
  const partnerSearchRows = await refreshSearch(partnerIds, 'partner', Partner, PartnerSearch, PARTNER_DETAILS_INCLUDE, transaction, checkDeadline);
  return { homeSearchRows, partnerSearchRows };
}
