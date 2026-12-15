import { jest } from '@jest/globals';
import { Home, HomeContact, HomeSearch, Partner, User } from '../../models/index.js';
import { PARTNER_AFFILIATION } from '../../../shared/dist/constants/partners.js';
import { makeAccessToken } from './factories/access-token.js';
import { createHomeFixture } from './factories/home.js';
import { createRoleWithOperations } from './factories/role.js';
import { createLocation } from './factories/toponym.js';

// This suite uses fresh model definitions. It does not invoke migration SQL.
jest.unstable_mockModule('../../migrations/sync-users.mjs', () => ({
  syncUsersWithCredentialState: (_sequelize, Model, options) => Model.sync(options),
}));

function post(path, token, body) {
  return global.api.post(path).set('Authorization', `Bearer ${token}`).send(body);
}

const rows = [[104, 'Middle'], [101, 'Middle'], [103, 'Alpha'], [102, 'Zulu']];

async function expectPageOrder(path, token, field) {
  for (const [direction, expected] of [['asc', [103, 101, 104, 102]], ['desc', [102, 101, 104, 103]]]) {
    const received = [];
    for (let number = 0; number < 2; number++) {
      const response = await post(path, token, { page: { size: 2, number }, sort: [{ field, direction }] });
      expect(response.status).toBe(200);
      expect(response.body.data.length).toBe(rows.length);
      received.push(...response.body.data.list.map(({ id }) => id));
    }
    expect(received).toEqual(expected);
  }
}

test('Users pages preserve the selected name direction and break ties by ID ASC', async () => {
  const role = await createRoleWithOperations(['VIEW_LIMITED_USERS_LIST']);
  await User.bulkCreate(rows.map(([id, firstName]) => ({
    id, firstName, lastName: 'Fixture', userName: `fixture_${id}`, roleId: role.id, password: 'unused-test-fixture',
  })));
  await expectPageOrder('/api/users/get-users', await makeAccessToken(role.id, rows[0][0]), 'name');
});

test('Homes pages apply region sorting and its ID tie-breaker before the page limit', async () => {
  const role = await createRoleWithOperations(['VIEW_LIMITED_HOMES_LIST']);
  const token = await makeAccessToken(role.id);
  const locations = new Map();
  for (const [id, name] of rows) {
    if (!locations.has(name)) {
      locations.set(name, await createLocation({ country: { name: `${name} Country` }, region: { name, shortName: name } }));
    }
    await createHomeFixture(locations.get(name), { home: { id, homeName: `Home ${id}` },
      address: { postalCode: '123456', fullPostalAddress: 'Fixture address' } });
  }
  await expectPageOrder('/api/homes/get-homes', token, 'regionName');
});

test('Partners pages preserve the selected name direction and break ties by ID ASC', async () => {
  const role = await createRoleWithOperations(['VIEW_LIMITED_PARTNERS_LIST']);
  const token = await makeAccessToken(role.id);
  await Partner.bulkCreate(rows.map(([id, firstName]) => ({
    id, firstName, lastName: 'Fixture', affiliation: PARTNER_AFFILIATION.VOLUNTEER_COORDINATOR,
  })));
  await expectPageOrder('/api/partners/get-partners', token, 'name');
});

test('normalizes VK links on ordinary create and update and indexes their original suffixes', async () => {
  const role = await createRoleWithOperations(['ADD_NEW_HOME', 'EDIT_HOME']);
  const token = await makeAccessToken(role.id);
  const { country, region, district, locality } = await createLocation();
  const savedUrl = 'https://vk.ru/First?Next=vk.com#About';
  const unrelated = 'https://vk.com.example.test/Unchanged';
  const create = await post('/api/homes/create-home', token, {
    id: null, homeName: 'Contact Fixture', officialName: 'Contact Fixture Official', postalName: 'Contact Fixture',
    noAddress: false, specialHome: false, acceptableForSchool: false, postalCode: '123456',
    postalAddressPart: '10 Fixture Street', comment: null, infoNote: null, isRestricted: false,
    causeOfRestriction: null, dateOfRestriction: null, isClose: false, dateOfClose: null,
    draftAddress: { countryId: country.id, regionId: region.id, districtId: district.id, localityId: locality.id },
    draftContacts: { email: [], phoneNumber: [], whatsApp: [], telegramNickname: [], telegramId: [],
      telegramPhoneNumber: [], vKontakte: ['https://WWW.VK.COM/First?Next=vk.com#About', savedUrl], instagram: [],
      facebook: [], website: [unrelated], otherContact: [] },
    draftCoordinations: [],
  });
  expect(create.status).toBe(201);
  const { id: homeId } = await Home.findOne({ where: { homeName: create.body.data } });
  const updatedUrl = 'https://vk.ru/Second?a=1;2#Section';
  const update = await post('/api/homes/update-home', token, {
    id: homeId,
    changingData: { main: null, address: null, contacts: { website: ['https://vk.com/Second?a=1;2#Section'] }, coordinations: null },
    restoringData: { addresses: null, officialNames: null, contacts: null, coordinations: null },
    outdatingData: { address: null, officialName: null, contacts: null, coordinations: null },
    deletingData: { officialNames: null, addresses: null, contacts: null, coordinations: null },
  });
  expect(update.status).toBe(200);
  const contacts = await HomeContact.findAll({ where: { homeId } });
  expect(contacts.map(row => row.content).sort()).toEqual([savedUrl, updatedUrl, unrelated].sort());
  const projection = await HomeSearch.findOne({ where: { homeId, isRestricted: false } });
  expect(projection.content.split(' ')).toEqual(expect.arrayContaining([savedUrl, updatedUrl, unrelated]));
});
