import { makeAccessToken } from './factories/access-token.js';
import { generateRecipients } from '../../controllers/ctrl-generate-recipients.js';

import { OCCASION_TYPE } from '../../../shared/dist/constants/occasions.js';
import { ORDER_SOURCE, ORDER_STATUS } from '../../../shared/dist/constants/orders.js';
import { Home, HomeAddress, HomeCoordination, HomeSearch, Order, OrderRecipient, Partner, Recipient, Senior, User } from '../../models/index.js';

import { createRole, createRoleWithOperations } from './factories/role.js';
import { setOperationAccess } from './factories/operation.js';

import { createOccasion } from './factories/occasion.js';
import { createRecipient } from './factories/recipient.js';
import { createSenior } from './factories/senior.js';
import { createLocation } from './factories/toponym.js';
import { createVolunteerWithContact } from './factories/volunteer.js';

async function createAuthorizedRole(operationNames = []) {
  const role = await createRoleWithOperations(new Set(operationNames), { name: 'Homes Test Role' });

  return { role, token: await makeAccessToken(role.id) };
}

function auth(request, token) {
  return request.set('Authorization', `Bearer ${token}`);
}

const LOCATION = {
  country: { name: 'Test Country', shortName: 'TC' },
  region: { name: 'Test Region', shortName: 'TR' },
  district: {
    name: 'Test District',
    shortName: 'TD',
    postName: 'Test District',
    shortPostName: 'TD',
  },
  locality: { name: 'Test Locality', shortName: 'TL' },
};

function emptyContacts() {
  return {
    email: [],
    phoneNumber: [],
    whatsApp: [],
    telegramNickname: [],
    telegramId: [],
    telegramPhoneNumber: [],
    vKontakte: [],
    instagram: [],
    facebook: [],
    website: [],
    otherContact: [],
  };
}

function homeDraft(location, overrides = {}) {
  const isRestricted = overrides.isRestricted ?? false;

  const isClose = overrides.isClose ?? false;

  return {
    id: null,
    homeName: overrides.homeName ?? 'Integration Home',
    officialName: overrides.officialName ?? 'Integration Home Official Name',
    postalName: overrides.postalName ?? 'Integration Home',
    noAddress: overrides.noAddress ?? false,
    specialHome: overrides.specialHome ?? false,
    acceptableForSchool: overrides.acceptableForSchool ?? false,
    postalCode: overrides.postalCode ?? '123456',
    draftAddress: {
      countryId: location.country.id,
      regionId: location.region.id,
      districtId: location.district.id,
      localityId: location.locality.id,
    },
    postalAddressPart: overrides.postalAddressPart ?? '10 Integration Street',
    comment: overrides.comment ?? null,
    infoNote: overrides.infoNote ?? null,
    isRestricted,
    causeOfRestriction:
      overrides.causeOfRestriction ?? (isRestricted ? 'Integration restriction' : null),
    dateOfRestriction:
      overrides.dateOfRestriction ?? (isRestricted ? '2026-01-10T12:00:00.000Z' : null),
    draftContacts: overrides.draftContacts ?? emptyContacts(),
    draftCoordinations: overrides.draftCoordinations ?? [],
    isClose,
    dateOfClose: overrides.dateOfClose ?? (isClose ? '2026-01-11T12:00:00.000Z' : null),
  };
}

async function createHomeThroughApi(token, location, overrides = {}) {
  const draft = homeDraft(location, overrides);

  const res = await auth(global.api.post('/api/homes/create-home'), token).send(draft);

  expect(res.status).toBe(201);

  const home = await Home.findOne({ where: { homeName: draft.homeName } });

  expect(home).not.toBeNull();

  return home;
}

function simpleUpdate(id, main) {
  return {
    id,
    changingData: { main, address: null, contacts: null, coordinations: null },
    restoringData: { addresses: null, officialNames: null, contacts: null, coordinations: null },
    outdatingData: { address: null, officialName: null, contacts: null, coordinations: null },
    deletingData: { officialNames: null, addresses: null, contacts: null, coordinations: null },
  };
}

describe('homes API', () => {
  test('returns 401 when authentication is missing', async () => {
    const res = await global.api.get('/api/homes/check-home-name').query({ homeName: 'Test Home' });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ code: 'ERRORS.UNAUTHORIZED', data: null });
  });

  test('returns 403 when the role lacks permission', async () => {
    const role = await createRole({ name: 'No Homes Access Role' });

    const token = await makeAccessToken(role.id);

    const location = await createLocation(LOCATION);

    const res = await auth(global.api.post('/api/homes/create-home'), token).send(
      homeDraft(location),
    );

    expect(res.status).toBe(403);
  });

  test('checks home names case-insensitively and excludes the current home', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME']);

    const location = await createLocation(LOCATION);

    const home = await createHomeThroughApi(token, location, { homeName: 'Case Home' });

    const duplicate = await auth(global.api.get('/api/homes/check-home-name'), token).query({
      homeName: 'case home',
    });

    expect(duplicate.status).toBe(200);
    expect(duplicate.body).toEqual({ code: 'ERRORS.HOME.ALREADY_EXISTS', data: true });

    const self = await auth(global.api.get('/api/homes/check-home-name'), token).query({
      homeName: 'CASE HOME',
      id: home.id,
    });

    expect(self.status).toBe(200);
    expect(self.body).toEqual({ data: false });
  });

  test('creates a home with address and search row', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME']);

    const location = await createLocation(LOCATION);

    const draft = homeDraft(location, { homeName: 'Created Home', comment: 'Integration home' });

    const res = await auth(global.api.post('/api/homes/create-home'), token).send(draft);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ code: 'SUCCESS.CREATED', data: 'Created Home' });

    const home = await Home.findOne({ where: { homeName: 'Created Home' }, raw: true });

    expect(home).not.toBeNull();

    const addresses = await HomeAddress.findAll({
      where: { homeId: home.id, isRestricted: false },
      raw: true,
    });

    expect(addresses).toHaveLength(1);
    const [address] = addresses;
    expect(address.countryId).toBe(location.country.id);
    expect(address.regionId).toBe(location.region.id);
    expect(address.districtId).toBe(location.district.id);
    expect(address.localityId).toBe(location.locality.id);

    const search = await HomeSearch.findOne({
      where: { homeId: home.id, isRestricted: false },
      raw: true,
    });

    expect(search).not.toBeNull();
    expect(typeof search.content).toBe('string');
    expect(search.content.length).toBeGreaterThan(0);
  });

  describe('active address integrity', () => {
    let token, home, original;
    const active = () => HomeAddress.findAll({ where: { homeId: home.id, isRestricted: false } });
    const update = payload => auth(global.api.post('/api/homes/update-home'), token).send(payload);
    const replacement = postalAddressPart => {
      const { countryId, regionId, districtId, localityId, postalCode, postalName } = original;
      const payload = simpleUpdate(home.id, null);
      payload.changingData.address = { countryId, regionId, districtId, localityId, postalCode, postalName, postalAddressPart };
      payload.outdatingData.address = original.id;
      return payload;
    };
    async function reject(payload) {
      const res = await update(payload).expect(409);
      expect(res.body.code).toBe('ERRORS.HOME_ACTIVE_ADDRESS_COUNT');
      expect((await active()).map(a => a.id)).toEqual([original.id]);
    }

    beforeEach(async () => {
      ({ token } = await createAuthorizedRole(['ADD_NEW_HOME', 'EDIT_HOME', 'VIEW_LIMITED_SENIORS_LIST']));
      home = await createHomeThroughApi(token, await createLocation(LOCATION));
      [original] = await active();
    });

    test('replaces, restores and deletes an outdated address in successive requests', async () => {
      await update(replacement('Replacement Street')).expect(200);
      const current = await active();
      expect(current).toHaveLength(1);
      expect(current[0].postalAddressPart).toBe('Replacement Street');
      expect((await original.reload()).isRestricted).toBe(true);

      const restore = simpleUpdate(home.id, null);
      restore.restoringData.addresses = [original.id];
      restore.outdatingData.address = current[0].id;
      await update(restore).expect(200);
      expect((await active()).map(a => a.id)).toEqual([original.id]);

      const remove = simpleUpdate(home.id, null);
      remove.deletingData.addresses = [current[0].id];
      await update(remove).expect(200);
      expect(await HomeAddress.findByPk(current[0].id)).toBeNull();
      expect((await active()).map(a => a.id)).toEqual([original.id]);
    });

    test('rejects outdating the only address and preserves the Home, Senior and birthday eligibility', async () => {
      const senior = await createSenior({ homeId: home.id, birthDate: '1949-09-29' });
      const occasion = await createOccasion({ type: OCCASION_TYPE.BIRTHDAY, month: 9, year: 2026 });
      const payload = simpleUpdate(home.id, {
        comment: 'Rejected', isRestricted: true, causeOfRestriction: 'Test', dateOfRestriction: '2026-01-10T12:00:00.000Z',
      });
      payload.outdatingData.address = original.id;
      await reject(payload);
      expect(await home.reload()).toMatchObject({ comment: null, isRestricted: false });
      const catalogue = await auth(global.api.post('/api/seniors/get-seniors'), token)
        .send({ page: { number: 0, size: 10 } }).expect(200);
      expect(catalogue.body.data.list.map(s => s.id)).toEqual([senior.id]);
      expect(await generateRecipients(occasion)).toEqual([expect.objectContaining({
        seniorId: senior.id, homeIdSnapshot: home.id, addressSnapshot: original.fullPostalAddress,
      })]);
    });

    test('rejects deleting the only address even when noAddress is set', async () => {
      await update(simpleUpdate(home.id, { noAddress: true })).expect(200);
      const payload = simpleUpdate(home.id, null);
      payload.deletingData.addresses = [original.id];
      await reject(payload);
    });

    test('rolls back a second active address and simultaneous main changes', async () => {
      const payload = replacement('Duplicate Street');
      payload.outdatingData.address = null;
      payload.changingData.main = { homeName: 'Rejected rename', specialHome: true };
      await reject(payload);
      expect(await HomeAddress.count({ where: { homeId: home.id } })).toBe(1);
      expect(await Home.findByPk(home.id)).toMatchObject({ homeName: home.homeName, specialHome: false });
    });

    test('rejects restoring two addresses and preserves non-recoverable restrictions', async () => {
      await update(replacement('Second Street')).expect(200);
      const [second] = await active();
      const next = replacement('Third Street');
      next.outdatingData.address = second.id;
      await update(next).expect(200);
      const [third] = await active();
      const restore = simpleUpdate(home.id, null);
      restore.outdatingData.address = third.id;
      restore.restoringData.addresses = [original.id, second.id];
      const conflict = await update(restore).expect(409);
      expect(conflict.body.code).toBe('ERRORS.HOME_ACTIVE_ADDRESS_COUNT');
      expect((await active()).map(a => a.id)).toEqual([third.id]);

      await second.update({ isRecoverable: false });
      restore.restoringData.addresses = [second.id];
      const blocked = await update(restore).expect(409);
      expect(blocked.body.code).toBe('ERRORS.ADDRESS_NOT_RESTORED');
      expect((await active()).map(a => a.id)).toEqual([third.id]);
    });

    test('serializes competing replacements of the same address', async () => {
      const results = await Promise.all(['First Street', 'Second Street'].map(street => update(replacement(street))));
      expect(results.map(r => r.status).sort()).toEqual([200, 409]);
      expect(results.find(r => r.status === 409).body.code).toBe('ERRORS.HOME_ACTIVE_ADDRESS_COUNT');
      const remaining = await active();
      expect(remaining.map(a => a.id)).toEqual([results.find(r => r.status === 200).body.data.address.id]);
      expect(await HomeAddress.count({ where: { homeId: home.id } })).toBe(2);
    });
  });

  test('updates main home data', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'EDIT_HOME']);

    const location = await createLocation(LOCATION);

    const home = await createHomeThroughApi(token, location, { homeName: 'Update Home' });

    const res = await auth(global.api.post('/api/homes/update-home'), token).send(
      simpleUpdate(home.id, {
        homeName: 'Updated Home',
        comment: 'Updated by integration test',
        specialHome: true,
      }),
    );

    expect(res.status).toBe(200);
    expect(res.body.code).toBe('SUCCESS.UPDATED');
    expect(res.body.data).toMatchObject({
      id: home.id,
      homeName: 'Updated Home',
      comment: 'Updated by integration test',
      specialHome: true,
    });

    const updated = await Home.findByPk(home.id, { raw: true });

    expect(updated.homeName).toBe('Updated Home');
    expect(updated.comment).toBe('Updated by integration test');
    expect(updated.specialHome).toBe(true);
  });

  test('returns a home by id', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'VIEW_HOME']);

    const location = await createLocation(LOCATION);

    const home = await createHomeThroughApi(token, location, {
      homeName: 'View Home',
      officialName: 'View Home Official',
    });

    const res = await auth(global.api.get(`/api/homes/get-home-by-id/${home.id}`), token);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: home.id,
      homeName: 'View Home',
      officialName: 'View Home Official',
      isRestricted: false,
      isClose: false,
    });
    expect(res.body.data.address).toMatchObject({
      country: { id: location.country.id },
      region: { id: location.region.id },
    });
  });

  describe('Homes catalogue download authorization', () => {
    const limited = 'VIEW_LIMITED_HOMES_LIST';
    const full = 'VIEW_FULL_HOMES_LIST';
    const download = 'DOWNLOAD_HOMES_TABLE';
    const list = (token, size, query = {}, number = 0) =>
      auth(global.api.post('/api/homes/get-homes'), token).send({ page: { size, number }, ...query });

    test('requires authentication for an unpaginated request', async () => {
      const res = await global.api.post('/api/homes/get-homes').send({ page: { size: 0, number: 0 } });
      expect(res.status).toBe(401);
    });

    test.each([limited, full])('%s permits browsing but requires a download grant outside pages 1–100', async view => {
      const { token } = await createAuthorizedRole([view]);
      for (const size of [10, 100]) expect((await list(token, size)).status).toBe(200);
      for (const size of [0, 101]) {
        const res = await list(token, size);
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('ERRORS.FORBIDDEN');
      }
      expect((await list(token, -1)).status).toBe(422);
    });

    test('download alone never grants list access', async () => {
      const { token } = await createAuthorizedRole([download]);
      for (const size of [10, 0, 101]) {
        const res = await list(token, size);
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('ERRORS.FORBIDDEN');
      }
    });

    test.each([limited, full])('%s with download preserves search, filters and visible records', async view => {
      const { token } = await createAuthorizedRole([view, download, 'ADD_NEW_HOME']);
      const location = await createLocation(LOCATION);
      const first = await createHomeThroughApi(token, location, { homeName: 'Matching Beta' });
      const second = await createHomeThroughApi(token, location, { homeName: 'Matching Alpha' });
      await createHomeThroughApi(token, location, { homeName: 'Matching Blocked', isRestricted: true });
      await createHomeThroughApi(token, location, { homeName: 'Other Residence' });
      const query = {
        search: { value: 'Matching', exact: false },
        view: { option: 'only-active', includeOutdated: false },
        sort: [{ field: 'name', direction: 'asc' }],
      };
      const regular = await list(token, 100, query);
      expect(regular.status).toBe(200);
      expect(regular.body.data.list.map(home => home.id)).toEqual([second.id, first.id]);
      for (const size of [0, 101]) {
        const res = await list(token, size, query);
        expect(res.status).toBe(200);
        expect(res.body.data).toEqual(regular.body.data);
      }

      const tied = { ...query, sort: [{ field: 'regionName', direction: 'desc' }] };
      for (const [number, home] of [first, second].entries()) {
        const res = await list(token, 1, tied, number);
        expect(res.status).toBe(200);
        expect(res.body.data.list.map(row => row.id)).toEqual([home.id]);
      }
    });

    test('revoking download takes effect on the same token without preventing browsing', async () => {
      const { role, token } = await createAuthorizedRole([limited, download]);
      expect((await list(token, 0)).status).toBe(200);
      await setOperationAccess(role.id, download, { access: false });
      const denied = await list(token, 0);
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('ERRORS.FORBIDDEN');
      expect((await list(token, 100)).status).toBe(200);
    });
  });

  test('returns only active homes and preserves total count during pagination', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'VIEW_LIMITED_HOMES_LIST']);

    const location = await createLocation(LOCATION);

    await createHomeThroughApi(token, location, { homeName: 'Active Alpha' });

    await createHomeThroughApi(token, location, { homeName: 'Active Beta' });

    await createHomeThroughApi(token, location, { homeName: 'Blocked Gamma', isRestricted: true });

    const res = await auth(global.api.post('/api/homes/get-homes'), token).send({
      page: { size: 1, number: 0 },
      view: { option: 'only-active', includeOutdated: false },
    });

    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(2);
    expect(res.body.data.list).toHaveLength(1);
    expect(res.body.data.list[0].isRestricted).toBe(false);
    expect(res.body.data.list[0].isClose).toBe(false);
  });

  test('searches homes using the generated search row', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'VIEW_LIMITED_HOMES_LIST']);

    const location = await createLocation(LOCATION);

    await createHomeThroughApi(token, location, { homeName: 'Searchable Residence' });

    await createHomeThroughApi(token, location, { homeName: 'Other Residence' });

    const res = await auth(global.api.post('/api/homes/get-homes'), token).send({
      page: { size: 10, number: 0 },
      search: { value: 'Searchable', exact: false },
      view: { option: 'all', includeOutdated: false },
    });

    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(1);
    expect(res.body.data.list).toHaveLength(1);
    expect(res.body.data.list[0].homeName).toBe('Searchable Residence');
  });

  test('returns only active homes in the active homes list', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'VIEW_SENIOR']);

    const location = await createLocation(LOCATION);

    await createHomeThroughApi(token, location, { homeName: 'Active Home' });

    await createHomeThroughApi(token, location, { homeName: 'Blocked Home', isRestricted: true });

    await createHomeThroughApi(token, location, { homeName: 'Closed Home', isClose: true });

    const res = await auth(global.api.get('/api/homes/get-list-of-active-homes'), token);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toContain('Active Home');
  });

  test('returns active and blocked homes but excludes closed homes from potential homes', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'VIEW_SENIOR']);

    const location = await createLocation(LOCATION);

    await createHomeThroughApi(token, location, { homeName: 'Potential Active' });

    await createHomeThroughApi(token, location, {
      homeName: 'Potential Blocked',
      isRestricted: true,
    });

    await createHomeThroughApi(token, location, { homeName: 'Potential Closed', isClose: true });

    const res = await auth(global.api.get('/api/homes/get-list-of-potential-homes'), token);

    expect(res.status).toBe(200);

    const names = res.body.data.map((item) => item.name);

    expect(names.some((name) => name.includes('Potential Active'))).toBe(true);
    expect(names.some((name) => name.includes('Potential Blocked'))).toBe(true);
    expect(names.some((name) => name.includes('Potential Closed'))).toBe(false);
  });

  test('returns active, blocked, and closed homes in the general homes list', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'VIEW_SENIOR']);

    const location = await createLocation(LOCATION);

    await createHomeThroughApi(token, location, { homeName: 'List Active' });

    await createHomeThroughApi(token, location, { homeName: 'List Blocked', isRestricted: true });

    await createHomeThroughApi(token, location, { homeName: 'List Closed', isClose: true });

    const res = await auth(global.api.get('/api/homes/get-list-of-homes'), token);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);

    const names = res.body.data.map((item) => item.name);

    expect(names.some((name) => name.includes('List Active'))).toBe(true);
    expect(names.some((name) => name.includes('List Blocked'))).toBe(true);
    expect(names.some((name) => name.includes('List Closed'))).toBe(true);
  });

  test('blocks a home', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'BLOCK_HOME']);

    const location = await createLocation(LOCATION);

    const home = await createHomeThroughApi(token, location, { homeName: 'Block Home' });

    const res = await auth(global.api.patch('/api/homes/block-home'), token).send({
      id: home.id,
      causeOfRestriction: 'Integration block',
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: 'SUCCESS.UPDATED', data: null });

    const blocked = await Home.findByPk(home.id, { raw: true });

    expect(blocked.isRestricted).toBe(true);
    expect(blocked.causeOfRestriction).toBe('Integration block');
    expect(blocked.dateOfRestriction).not.toBeNull();
  });

  test('unblocks a home and clears restriction data', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'UNBLOCK_HOME']);

    const location = await createLocation(LOCATION);

    const home = await createHomeThroughApi(token, location, {
      homeName: 'Unblock Home',
      isRestricted: true,
    });

    const res = await auth(global.api.patch('/api/homes/unblock-home'), token).send({
      id: home.id,
    });

    expect(res.status).toBe(200);

    const unblocked = await Home.findByPk(home.id, { raw: true });

    expect(unblocked.isRestricted).toBe(false);
    expect(unblocked.causeOfRestriction).toBeNull();
    expect(unblocked.dateOfRestriction).toBeNull();
  });

  test('reports no dependencies for an unused home and deletes it', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'DELETE_HOME']);

    const location = await createLocation(LOCATION);

    const home = await createHomeThroughApi(token, location, { homeName: 'Delete Home' });

    const check = await auth(
      global.api.get(`/api/homes/check-home-before-delete/${home.id}`),
      token,
    );

    expect(check.status).toBe(200);
    expect(check.body).toEqual({ data: 0 });

    const deletion = await auth(global.api.delete(`/api/homes/delete-home/${home.id}`), token);

    expect(deletion.status).toBe(200);
    expect(deletion.body).toEqual({ code: 'SUCCESS.DELETED', data: null });
    expect(await Home.findByPk(home.id)).toBeNull();
  });

  test('does not delete a home that has a senior dependency', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'DELETE_HOME']);

    const location = await createLocation(LOCATION);

    const home = await createHomeThroughApi(token, location, { homeName: 'Dependent Home' });

    await Senior.create({
      firstName: 'Dependent',
      patronymic: null,
      lastName: 'Senior',
      gender: 'female',
      homeId: home.id,
    });

    const check = await auth(
      global.api.get(`/api/homes/check-home-before-delete/${home.id}`),
      token,
    );

    expect(check.status).toBe(200);
    expect(check.body).toEqual({ code: 'ERRORS.HOME.HAS_DEPENDENCIES', data: 1 });

    const deletion = await auth(global.api.delete(`/api/homes/delete-home/${home.id}`), token);

    expect(deletion.status).toBe(409);
    expect(deletion.body).toMatchObject({ code: 'ERRORS.HOME.HAS_DEPENDENCIES' });
    expect(await Home.findByPk(home.id)).not.toBeNull();
  });

  test('does not delete a home linked to a coordinator after a clear preflight', async () => {
    const { token } = await createAuthorizedRole(['DELETE_HOME']);
    const home = await Home.create({ homeName: 'Coordinated Home', officialName: 'Coordinated Home' });
    const partner = await Partner.create({ firstName: 'Fixture Coordinator', affiliation: 1 });
    await auth(global.api.get(`/api/homes/check-home-before-delete/${home.id}`), token).expect(200, { data: 0 });
    const link = await HomeCoordination.create({ homeId: home.id, partnerId: partner.id, isRestricted: true });
    await auth(global.api.delete(`/api/homes/delete-home/${home.id}`), token).expect(409)
      .expect(({ body }) => expect(body.code).toBe('ERRORS.HOME.HAS_DEPENDENCIES'));
    expect(await Home.findByPk(home.id)).not.toBeNull();
    expect(await HomeCoordination.findByPk(link.id)).not.toBeNull();
  });

  test('guards a home referenced by recipient or order history after the senior moves', async () => {
    const { token, role } = await createAuthorizedRole(['DELETE_HOME']);
    const location = await createLocation(LOCATION);
    const former = await Home.create({ homeName: 'Former Home', officialName: 'Former Home' });
    const current = await Home.create({ homeName: 'Current Home', officialName: 'Current Home' });
    const senior = await createSenior({ homeId: current.id });
    const occasion = await createOccasion({ type: OCCASION_TYPE.BIRTHDAY, month: 1, year: 2026 });
    const recipient = await createRecipient({
      fullNameSnapshot: 'Fixture Senior', regionIdSnapshot: location.region.id, homeIdSnapshot: former.id,
      addressSnapshot: 'Fixture address', category: 'gen_old_female', specialComment: '', seniorId: senior.id, occasionId: occasion.id,
    });
    const expectProtected = async () => {
      await auth(global.api.get(`/api/homes/check-home-before-delete/${former.id}`), token)
        .expect(200, { data: 1, code: 'ERRORS.HOME.HAS_DEPENDENCIES' });
      await auth(global.api.delete(`/api/homes/delete-home/${former.id}`), token).expect(409)
        .expect(({ body }) => expect(body.code).toBe('ERRORS.HOME.HAS_DEPENDENCIES'));
      expect(await Home.findByPk(former.id)).not.toBeNull();
    };
    await expectProtected();
    const { volunteer, contact } = await createVolunteerWithContact({}, { content: 'history-fixture@example.test' });
    const { id: userId } = await User.findOne({ where: { roleId: role.id } });
    const order = await Order.create({ occasionId: occasion.id, volunteerId: volunteer.id, contactId: contact.id,
      userId, amount: 1, status: ORDER_STATUS.PENDING, source: ORDER_SOURCE.WEBSITE });
    const link = await OrderRecipient.create({ orderId: order.id, recipientId: recipient.id, seniorId: senior.id, homeId: former.id });
    await recipient.update({ homeIdSnapshot: current.id });
    await expectProtected();
    expect(await OrderRecipient.findByPk(link.id)).not.toBeNull();
    expect(await Recipient.findByPk(recipient.id)).not.toBeNull();
  });

  test('groups active homes by region and sorts homes by name', async () => {
    const { token } = await createAuthorizedRole(['ADD_NEW_HOME', 'ADD_NEW_RECIPIENT']);

    const location = await createLocation({
      ...LOCATION,
      region: { ...LOCATION.region, name: 'Integration Region', shortName: 'IR' },
    });

    await createHomeThroughApi(token, location, { homeName: 'Beta Home' });

    await createHomeThroughApi(token, location, { homeName: 'Alpha Home' });

    await createHomeThroughApi(token, location, { homeName: 'Blocked Home', isRestricted: true });

    const res = await auth(global.api.get('/api/homes/get-home-groups/'), token);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ regionName: 'Integration Region' });
    expect(res.body.data[0].homes.map((home) => home.homeName)).toEqual([
      'Alpha Home',
      'Beta Home',
    ]);
  });
});
