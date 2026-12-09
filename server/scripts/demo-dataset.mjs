import { Op, QueryTypes } from 'sequelize';
import { OCCASION_STATUS, OCCASION_TYPE } from '../../shared/dist/constants/occasions.js';
import { ADDRESS_CATEGORY, ORDER_RECIPIENT_STATUS, ORDER_SOURCE, ORDER_STATUS } from '../../shared/dist/constants/orders.js';
import { PARTNER_AFFILIATION } from '../../shared/dist/constants/partners.js';
import { INSTITUTE_CATEGORY } from '../../shared/dist/constants/volunteers.js';
import { homeDraftSchema } from '../../shared/dist/schemas/home.schema.js';
import { occasionDraftSchema } from '../../shared/dist/schemas/occasion.schema.js';
import { orderCreateSchema, orderStatusUpdateSchema } from '../../shared/dist/schemas/order.schema.js';
import { partnerDraftSchema } from '../../shared/dist/schemas/partner.schema.js';
import { seniorDraftSchema } from '../../shared/dist/schemas/senior.schema.js';
import { toponymCreateSchema } from '../../shared/dist/schemas/toponym.schema.js';
import { userDraftSchema } from '../../shared/dist/schemas/user.schema.js';
import { volunteerDraftSchema } from '../../shared/dist/schemas/volunteer.schema.js';
import { applyAllOpsRule } from '../controllers/apply-all-ops-rule.js';
import { formFullPostAddress, saveOwnerContactsAndAddress } from '../controllers/ctrl-create-owner-contacts-address.js';
import { createRecipientsListForOrder } from '../controllers/ctrl-create-order.js';
import { generateRecipients } from '../controllers/ctrl-generate-recipients.js';
import { createOutdatedSearchStringFor, createSearchStringFor, refreshVolunteerSearch } from '../controllers/ctrl-search-string.js';
import { persistNewUser } from '../controllers/create-user.js';
import { syncRolePermissionsFor } from '../controllers/sync-permissions.js';
import sequelize from '../database.js';
import * as models from '../models/index.js';
import { getAdministratorRoleId } from '../security/administrator-authority.js';
import { generateTemporaryPassword } from '../security/temporary-password.js';
import { isAdministratorOnlyOperation, MANAGED_OPERATIONS } from '../shared/operations.js';
import {
  contacts, day, demoSizes, facilities, fromCycle, geography, occasionPlan, organizations, person, restriction, russiaId, staff,
} from './demo-fixtures.mjs';
import { demoRoleGrants, demoRoleNames, demoRoles, expectedDemoRoleGrants } from './demo-roles.mjs';
import { DemoSeedError, withDemoTarget } from './demo-target.mjs';

const {
  AuditLog, Country, District, Home, HomeAddress, HomeContact, HomeCoordination, HomeOutdatedName, HomeSearch,
  HomeUpdateDate, Locality, Occasion, Order, OrderRecipient, Partner, PartnerAddress, PartnerContact, PartnerSearch,
  Recipient, RefreshToken, Region, Role, RolePermission, Senior, SeniorSearch, User, UserAddress, UserContact,
  UserOutdatedName, UserSearch, Volunteer, VolunteerAddress, VolunteerContact, VolunteerCooperation,
  VolunteerInstitute, VolunteerSearch, VolunteerSubscription,
} = models;

const tables = Object.values(models).map(model => model.getTableName());
const protectedGrants = MANAGED_OPERATIONS.map(operation => operation.operation).filter(isAdministratorOnlyOperation);
const allowedBaseline = new Set([
  AuditLog, Country, RefreshToken, Role, RolePermission, User, UserAddress, UserContact, UserOutdatedName, UserSearch,
]);
const scopes = [
  ['User contacts', UserContact], ['User addresses', UserAddress], ['User searches', UserSearch],
  ['Home contacts', HomeContact], ['Home addresses', HomeAddress], ['Home searches', HomeSearch],
  ['Home coordination assignments', HomeCoordination], ['Home update dates', HomeUpdateDate], ['Former home names', HomeOutdatedName],
  ['Senior searches', SeniorSearch], ['Partner contacts', PartnerContact], ['Partner addresses', PartnerAddress], ['Partner searches', PartnerSearch],
  ['Volunteer contacts', VolunteerContact], ['Volunteer addresses', VolunteerAddress],
  ['Volunteer searches', VolunteerSearch], ['Volunteer subscriptions', VolunteerSubscription],
  ['Volunteer cooperations', VolunteerCooperation], ['Volunteer institutes', VolunteerInstitute],
  ['Order recipient assignments', OrderRecipient], ['Recipient snapshots', Recipient],
];

function validate(schema, value, entity) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields = [...new Set(result.error.issues.map(issue => issue.path.join('.') || 'record'))].join(', ');
  throw new DemoSeedError(`${entity} fixture validation failed (${fields}).`);
}

async function verifyBaseline(transaction) {
  const administratorRoleId = await getAdministratorRoleId(transaction);
  const administrator = await User.findOne({
    attributes: ['id', 'roleId', 'isRestricted', 'mustChangePassword', 'credentialVersion'], transaction,
  });
  if (administratorRoleId === null || !administrator || administrator.roleId !== administratorRoleId ||
      administrator.isRestricted || administrator.mustChangePassword ||
      await User.count({ transaction }) !== 1 || await Role.count({ transaction }) !== 1) {
    throw new DemoSeedError('Expected exactly one initialized, active canonical Administrator and no other roles or users. Repeated runs are refused.');
  }
  for (const model of Object.values(models).filter(model => !allowedBaseline.has(model))) {
    if (await model.count({ transaction })) {
      throw new DemoSeedError('The target already contains business or import records. No writes were made.');
    }
  }
  const countries = await Country.findAll({ attributes: ['id', 'name', 'isRestricted'], raw: true, transaction });
  if (countries.length > 1 || (countries.length &&
      (countries[0].id !== russiaId || countries[0].name !== 'Russia' || countries[0].isRestricted))) {
    throw new DemoSeedError('Expected no countries or the existing active Russia record with ID 143.');
  }
  return { addRussia: !countries.length };
}

function planCounts(asOf, addRussia) {
  const birthdays = occasionPlan(asOf);
  return {
    Roles: demoRoleNames.length,
    Users: staff.length,
    Countries: Number(addRussia),
    Regions: geography.length,
    Districts: geography.flatMap(([, districts]) => districts).length,
    Localities: geography.flatMap(([, districts]) => districts.flatMap(([, , localities]) => localities)).length,
    Homes: facilities.length,
    Seniors: demoSizes.seniors,
    Volunteers: demoSizes.volunteers,
    Partners: organizations.length,
    Occasions: birthdays.length,
    Orders: birthdays.filter(item => item.type === OCCASION_TYPE.BIRTHDAY).length * 4,
  };
}

export async function checkDemoDataset(target, asOf = new Date()) {
  return withDemoTarget(sequelize, target, { write: false }, async transaction => {
    const { addRussia } = await verifyBaseline(transaction);
    return planCounts(asOf, addRussia);
  });
}

async function createRoles(transaction) {
  const roles = new Map();
  const assignedMatrices = new Set();
  for (const name of demoRoleNames) {
    const role = await Role.create({ name, description: demoRoles[name].description }, { transaction });
    const requested = demoRoleGrants(name);
    await syncRolePermissionsFor(role.id, transaction);
    await RolePermission.update({ access: false, disabled: true }, {
      where: { roleId: role.id, name: { [Op.in]: protectedGrants } }, transaction,
    });
    await RolePermission.update({ access: true }, {
      where: { roleId: role.id, name: { [Op.in]: [...requested] } }, transaction,
    });
    await applyAllOpsRule(role.id, transaction);
    const enabled = await RolePermission.findAll({
      where: { roleId: role.id, access: true }, attributes: ['name'], raw: true, transaction,
    });
    const expected = expectedDemoRoleGrants(name);
    const key = [...expected].sort().join(',');
    if (!expected.size || assignedMatrices.has(key)) throw new DemoSeedError('Each demo role must have a distinct permission set.');
    assignedMatrices.add(key);
    if (enabled.length !== expected.size || enabled.some(row => !expected.has(row.name))) {
      throw new DemoSeedError('Permission normalization did not produce the approved demo matrix.');
    }
    roles.set(name, role.id);
  }
  return roles;
}

async function createGeography(addRussia, transaction) {
  const addresses = [];
  const centres = [];
  async function createToponym(model, type, draft, extra = {}) {
    const checked = validate(toponymCreateSchema, { type, ...draft }, type);
    return model.create({ ...checked, ...extra }, { transaction });
  }
  if (addRussia) {
    await createToponym(Country, 'country', { name: 'Russia' }, { id: russiaId });
    const [{ last_value }] = await sequelize.query('SELECT last_value FROM public.countries_id_seq',
      { transaction, type: QueryTypes.SELECT });
    // RESTART is transactional, unlike setval. Keep a future automatic insert clear of ID 143.
    if (Number(last_value) <= russiaId) {
      await sequelize.query('ALTER SEQUENCE public.countries_id_seq RESTART WITH 144', { transaction });
    }
  }
  for (const [name, districts] of geography) {
    const region = await createToponym(Region, 'region', { name, shortName: name, countryId: russiaId },
      { isAvailableForClients: true });
    for (const [districtName, postalCode, localities] of districts) {
      const group = { countryId: russiaId, regionId: region.id };
      const district = await createToponym(District, 'district', {
        ...group, name: districtName, shortName: districtName, postName: districtName, shortPostName: districtName,
      });
      for (const [index, localityName] of localities.entries()) {
        const locality = await createToponym(Locality, 'locality', {
          ...group, districtId: district.id, name: localityName, shortName: localityName,
          isFederalCity: false, isCapitalOfRegion: false, isCapitalOfDistrict: index === 0,
        });
        const draftAddress = { ...group, districtId: district.id, localityId: locality.id };
        addresses.push(draftAddress);
        if (index === 0) centres.push({ draftAddress, postalCode });
      }
    }
  }
  return { addresses, centres };
}

async function createStaff(roles, addresses, dates, hashPassword, transaction) {
  const users = new Map();
  for (const [index, [role, userName, firstName, lastName]] of staff.entries()) {
    const temporary = generateTemporaryPassword();
    const draft = validate(userDraftSchema, {
      id: null, roleId: roles.get(role), userName, password: temporary,
      firstName, patronymic: null, lastName, draftAddress: addresses[index], ...restriction(),
      comment: 'Synthetic portfolio staff account. The operator can enable sign-in through password reset.',
      draftContacts: contacts(userName, index, { telegram: [`#${'0'.repeat(7 + index)}`] }),
    }, 'User');
    const passwordHash = await hashPassword(temporary);
    const user = await persistNewUser(draft, {
      passwordHash, roleId: draft.roleId, dateOfStart: dates.started, mustChangePassword: true, credentialVersion: 0,
    }, transaction);
    users.set(role, user);
  }
  return users;
}

async function createPartners(addresses, dates, transaction) {
  const affiliations = Object.values(PARTNER_AFFILIATION);
  const partners = [];
  for (const [index, name] of organizations.entries()) {
    const draft = validate(partnerDraftSchema, {
      id: null, ...person(index + 34, index % 2 === 0 ? 'female' : 'male'),
      affiliation: fromCycle(affiliations, index), position: name,
      comment: 'Synthetic partner for coordinating greeting cards and seasonal activities.',
      draftAddress: fromCycle(addresses, index), draftCoordinations: [],
      draftContacts: contacts(`partner-${index + 1}`, 10 + index,
        { website: [`https://partner-${index + 1}.example.org`] }),
      ...(index === 9 ? restriction('The fictional partner requested a pause.', dates.ended) : restriction()),
    }, 'Partner');
    const partner = await Partner.create({ ...draft, dateOfStart: dates.started, createdAt: dates.started }, { transaction });
    await saveOwnerContactsAndAddress('partner', partner, draft, { PartnerContact, PartnerAddress }, transaction);
    partners.push(partner);
  }
  return partners;
}

const places = [Country, Region, District, Locality];
const placeAssociation = model => ({ model, attributes: model === Country ? ['name'] : ['name', 'shortName'] });

async function saveSearch(kind, row, Search, searchKey, transaction) {
  const content = createSearchStringFor(kind, row);
  const outdated = createOutdatedSearchStringFor(kind, row);
  await Search.create({ [searchKey]: row.id, content }, { transaction });
  if (outdated) await Search.create({ [searchKey]: row.id, content: outdated, isRestricted: true }, { transaction });
}

async function createHomes(centres, partners, users, dates, transaction) {
  const homes = [];
  for (const [index, homeName] of facilities.entries()) {
    const { draftAddress, postalCode } = centres[index];
    const isClose = index === 11;
    const isRestricted = index === 9;
    // Home and partner associations use the same join model.
    const primary = partners[index % 9];
    const secondary = index < 5 ? partners[(index + 3) % 9] : index === 9 ? partners[9] : null;
    const draft = validate(homeDraftSchema, {
      id: null, homeName, officialName: `${homeName} Residential Services`, postalName: `${homeName} Card Desk`,
      postalCode, postalAddressPart: `${index + 10} Paper Lantern Walk`, draftAddress,
      noAddress: index === 5, specialHome: [3, 7].includes(index), acceptableForSchool: index % 2 === 0,
      isClose, dateOfClose: isClose ? dates.ended : null,
      ...restriction(isRestricted ? 'The fictional facility paused card delivery.' : null, isRestricted ? dates.ended : null),
      infoNote: 'Fictional address for the portfolio dataset. Contact the card desk for group orders.',
      comment: 'Residents choose whether to receive cards. The volunteer liaison reviews requests each month.',
      draftContacts: contacts(`home-${index + 1}`, 22 + index),
      draftCoordinations: [primary, secondary].filter(Boolean).map(partner => partner.id),
    }, 'Home');
    const home = await Home.create({ ...draft, dateOfStart: dates.started, createdAt: dates.started }, { transaction });
    await saveOwnerContactsAndAddress('home', home, draft, { HomeContact, HomeAddress }, transaction);
    for (const partner of [primary, secondary].filter(Boolean)) {
      await HomeCoordination.create({
        homeId: home.id, partnerId: partner.id, isRestricted: isClose || partner.isRestricted, isRecoverable: !isClose && !partner.isRestricted,
      }, { transaction });
    }
    const lastAvailable = isClose || isRestricted ? dates.ended : dates.today;
    for (const [position, offset] of [-290, -200, -100, -8].entries()) {
      await HomeUpdateDate.create({
        homeId: home.id, userId: users.get('Coordinator').id, date: day(lastAvailable, offset), isLatest: position === 3,
      }, { transaction });
    }
    if (index < 3) {
      await HomeOutdatedName.create({ homeId: home.id, officialName: `${homeName} Community House` }, { transaction });
    }
    if (index === 0) {
      const previous = { ...draftAddress, postalCode, postalName: `${homeName} former card desk`, postalAddressPart: '8 Paper Lantern Walk' };
      await HomeAddress.create({
        ...previous, homeId: home.id, isRestricted: true, isRecoverable: false,
        fullPostalAddress: await formFullPostAddress(previous, transaction),
      }, { transaction });
    }
    const fresh = await Home.findByPk(home.id, {
      include: [
        { association: 'contacts' }, { association: 'addresses', include: places.map(placeAssociation) },
        { association: 'outdatedNames' }, { association: 'updateDates', where: { isLatest: true }, required: false },
        { association: 'coordinations', include: [{ association: 'partner', include: ['contacts'] }] },
      ], transaction,
    });
    await saveSearch('home', fresh, HomeSearch, 'homeId', transaction);
    homes.push(home);
  }
  for (const partner of partners) {
    const fresh = await Partner.findByPk(partner.id, {
      include: [
        { association: 'contacts' }, { association: 'addresses', include: places.map(placeAssociation) },
        { association: 'coordinations', include: [{ association: 'home', include: [{ association: 'activeAddress', include: [placeAssociation(Region)] }] }] },
      ], transaction,
    });
    const searchable = fresh.get({ plain: true });
    searchable.coordinations = searchable.coordinations.map(coordination => ({
      ...coordination, homeName: coordination.home.homeName, regionName: coordination.home.activeAddress?.region?.name,
    }));
    await saveSearch('partner', searchable, PartnerSearch, 'partnerId', transaction);
  }
  return homes;
}

async function createSeniors(homes, dates, transaction) {
  const ages = [62, 63, 67, 68, 72, 73, 77, 78, 82, 83, 87, 88];
  for (let index = 0; index < demoSizes.seniors; index++) {
    const row = Math.floor(index / 12);
    const month = index % 12;
    const gender = row % 2 ? 'male' : 'female';
    const home = fromCycle(homes, month + row);
    const age = fromCycle(ages, index + row);
    const birthDate = new Date(Date.UTC(dates.today.getUTCFullYear() - age, month, 2 + index * 7 % 26));
    const released = index % 37 === 10;
    const restricted = !released && index % 29 === 6;
    const draft = validate(seniorDraftSchema, {
      id: null, ...person(index, gender), birthDate: birthDate.toISOString().slice(0, 10), gender,
      confirmedFirstName: true, confirmedPatronymic: false, confirmedLastName: true, confirmedBirthDate: index % 7 !== 0,
      comment: fromCycle(['Enjoys cards with garden designs.', 'Likes short stories about local history.', 'Prefers cheerful seasonal illustrations.'], index),
      infoNote: index % 3 === 0 ? 'Prefers large print.' : null,
      photoLink: null, dateOfConsent: index % 4 === 0 ? day(dates.started, 14).toISOString().slice(0, 10) : null,
      personalNoAddr: index % 17 === 0,
      ...restriction(restricted ? 'The fictional resident opted out of card delivery.' : null, restricted ? dates.ended : null),
      kindergarten: null, teacher: index % 11 === 0 ? 'Former primary school teacher' : null,
      veteran: null, childOfWar: null, profession: fromCycle(['Librarian', 'Mechanic', 'Accountant', 'Gardener', 'Tailor'], index),
      honoraryStatus: null, interests: fromCycle(['Gardening', 'Chess', 'Folk music', 'Local history', 'Watercolor'], index),
      orthodoxBeliever: null, dateOfStart: dates.started, dateOfExit: released ? dates.ended : null,
      homeId: home.id, spouseId: null,
    }, 'Senior');
    const senior = await Senior.create({ ...draft, createdAt: dates.started }, { transaction });
    const fresh = await Senior.findByPk(senior.id, { include: ['home'], transaction });
    await saveSearch('senior', fresh, SeniorSearch, 'seniorId', transaction);
  }
}

async function createVolunteers(addresses, users, dates, transaction) {
  const volunteers = [];
  for (let index = 0; index < demoSizes.volunteers; index++) {
    const user = fromCycle([...users.values()], index);
    const institute = index % 4 === 0 ? {
      instituteName: fromCycle(organizations, index),
      category: index % 8 === 0 ? INSTITUTE_CATEGORY.SCHOOL : INSTITUTE_CATEGORY.CHARITY,
    } : null;
    const draft = validate(volunteerDraftSchema, {
      id: null, ...person(index + 69, index % 2 === 0 ? 'female' : 'male'),
      comment: institute ? 'Collects and sorts cards for a fictional institution.' : 'Writes individual birthday cards.',
      draftAddress: fromCycle(addresses, index + 5), draftContacts: contacts(`volunteer-${index + 1}`, 50 + index),
      draftInstitutes: institute ? [institute] : [],
      draftSubscriptions: index % 3 === 0 ? [user.id] : [],
      draftCooperations: index % 5 === 0 ? [users.get('Coordinator').id] : [],
      ...restriction(index === 33 ? 'Temporarily unavailable for card requests.' : null, index === 33 ? dates.ended : null),
    }, 'Volunteer');
    const volunteer = await Volunteer.create({ ...draft, dateOfStart: dates.started, createdAt: dates.started }, { transaction });
    await saveOwnerContactsAndAddress('volunteer', volunteer, draft, { VolunteerContact, VolunteerAddress }, transaction);
    const contact = await VolunteerContact.findOne({ where: { volunteerId: volunteer.id, type: 'email' }, transaction });
    const instance = institute ? await VolunteerInstitute.create({
      ...draft.draftInstitutes[0], volunteerId: volunteer.id, createdAt: dates.started,
    }, { transaction }) : null;
    for (const id of draft.draftSubscriptions) await VolunteerSubscription.create({ userId: id, volunteerId: volunteer.id }, { transaction });
    for (const id of draft.draftCooperations) await VolunteerCooperation.create({ userId: id, volunteerId: volunteer.id }, { transaction });
    await VolunteerSearch.create({ volunteerId: volunteer.id, content: createSearchStringFor('volunteer', volunteer) }, { transaction });
    volunteers.push({ volunteer, contact, institute: instance, user, isSubscribed: draft.draftSubscriptions.length > 0 });
  }
  return volunteers;
}

async function createCampaigns(plan, volunteers, geographyFilters, dates, transaction) {
  const active = volunteers.filter(({ volunteer }) => !volunteer.isRestricted);
  const schools = active.filter(({ institute }) => institute?.category === INSTITUTE_CATEGORY.SCHOOL);
  const individuals = active.filter(({ institute }) => !institute);
  for (const [index, { type, year, month, date, offset, status }] of plan.entries()) {
    const draft = validate(occasionDraftSchema, { type, year, month, status: OCCASION_STATUS.OPEN }, 'Occasion');
    const occasionStart = new Date(Math.min(+day(date, -45), +dates.today));
    const recipientStart = new Date(Math.min(+day(date, -12), +dates.today));
    const occasion = await Occasion.create({ ...draft, createdAt: occasionStart }, { transaction });
    if (type !== OCCASION_TYPE.BIRTHDAY) {
      await occasion.update({ status }, { transaction });
      continue;
    }
    const candidates = await generateRecipients(occasion, transaction);
    const snapshots = candidates.map(candidate => ({
      ...candidate,
      // The existing generator adds Russian gender suffixes for unrecognized names.
      // Translate only that display text, leaving eligibility and category calculation intact.
      fullNameSnapshot: candidate.fullNameSnapshot.replace(/\/жен\.\/$/u, '(female)').replace(/\/муж\.\/$/u, '(male)'),
      createdAt: recipientStart,
    }));
    if (snapshots.some(row => /\p{Script=Cyrillic}/u.test(row.fullNameSnapshot + row.specialComment))) {
      throw new DemoSeedError('A recipient snapshot contains unexpected language.');
    }
    await Recipient.bulkCreate(snapshots, { validate: true, transaction });

    for (const [slot, amount] of [3, 1, 2, 3].entries()) {
      const school = slot === 0;
      const fixture = school ? fromCycle(schools, index) : fromCycle(individuals, index * 3 + slot - 1);
      const initialStatus = offset <= 0 && (offset < 0 || slot < 2) ? ORDER_STATUS.ACCEPTED : ORDER_STATUS.PENDING;
      const { orderDraft, filters } = validate(orderCreateSchema, {
        orderDraft: {
          occasionId: occasion.id, volunteerId: fixture.volunteer.id, userId: fixture.user.id,
          instituteId: fixture.institute?.id ?? null, contactId: fixture.contact.id,
          forSchoolDepartment: school, source: fixture.isSubscribed ? ORDER_SOURCE.SUBSCRIPTION
            : fixture.user === dates.dobroru ? ORDER_SOURCE.DOBRORU : ORDER_SOURCE.WEBSITE,
          status: initialStatus, amount,
          comment: school ? 'Group order for a fictional school card workshop.' : 'Individual birthday card request.',
        },
        filters: { ...geographyFilters, maxFromOneHouse: 1,
          addressCategory: school ? ADDRESS_CATEGORY.FOR_SCHOOLS : ADDRESS_CATEGORY.ONLY_WITH_ADDRESS, date1: 1, date2: 31 },
      }, 'Order');
      const selected = await createRecipientsListForOrder(orderDraft, filters, [], transaction);
      if (selected.length !== amount) {
        throw new DemoSeedError('The existing allocator could not fill a demo order. The seed was rolled back.');
      }
      const { forSchoolDepartment: _forSchoolDepartment, ...values } = orderDraft;
      const createdAt = new Date(Math.min(+day(date, -6 + slot), +dates.today));
      const order = await Order.create({ ...values, createdAt, updatedAt: createdAt }, { transaction });
      await OrderRecipient.bulkCreate(selected.map(recipient => ({
        orderId: order.id, recipientId: recipient.id, homeId: recipient.homeIdSnapshot,
        seniorId: recipient.seniorId, recipientStatus: ORDER_RECIPIENT_STATUS.PRESENT, createdAt,
      })), { validate: true, transaction });
      if (offset < 0 && slot >= 2) {
        const transition = validate(orderStatusUpdateSchema, {
          id: order.id, status: slot === 2 ? ORDER_STATUS.RETURNED : ORDER_STATUS.OVERDUE,
        }, 'Order state');
        // The order status route releases the allocation when an accepted order becomes terminal.
        await Recipient.decrement('plusAmount', { by: 1, where: { id: selected.map(recipient => recipient.id) }, transaction });
        await order.update({ status: transition.status }, { transaction });
      }
    }
    await occasion.update({ amount: snapshots.length, status }, { transaction });
  }
  for (const { volunteer } of volunteers) await refreshVolunteerSearch(volunteer.id, transaction);
}

export async function seedDemoDataset(target, { asOf = new Date(), hashPassword, signal } = {}) {
  if (typeof hashPassword !== 'function') throw new TypeError('A demo credential hasher is required.');
  return withDemoTarget(sequelize, target, { write: true, tables }, async transaction => {
    const { addRussia } = await verifyBaseline(transaction);
    const planned = planCounts(asOf, addRussia);
    const options = { transaction };
    const before = new Map();
    for (const [, model] of scopes) before.set(model, await model.count(options));
    const dates = { today: asOf, started: day(asOf, -1100), ended: day(asOf, -440) };
    signal?.throwIfAborted();
    const roles = await createRoles(transaction);
    const { addresses, centres } = await createGeography(addRussia, transaction);
    const users = await createStaff(roles, addresses, dates, hashPassword, transaction);
    const partners = await createPartners(addresses, dates, transaction);
    const homes = await createHomes(centres, partners, users, dates, transaction);
    signal?.throwIfAborted();
    await createSeniors(homes, dates, transaction);
    const volunteers = await createVolunteers(addresses, users, dates, transaction);
    const geographyFilters = {
      regions: [...new Set(centres.map(centre => centre.draftAddress.regionId))],
      homes: homes.filter(home => !home.isRestricted && !home.isClose).map(home => home.id),
    };
    await createCampaigns(occasionPlan(asOf), volunteers, geographyFilters, { ...dates, dobroru: users.get('Dobroru') }, transaction);
    for (const [label, model] of scopes) planned[label] = await model.count(options) - before.get(model);
    signal?.throwIfAborted();
    return planned;
  });
}
