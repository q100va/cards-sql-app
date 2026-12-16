import { QueryTypes } from 'sequelize';
import { createSearchStringFor } from '../controllers/ctrl-search-string.js';
import sequelize from '../database.js';
import { Senior, SeniorImportMapping, SeniorSearch } from '../models/index.js';
import { INCLUDES } from '../routes/seniors-api.js';

const batchSize = 500;

async function insertRows(model, rows, transaction) {
  const inserted = await model.bulkCreate(rows, { transaction, validate: true, returning: true, skipAudit: true });
  if (inserted.length !== rows.length) throw new Error('Seniors import insert count mismatch');
  return inserted.length;
}

export async function persistSeniorsImport(seniors, plan, transaction, checkDeadline) {
  // Assign IDs explicitly so legacy associations do not depend on RETURNING order.
  const ids = await sequelize.query(
    `SELECT nextval(pg_get_serial_sequence('seniors', 'id'))::integer AS id
     FROM generate_series(1, $count::integer) AS source(ordinal) ORDER BY source.ordinal`,
    { bind: { count: plan.length }, type: QueryTypes.SELECT, transaction },
  );
  const counts = { seniors: 0, mappings: 0 };
  const mappings = [];
  for (let start = 0; start < plan.length; start += batchSize) {
    checkDeadline();
    const rows = plan.slice(start, start + batchSize).map(({ row, home }, index) => {
      const { legacyIds, region, homeName, ...senior } = seniors[row - 1];
      const { id } = ids[start + index];
      for (const legacyObjectId of legacyIds) mappings.push({ legacyObjectId, seniorId: id });
      return { ...senior, id, homeId: home.id };
    });
    counts.seniors += await insertRows(Senior, rows, transaction);
    const snapshots = await Senior.findAll({ where: { id: rows.map(({ id }) => id) }, include: INCLUDES, transaction });
    if (snapshots.length !== rows.length) throw new Error('Seniors import search source count mismatch');
    await insertRows(SeniorSearch, snapshots.map(senior => ({
      seniorId: senior.id, content: createSearchStringFor('senior', senior),
    })), transaction);
  }
  for (let start = 0; start < mappings.length; start += batchSize) {
    checkDeadline();
    counts.mappings += await insertRows(SeniorImportMapping, mappings.slice(start, start + batchSize), transaction);
  }
  return counts;
}
