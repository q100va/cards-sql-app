import { expect, test } from '@jest/globals';
import { Op } from 'sequelize';
import { seniorSchema } from '../../../shared/dist/schemas/senior.schema.js';
import { applyBirthDatePartsFilters } from '../../controllers/ctrl-birth-date-query-builders.js';
import { transformOwnerData } from '../../controllers/ctrl-transform-owner.js';

test.each(['1949-09-29', '1800-09-29', null])('resident birthday survives JSON and DTO validation: %s', birthDate => {
  const senior = transformOwnerData('senior', { birthDate, home: { activeAddress: {} } });
  const response = JSON.parse(JSON.stringify(senior));
  expect(response.birthDate).toBe(birthDate);
  expect(seniorSchema.shape.birthDate.parse(response.birthDate)).toBe(birthDate);
});

test('birthday filters use calendar parts and can exclude the unknown year', () => {
  const filter = {};
  applyBirthDatePartsFilters(filter, true, { dayRange: [29, 29], monthRange: [9, 9] });
  const [present, day, month, year] = filter[Op.and];
  expect(present).toEqual({ birthDate: { [Op.not]: null } });
  expect(day.attribute.args[0]).toBe('day');
  expect(day.logic[Op.between]).toEqual([29, 29]);
  expect(month.attribute.args[0]).toBe('month');
  expect(month.logic[Op.between]).toEqual([9, 9]);
  expect(year.attribute.args[0]).toBe('year');
  expect(year.logic[Op.not]).toBe(1800);
});
