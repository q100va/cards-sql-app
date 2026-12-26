import { QueryTypes } from 'sequelize';
import { createOutdatedSearchStringFor, createSearchStringFor } from '../controllers/ctrl-search-string.js';
import sequelize from '../database.js';
import { Volunteer, VolunteerAddress, VolunteerContact, VolunteerCooperation, VolunteerInstitute,
  VolunteerOutdatedName, VolunteerSearch, VolunteerSubscription } from '../models/index.js';

const batchSize = 500;

async function reserveIds(model, count, transaction) {
  if (!count) return [];
  const table = sequelize.getQueryInterface().queryGenerator.quoteTable(model.getTableName());
  return sequelize.query(
    `SELECT nextval(pg_get_serial_sequence($table, 'id'))::integer AS id
     FROM generate_series(1, $count::integer) AS source(ordinal) ORDER BY source.ordinal`,
    { bind: { table, count }, type: QueryTypes.SELECT, transaction },
  );
}

async function insertRows(model, rows, transaction, checkDeadline) {
  for (let start = 0; start < rows.length; start += batchSize) {
    checkDeadline();
    const batch = rows.slice(start, start + batchSize);
    const inserted = await model.bulkCreate(batch, { transaction, validate: true, returning: ['id'], skipAudit: true });
    if (inserted.length !== batch.length || inserted.some(row => !row.id)) throw new Error('Volunteer import insert count mismatch');
  }
  return rows.length;
}

export async function persistVolunteersImport(volunteers, plan, importTime, transaction, checkDeadline) {
  const counts = { volunteers: 0, addresses: 0, contacts: 0, outdatedNames: 0, institutes: 0, coordinations: 0,
    subscriptions: 0, activeSearches: 0, restrictedSearches: 0, manualGeographies: 0, volunteerMappings: 0, instituteMappings: 0 };
  const mappings = { volunteers: [], institutes: [] };

  for (let start = 0; start < volunteers.length; start += batchSize) {
    checkDeadline();
    const batch = volunteers.slice(start, start + batchSize);
    // Explicit IDs bind each source row and institute position before any inserts.
    const volunteerIds = await reserveIds(Volunteer, batch.length, transaction);
    const instituteIds = await reserveIds(VolunteerInstitute, batch.reduce((sum, row) => sum + row.institutes.length, 0), transaction);
    const rows = { volunteers: [], addresses: [], contacts: [], outdatedNames: [], institutes: [], coordinations: [],
      subscriptions: [], activeSearches: [], restrictedSearches: [] };
    let instituteOffset = 0;
    for (const [index, source] of batch.entries()) {
      const { id: volunteerId } = volunteerIds[index];
      const { references, links } = plan[start + index];
      const { sourceRow, contacts, outdatedNames, institutes, firstName, patronymic, lastName, comment, isRestricted,
        causeOfRestriction, dateOfStart, dateOfRestriction, dateOfRestrictionOnImport, mergedSourceRows, manualGeography } = source;
      const volunteer = { id: volunteerId, firstName, patronymic, lastName, comment, isRestricted, causeOfRestriction,
        dateOfStart: new Date(dateOfStart),
        dateOfRestriction: dateOfRestrictionOnImport ? importTime : dateOfRestriction && new Date(dateOfRestriction) };
      rows.volunteers.push(volunteer);
      if (manualGeography) counts.manualGeographies++;
      for (const originalRow of mergedSourceRows ?? [sourceRow]) mappings.volunteers.push({ sourceRow: originalRow, volunteerId });
      const { countryId: country, regionId: region, districtId: district, localityId: locality } = references;
      const address = { country, region, district, locality, isRestricted: false };
      if (country) rows.addresses.push({ volunteerId, countryId: country.id, regionId: region?.id ?? null,
        districtId: district?.id ?? null, localityId: locality?.id ?? null });
      for (const contact of contacts) rows.contacts.push({ ...contact, volunteerId });
      for (const name of outdatedNames) rows.outdatedNames.push({ ...name, volunteerId });
      for (const [instituteIndex, institute] of institutes.entries()) {
        const { id: instituteId } = instituteIds[instituteOffset++];
        rows.institutes.push({ ...institute, id: instituteId, volunteerId });
        mappings.institutes.push({ sourceRow, instituteIndex, instituteId });
      }
      for (const { id: userId } of links.coordinators) rows.coordinations.push({ volunteerId, userId });
      for (const { id: userId } of links.publishers) rows.subscriptions.push({ volunteerId, userId });

      const snapshot = { ...volunteer, contacts, outdatedNames, institutes, addresses: country ? [address] : [],
        cooperations: links.coordinators.map(user => ({ user })), subscriptions: links.publishers.map(user => ({ user })) };
      rows.activeSearches.push({ volunteerId, isRestricted: false, content: createSearchStringFor('volunteer', snapshot) });
      const historical = createOutdatedSearchStringFor('volunteer', snapshot);
      if (historical) rows.restrictedSearches.push({ volunteerId, isRestricted: true, content: historical });
    }

    const groups = { volunteers: Volunteer, addresses: VolunteerAddress, contacts: VolunteerContact, outdatedNames: VolunteerOutdatedName,
      institutes: VolunteerInstitute, coordinations: VolunteerCooperation, subscriptions: VolunteerSubscription,
      activeSearches: VolunteerSearch, restrictedSearches: VolunteerSearch };
    for (const [field, model] of Object.entries(groups)) {
      counts[field] += await insertRows(model, rows[field], transaction, checkDeadline);
    }
  }
  counts.volunteerMappings = mappings.volunteers.length;
  counts.instituteMappings = mappings.institutes.length;
  return { counts, mappings };
}
