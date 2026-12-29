import { QueryTypes } from 'sequelize';
import sequelize from '../database.js';
import { Order } from '../models/index.js';
import CustomError from '../shared/customError.js';
import { reviewBirthdays } from '../import/review-birthdays.js';

// Bind all private values. Read the entire proposal from one read-only snapshot.
async function loadDatabase({ occasion, recipients, orders }, transaction) {
  async function select(sql, bind) {
    const rows = await sequelize.query(sql + ' LIMIT 50001', { bind, transaction, logging: false, type: QueryTypes.SELECT });
    if (rows.length > 50000) throw new CustomError('ERRORS.BIRTHDAYS_IMPORT.DATABASE_WORKLOAD_LIMIT', 503);
    return rows;
  }
  const homeNames = new Set(recipients.flatMap(r => [r.seniorKey.homeName, r.homeNameSnapshot]));
  for (const order of orders) for (const link of order.recipients) homeNames.add(link.homeName);
  const homes = await select('SELECT id, "homeName" FROM homes WHERE "homeName" = ANY($names::text[])',
    { names: [...homeNames] });
  const regions = await select('SELECT id, name, "shortName" FROM regions WHERE name = ANY($names::text[]) OR "shortName" = ANY($names::text[])',
    { names: [...new Set(recipients.map(r => r.regionNameSnapshot))] });
  const seniors = await select(`
    SELECT id, "homeId", "lastName", "firstName", patronymic, to_char("birthDate", 'YYYY-MM-DD') AS "birthDate"
    FROM seniors WHERE "homeId" = ANY($homes::int[]) AND "birthDate" = ANY($dates::date[])`,
    { homes: homes.map(h => h.id), dates: [...new Set(recipients.map(r => r.seniorKey.birthDate))] });
  // Include non-ASCII names for the same Unicode comparison as Volunteers preview.
  const users = await select(`
    SELECT id, "userName" FROM users
    WHERE lower("userName" COLLATE "C") = ANY($names::text[]) OR octet_length("userName") <> char_length("userName")`,
    { names: [...new Set(orders.map(o => o.userName.normalize('NFC').toLowerCase()))] });
  const contacts = await select(`
    SELECT c.id, c."volunteerId", c.type AS "contactType", c.content AS contact,
           v."firstName", v."lastName", v.patronymic
    FROM "volunteer-contacts" c JOIN volunteers v ON v.id = c."volunteerId"
    WHERE EXISTS (
      SELECT 1 FROM jsonb_to_recordset($people::jsonb) AS p("firstName" text, "lastName" text, patronymic text, "contactType" text)
      WHERE p."firstName" = v."firstName" AND p."lastName" IS NOT DISTINCT FROM v."lastName"
        AND p.patronymic IS NOT DISTINCT FROM v.patronymic AND p."contactType" = c.type
    )`, { people: JSON.stringify(orders.map(({ volunteerKey: { firstName, lastName, patronymic, contactType } }) =>
      ({ firstName, lastName, patronymic, contactType }))) });
  const institutes = await select(`
    SELECT id, "volunteerId", "instituteName", category FROM "volunteer-institutes"
    WHERE "instituteName" = ANY($names::text[])`,
    { names: [...new Set(orders.flatMap(o => o.instituteKey ? [o.instituteKey.instituteName] : []))] });
  const db = { homes, regions, seniors, users, contacts, institutes, recipients: [], orders: [] };
  const [current] = await select('SELECT id FROM occasions WHERE type = $type AND year = $year AND month = $month', occasion);
  if (!current) return db;
  const scope = { occasion: current.id };
  db.recipients = await select('SELECT * FROM recipients WHERE "occasionId" = $occasion AND "seniorId" = ANY($ids::int[])',
    { ...scope, ids: seniors.map(s => s.id) });
  // No birthday receipt or source key exists on today's Order model. A single
  // unidentifiable order is enough to prevent certifying this package as new.
  if (!Order.getAttributes().orderKey) {
    db.orders = await select('SELECT 1 AS unidentified WHERE EXISTS (SELECT 1 FROM orders WHERE "occasionId" = $occasion)', scope);
    return db;
  }
  db.orders = await select('SELECT * FROM orders WHERE "occasionId" = $occasion', scope);
  const byId = new Map();
  for (const order of db.orders) {
    order.links = [];
    byId.set(order.id, order);
  }
  const links = await select('SELECT "orderId", "recipientId", "homeId", "seniorId", "recipientStatus" FROM "order-recipients" WHERE "orderId" = ANY($ids::int[])',
    { ids: [...byId.keys()] });
  for (const link of links) byId.get(link.orderId).links.push(link);
  return db;
}

export function previewBirthdaysImport(text, transaction, offset) {
  return reviewBirthdays(text, batch => loadDatabase(batch, transaction), offset);
}
