import { jest } from '@jest/globals';
import { ORDER_RECIPIENT_STATUS as link, ORDER_STATUS as status } from '../../../shared/dist/constants/orders.js';
import { birthdayPreviewResponseSchema } from '../../../shared/dist/schemas/birthdays-import.schema.js';
import { reviewBirthdayFiles, reviewBirthdays } from '../../import/review-birthdays.js';

function fixture() {
  const occasion = { type: 1, month: 6, year: 2023, status: 2 };
  const seniorKey = { homeName: 'Canonical', firstName: 'A', lastName: 'B', patronymic: null, birthDate: '1949-09-29' };
  const recipient = { recipientKey: 'r1', seniorKey, fullNameSnapshot: 'Past name', daySnapshot: 29, monthSnapshot: 9,
    yearSnapshot: 1949, regionNameSnapshot: 'North', homeNameSnapshot: 'Past', addressSnapshot: 'Old address',
    category: 'A', specialComment: '', acceptableForSchool: true, plusAmount: 1, isAbsent: false };
  const volunteerKey = { firstName: 'Fixture', lastName: null, patronymic: null, contactType: 'vKontakte', contact: 'https://vk.com/id123' };
  const order = { orderKey: 'o1', createdAt: '2023-05-12T00:00:00Z', orderDate: '5/12/2023', userName: 'Coordinator',
    volunteerKey, instituteKey: null, historicalInstituteName: 'Past group', amount: 1, status: status.ACCEPTED,
    source: 8, comment: 'Subscription via Telegram', recipients: [{ recipientKey: 'r1', homeName: 'Past',
      recipientStatus: link.PRESENT, residenceException: { approved: true, type: 'reviewed' } }] };
  const input = { recipientsFile: { occasion, recipients: [recipient] }, ordersFile: { occasion: { ...occasion }, orders: [order] } };
  const db = { homes: [{ id: 1, homeName: 'Canonical' }, { id: 2, homeName: 'Past' }],
    regions: [{ id: 3, name: 'North', shortName: 'N' }], seniors: [{ ...seniorKey, homeId: 1, id: 4, isRestricted: true }],
    contacts: [{ ...volunteerKey, id: 5, volunteerId: 6, contact: 'https://vk.ru/id123', isRestricted: true }],
    users: [{ id: 7, userName: 'coordinator', isRestricted: true }], institutes: [], recipients: [], orders: [] };
  const storedRecipient = { ...recipient, id: 8, homeIdSnapshot: 2, regionIdSnapshot: 3, seniorId: 4,
    birthdayHistory: { homeNameSnapshot: 'Past', regionNameSnapshot: 'North' } };
  const load = jest.fn(async () => db);
  return { input, order, recipient, storedRecipient, db, load, preview: () => reviewBirthdays(JSON.stringify(input), load) };
}

test('all twelve status pairs keep historical totals and preserve numeric sources independently of comment and contact', async () => {
  const { input, order, recipient, preview } = fixture();
  const orders = input.ordersFile.orders = [];
  for (const state of Object.values(status)) {
    for (const recipientStatus of Object.values(link)) {
      orders.push({ ...order, orderKey: 'k' + orders.length, status: state, recipients: [{ ...order.recipients[0], recipientStatus }] });
    }
  }
  recipient.plusAmount = 4;
  const result = await preview();
  expect(result.ready).toBe(true);
  expect(result.counts).toMatchObject({ orders: 12, links: 12, eligiblePluses: 4,
    sources: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 12 } });
  expect(birthdayPreviewResponseSchema.safeParse({ data: result }).success).toBe(true);
  expect(reviewBirthdayFiles(JSON.stringify(input)).batch.orders).toEqual(orders);
});

test('zero counters are checked separately from issued address counts', async () => {
  const { order, recipient, preview, load } = fixture();
  order.status = status.RETURNED;
  order.amount = 2;
  expect((await preview()).issues).toEqual([
    { code: 'amount', orderKey: 'o1', stored: 2, calculated: 1 },
    { code: 'plus', recipientKey: 'r1', stored: 1, calculated: 0 },
  ]);
  expect(load).not.toHaveBeenCalled();
  order.amount = 1;
  recipient.plusAmount = 0;
  expect((await preview()).ready).toBe(true);
  order.status = status.PENDING;
  expect((await preview()).issues).toContainEqual({ code: 'plus', recipientKey: 'r1', stored: 0, calculated: 1 });
});

test('occasion, duplicate keys, dangling and repeated links prevent database review', async () => {
  const { input, recipient, order, preview, load } = fixture();
  input.ordersFile.occasion.month++;
  input.recipientsFile.recipients.push(recipient);
  input.ordersFile.orders.push(order);
  order.recipients.push(order.recipients[0], { ...order.recipients[0], recipientKey: 'missing' });
  expect((await preview()).issues).toEqual(expect.arrayContaining([
    { code: 'occasion' }, { code: 'duplicate', orderKey: 'o1' }, { code: 'duplicate', recipientKey: 'r1' },
    { code: 'dangling', orderKey: 'o1', recipientKey: 'missing' }, { code: 'repeated', orderKey: 'o1', recipientKey: 'r1' },
  ]));
  expect(load).not.toHaveBeenCalled();
});

test.each(['source', 'status', 'recipientStatus', 'occasionStatus'])('rejects invalid %s without exposing private fields', async field => {
  const { order, input, preview, load } = fixture();
  if (field === 'recipientStatus') order.recipients[0].recipientStatus = 99;
  else if (field === 'occasionStatus') input.ordersFile.occasion.status = 99;
  else order[field] = '1';
  const result = await preview();
  expect(result.ready).toBe(false);
  expect(JSON.stringify(result)).not.toContain(order.comment);
  expect(load).not.toHaveBeenCalled();
});

test('VK handle, actual owner, institute, canonical senior and separate historical home must resolve uniquely', async () => {
  const { order, db, preview } = fixture();
  order.volunteerKey.contact = 'vk.com/nickname';
  db.contacts[0].contact = 'https://vk.ru/nickname';
  order.instituteKey = { instituteName: 'Group', category: 1 };
  db.institutes.push({ ...order.instituteKey, volunteerId: 100, id: 1 });
  expect((await preview()).issues).toEqual([{ code: 'institute', orderKey: 'o1' }]);
  db.institutes[0].volunteerId = 6;
  expect((await preview()).ready).toBe(true);
  db.contacts.push({ ...db.contacts[0], id: 22 });
  db.seniors.push({ ...db.seniors[0], id: 23 });
  db.users.length = db.regions.length = 0;
  db.homes.pop();
  expect((await preview()).issues.map(i => i.code)).toEqual(['home', 'region', 'senior', 'user', 'contact', 'home']);
  db.contacts = [{ ...db.contacts[0], contact: 'https://example.org/vk.ru/nickname' }];
  expect((await preview()).issues.map(i => i.code)).toContain('contact');
});

test('two distinct keys cannot resolve to the same senior, even with a zero counter', async () => {
  const { input, recipient, preview } = fixture();
  input.recipientsFile.recipients.push({ ...recipient, recipientKey: 'r2', plusAmount: 0 });
  expect((await preview()).issues).toContainEqual({ code: 'sameSenior', recipientKey: 'r2' });
});

test('repeated preview is stable and partial recipients, snapshot changes and unkeyed orders block', async () => {
  const { db, storedRecipient, preview, order } = fixture();
  const before = structuredClone(db);
  expect(await preview()).toEqual(await preview());
  expect(db).toEqual(before);
  db.recipients.push(storedRecipient);
  expect(await preview()).toMatchObject({ ready: false, classification: 'partial' });
  storedRecipient.acceptableForSchool = false;
  expect((await preview()).issues).toContainEqual({ code: 'snapshot', recipientKey: 'r1' });
  storedRecipient.acceptableForSchool = true;
  db.orders.push({ volunteerId: 6, createdAt: order.createdAt, links: [{ recipientId: 8 }] });
  expect(await preview()).toMatchObject({ ready: false, classification: 'conflict', issues: [{ code: 'unverified' }] });
});

test('only identified orders with matching links can be classified as already present', async () => {
  const { db, storedRecipient, preview, order } = fixture();
  db.recipients.push(storedRecipient);
  db.orders.push({ ...order, volunteerId: 6, userId: 7, contactId: 5, instituteId: null,
    birthdayHistory: { orderDate: order.orderDate, historicalInstituteName: order.historicalInstituteName },
    links: [{ recipientId: 8, seniorId: 4, homeId: 2, recipientStatus: link.PRESENT,
      birthdayHistory: { homeName: 'Past', residenceException: order.recipients[0].residenceException } }] });
  expect(await preview()).toMatchObject({ ready: false, classification: 'present' });
  db.orders[0].links[0].homeId = 1;
  expect((await preview()).issues).toContainEqual({ code: 'existingLinks', orderKey: 'o1', recipientKey: 'r1' });
});

test('an empty existing occasion is new, and unkeyed orders block it using bounded reads in the same transaction', async () => {
  const { input, db } = fixture();
  const transaction = {};
  let hasOrders = false;
  const query = jest.fn(async (sql, options) => {
    expect(sql.trim()).toMatch(/^SELECT\s/);
    expect(sql).toMatch(/LIMIT 50001$/);
    expect(options.transaction).toBe(transaction);
    expect(options.logging).toBe(false);
    if (sql.includes('FROM occasions')) return [{ id: 100, status: 2 }];
    if (sql.includes('FROM orders')) return hasOrders ? [{ unidentified: 1 }] : [];
    if (sql.includes('FROM "volunteer-contacts"')) return db.contacts;
    if (sql.includes('FROM "volunteer-institutes"')) return db.institutes;
    return db[/FROM (\w+)/.exec(sql)[1]];
  });
  jest.unstable_mockModule('../../database.js', () => ({ default: { query } }));
  const { reviewBirthdayImport } = await import('../../controllers/preview-birthdays-import.js');
  const preview = async () => (await reviewBirthdayImport(JSON.stringify(input), transaction, 1, 0)).summary;
  expect(await preview()).toMatchObject({ ready: true, classification: 'new' });
  expect(query).toHaveBeenCalledTimes(9);
  hasOrders = true;
  expect(await preview()).toMatchObject({ ready: false, issues: [{ code: 'unverified' }] });
});
