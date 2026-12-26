import { QueryTypes } from 'sequelize';
import sequelize from '../database.js';
import CustomError from '../shared/customError.js';
import { digest } from './confirmation.js';
import { resolveVolunteerImportGeography } from './resolve-volunteer-import-geography.js';

const matchLimit = 50_000;
const relationFields = ['coordinators', 'publishers'];
const contactKey = ({ type, content }) => JSON.stringify([type, content]);
const usernameKey = name => name.normalize('NFC').toLowerCase();
const nameKey = ({ firstName, patronymic, lastName }) => JSON.stringify([firstName, patronymic, lastName]
  .map(name => name?.toLowerCase() ?? null));

function groupBy(rows, keyFor) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyFor(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

async function matches(sql, source, transaction) {
  const rows = await sequelize.query(`${sql} LIMIT ${matchLimit + 1}`, {
    bind: { source: JSON.stringify(source) }, type: QueryTypes.SELECT, transaction,
  });
  if (rows.length > matchLimit) throw new CustomError('ERRORS.VOLUNTEERS_IMPORT.DATABASE_WORKLOAD_LIMIT', 503);
  return rows;
}

// Include non-ASCII usernames for Unicode comparison even when the database uses the C collation.
const userLookup = `
  SELECT u.id, u."userName", u."isRestricted" FROM users u
  WHERE lower(u."userName" COLLATE "C") IN (SELECT value FROM jsonb_array_elements_text($source::jsonb))
     OR octet_length(u."userName") <> char_length(u."userName")
  ORDER BY u.id`;

const contactLookup = `
  SELECT c.type, c.content FROM jsonb_to_recordset($source::jsonb) AS source(type text, content text)
  JOIN "volunteer-contacts" c ON c.type = source.type AND c.content = source.content
  ORDER BY c.id`;

const nameLookup = `
  SELECT source.position, v.id, v."isRestricted"
  FROM jsonb_to_recordset($source::jsonb) AS source(position integer, "firstName" text, patronymic text, "lastName" text)
  JOIN volunteers v ON lower(v."firstName") = lower(source."firstName")
    AND lower(v.patronymic) IS NOT DISTINCT FROM lower(source.patronymic)
    AND lower(v."lastName") = lower(source."lastName")
  ORDER BY source.position, v.id`;

export async function reviewVolunteersImport(volunteers, binding, administratorRoleId, transaction, reviewTime) {
  const usernames = [...new Set(volunteers.flatMap(({ coordinators, publishers }) => [...coordinators, ...publishers].map(usernameKey)))];
  const users = groupBy(await matches(userLookup, usernames, transaction), user => usernameKey(user.userName));
  const contacts = volunteers.flatMap(volunteer => volunteer.contacts.map(({ type, content }) => ({ type, content })));
  const existingContacts = new Set((await matches(contactLookup, contacts, transaction)).map(contactKey));
  const namedVolunteers = volunteers.flatMap(({ firstName, patronymic, lastName }, position) =>
    lastName ? [{ position, firstName, patronymic, lastName }] : []);
  const existingNames = namedVolunteers.length ?
    groupBy(await matches(nameLookup, namedVolunteers, transaction), row => row.position) : new Map();
  const sourceNames = groupBy(namedVolunteers, nameKey);
  const geography = await resolveVolunteerImportGeography(volunteers, transaction);
  const counts = { addresses: 0, resolvedAddresses: 0, contacts: contacts.length, outdatedNames: 0, institutes: 0,
    coordinations: 0, resolvedCoordinations: 0, subscriptions: 0, resolvedSubscriptions: 0, manualGeographies: 0 };
  const issues = [];

  const plan = volunteers.map((volunteer, index) => {
    const { address, references, problem, federalCityRegionOnly } = geography[index];
    const add = (code, field, severity = 'error', item) => issues.push({ code, field, severity,
      row: index + 1, sourceRow: volunteer.sourceRow, ...(item !== undefined && { item }) });
    if (address) {
      counts.addresses++;
      if (problem) add(problem.code, problem.field);
      else counts.resolvedAddresses++;
    }
    if (federalCityRegionOnly) add('VOLUNTEERS_IMPORT.FEDERAL_CITY_REGION_ONLY', 'address.locality', 'warning');
    if (volunteer.manualGeography) {
      counts.manualGeographies++;
      add('VOLUNTEERS_IMPORT.MANUAL_GEOGRAPHY', 'manualGeography', 'warning');
    }
    if (volunteer.dateOfRestrictionOnImport && Date.parse(volunteer.dateOfStart) > reviewTime) {
      add('VOLUNTEERS_IMPORT.RESTRICTION_BEFORE_START', 'dateOfRestrictionOnImport');
    }
    counts.outdatedNames += volunteer.outdatedNames.length;
    counts.institutes += volunteer.institutes.length;
    for (const [position, contact] of volunteer.contacts.entries()) {
      if (existingContacts.has(contactKey(contact))) add('VOLUNTEERS_IMPORT.CONTACT_CONFLICT', 'contacts', 'error', position + 1);
    }
    const nameCandidates = existingNames.get(index) ?? [];
    if (volunteer.lastName && (sourceNames.get(nameKey(volunteer)).length > 1 || nameCandidates.length)) {
      add('VOLUNTEERS_IMPORT.DUPLICATE_NAME', 'firstName', 'warning');
    }

    const links = {};
    for (const field of relationFields) {
      const selected = new Set();
      links[field] = [];
      for (const [position, username] of volunteer[field].entries()) {
        const candidates = users.get(usernameKey(username)) ?? [];
        if (candidates.length !== 1) {
          add(candidates.length ? 'VOLUNTEERS_IMPORT.USER_AMBIGUOUS' : 'VOLUNTEERS_IMPORT.USER_NOT_FOUND', field, 'error', position + 1);
          continue;
        }
        const { id, userName, isRestricted } = candidates[0];
        if (selected.has(id)) {
          add('VOLUNTEERS_IMPORT.DUPLICATE_USERNAME', field, 'error', position + 1);
          continue;
        }
        selected.add(id);
        links[field].push({ id, userName, isRestricted });
        if (isRestricted) add('VOLUNTEERS_IMPORT.USER_RESTRICTED', field, 'warning', position + 1);
      }
    }
    counts.coordinations += volunteer.coordinators.length;
    counts.subscriptions += volunteer.publishers.length;
    counts.resolvedCoordinations += links.coordinators.length;
    counts.resolvedSubscriptions += links.publishers.length;
    return { references, links, nameCandidates, federalCityRegionOnly, manualGeography: volunteer.manualGeography };
  });

  const reviewedState = issues.some(issue => issue.severity === 'error') ? null :
    digest(JSON.stringify({ administratorRoleId, requestDigest: binding.requestDigest, plan }));
  return { counts, issues, plan, reviewedState };
}
