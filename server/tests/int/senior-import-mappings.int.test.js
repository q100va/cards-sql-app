import { readFile } from 'node:fs/promises';
import sequelize from '../../database.js';
import { Senior, SeniorImportMapping } from '../../models/index.js';
import { createHome } from './factories/home.js';

const sql = await readFile(new URL('../../migrations/009d1-senior-import-mappings.sql', import.meta.url), 'utf8');
const legacyId = digit => digit.repeat(24);

test('creates the table from the migration and runs again safely on the resulting schema', async () => {
  const transaction = await sequelize.transaction();
  try {
    await SeniorImportMapping.drop({ transaction });
    await sequelize.query(sql, { transaction });
    await sequelize.query(sql, { transaction });
    expect(await SeniorImportMapping.count({ transaction })).toBe(0);
  } finally {
    await transaction.rollback();
  }
});

test('adds the format check to an ORM-created table and enforces durable many-to-one mappings', async () => {
  await sequelize.transaction(transaction => sequelize.query(sql, { transaction }));
  const { id: homeId } = await createHome();
  const senior = await Senior.create({ firstName: 'Fixture', gender: 'female', homeId });
  const anotherSenior = await Senior.create({ firstName: 'Other Fixture', gender: 'male', homeId });

  await SeniorImportMapping.bulkCreate([
    { legacyObjectId: legacyId('a'), seniorId: senior.id },
    { legacyObjectId: legacyId('b'), seniorId: senior.id },
  ], { validate: true });
  const mappings = await SeniorImportMapping.findAll({ where: { seniorId: senior.id }, order: [['legacyObjectId', 'ASC']] });
  expect(mappings.map(mapping => mapping.legacyObjectId)).toEqual([legacyId('a'), legacyId('b')]);

  await expect(SeniorImportMapping.create({ legacyObjectId: legacyId('a'), seniorId: anotherSenior.id }))
    .rejects.toMatchObject({ original: { code: '23505' } });
  await expect(SeniorImportMapping.create({ legacyObjectId: legacyId('c'), seniorId: 2_000_000_000 }))
    .rejects.toMatchObject({ original: { code: '23503' } });
  await expect(SeniorImportMapping.build({ legacyObjectId: legacyId('D'), seniorId: senior.id }).validate()).rejects.toThrow();
  await expect(SeniorImportMapping.bulkCreate([{ legacyObjectId: legacyId('D'), seniorId: senior.id }]))
    .rejects.toMatchObject({ original: { code: '23514' } });

  await expect(senior.destroy()).rejects.toMatchObject({
    original: { code: expect.stringMatching(/^(23001|23503)$/) },
  });
  expect(await Senior.findByPk(senior.id)).not.toBeNull();
  expect(await SeniorImportMapping.count({ where: { seniorId: senior.id } })).toBe(2);
});
