import { ORDER_SOURCE, ORDER_STATUS, ORDER_RECIPIENT_STATUS } from '../../shared/dist/constants/orders.js';
import { inspectHomesImportJson } from '../../shared/dist/import/homes-import-json.js';
import { birthdayLimits, birthdayPackageSchema } from '../../shared/dist/schemas/birthdays-import.schema.js';
import { vkContactLink } from '../../shared/dist/schemas/vk-contact.js';

const { maxRecords, maxLinks, maxDepth, page } = birthdayLimits;
const countSources = () => Object.fromEntries(Object.values(ORDER_SOURCE).map(source => [source, 0]));

function checkFiles(text, issues) {
  let input;
  try {
    input = JSON.parse(text);
    if (inspectHomesImportJson(text, maxDepth)) throw new SyntaxError();
  } catch {
    issues.push({ code: 'invalid', field: 'JSON' });
    return;
  }
  const recipients = input?.recipientsFile?.recipients;
  const orders = input?.ordersFile?.orders;
  if (recipients?.length > maxRecords || orders?.length > maxRecords ||
      (Array.isArray(orders) && orders.reduce((n, order) => n + (Array.isArray(order?.recipients) ? order.recipients.length : 0), 0) > maxLinks)) {
    issues.push({ code: 'limit' });
    return;
  }
  const result = birthdayPackageSchema.safeParse(input);
  if (!result.success) {
    for (const { path } of result.error.issues) {
      const [file, collection, index] = path;
      const item = input?.[file]?.[collection]?.[index];
      const key = file === 'ordersFile' ? 'orderKey' : 'recipientKey';
      // Report known schema paths and valid opaque keys only, never invalid values.
      const value = item?.[key];
      issues.push({ code: 'invalid', field: path.join('.') || 'JSON',
        ...(typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,80}$/.test(value) && { [key]: value }) });
    }
    return;
  }
  const a = result.data.recipientsFile.occasion;
  const b = result.data.ordersFile.occasion;
  if (a.year !== b.year || a.month !== b.month || a.type !== b.type || a.status !== b.status) issues.push({ code: 'occasion' });
  return { occasion: a, recipients: result.data.recipientsFile.recipients, orders: result.data.ordersFile.orders };
}

function countPackage({ recipients, orders }, counts, issues) {
  counts.orders = orders.length;
  counts.recipients = recipients.length;
  const pluses = new Map();
  const keys = new Set();
  for (const { recipientKey } of recipients) {
    if (pluses.has(recipientKey)) issues.push({ code: 'duplicate', recipientKey });
    pluses.set(recipientKey, 0);
  }
  for (const { orderKey, recipients: links, amount, source, status } of orders) {
    if (keys.has(orderKey)) issues.push({ code: 'duplicate', orderKey });
    keys.add(orderKey);
    counts.sources[source]++;
    counts.links += links.length;
    if (links.length !== amount) issues.push({ code: 'amount', orderKey, stored: amount, calculated: links.length });
    const seen = new Set();
    for (const { recipientKey, recipientStatus } of links) {
      if (!pluses.has(recipientKey)) issues.push({ code: 'dangling', orderKey, recipientKey });
      else if (seen.has(recipientKey)) issues.push({ code: 'repeated', orderKey, recipientKey });
      else if ((status === ORDER_STATUS.ACCEPTED || status === ORDER_STATUS.PENDING) &&
          (recipientStatus === ORDER_RECIPIENT_STATUS.PRESENT || recipientStatus === ORDER_RECIPIENT_STATUS.ABSENT)) {
        pluses.set(recipientKey, pluses.get(recipientKey) + 1);
        counts.eligiblePluses++;
      }
      seen.add(recipientKey);
    }
  }
  for (const { recipientKey, plusAmount } of recipients) {
    const calculated = pluses.get(recipientKey);
    if (plusAmount !== calculated) issues.push({ code: 'plus', recipientKey, stored: plusAmount, calculated });
  }
}

// Duplicate candidates stay ambiguous even when a third match is seen.
function index(rows, identity) {
  const map = new Map();
  for (const row of rows) {
    const key = identity(row);
    map.set(key, map.has(key) ? null : row);
  }
  return map;
}

const person = row => [row.lastName, row.firstName, row.patronymic];
const seniorKey = row => JSON.stringify([row.homeId, ...person(row), row.birthDate]);
const instituteKey = row => JSON.stringify([row.volunteerId, row.instituteName, row.category]);
const userKey = row => row.userName.normalize('NFC').toLowerCase();
function contactKey(row) {
  const { contactType, contact } = row;
  const handle = contactType === 'vKontakte' &&
    /^https?:\/\/vk\.ru\/([a-z0-9_.]+)\/?(?:[?#].*)?$/i.exec(vkContactLink(contact));
  return JSON.stringify([...person(row), contactType, handle ? handle[1].toLowerCase() : contact]);
}

const snapshotFields = ['fullNameSnapshot', 'daySnapshot', 'monthSnapshot', 'yearSnapshot', 'addressSnapshot',
  'category', 'specialComment', 'acceptableForSchool', 'plusAmount', 'isAbsent'];
const same = (row, fields) => Object.entries(fields).every(([key, value]) => row[key] === value);

function compareDatabase({ recipients, orders }, db, counts, issues) {
  const homes = index(db.homes, row => row.homeName);
  const regions = index(db.regions.flatMap(row => [...new Set([row.name, row.shortName])].map(name => ({ id: row.id, name }))), row => row.name);
  const seniors = index(db.seniors, seniorKey);
  const users = index(db.users, userKey);
  const contacts = index(db.contacts, contactKey);
  const institutes = index(db.institutes, instituteKey);
  const existing = index(db.recipients, row => row.seniorId);
  const used = new Set();
  const resolved = new Map();
  for (const row of recipients) {
    const { recipientKey } = row;
    const homeId = homes.get(row.seniorKey.homeName)?.id;
    const homeIdSnapshot = homes.get(row.homeNameSnapshot)?.id;
    const regionIdSnapshot = regions.get(row.regionNameSnapshot)?.id;
    if (!homeId || !homeIdSnapshot) issues.push({ code: 'home', recipientKey, field: !homeId ? 'seniorKey' : 'homeNameSnapshot' });
    if (!regionIdSnapshot) issues.push({ code: 'region', recipientKey });
    const seniorId = seniors.get(seniorKey({ ...row.seniorKey, homeId }))?.id;
    if (!seniorId) {
      if (homeId) issues.push({ code: 'senior', recipientKey });
      continue;
    }
    if (used.has(seniorId)) issues.push({ code: 'sameSenior', recipientKey });
    used.add(seniorId);
    const stored = existing.get(seniorId);
    if (existing.has(seniorId)) {
      counts.existingRecipients++;
      if (!stored || !same(stored, { homeIdSnapshot, regionIdSnapshot }) || snapshotFields.some(k => stored[k] !== row[k])) {
        issues.push({ code: 'snapshot', recipientKey });
      }
    }
    resolved.set(recipientKey, { seniorId, recipientId: stored?.id });
  }

  // Only an authoritative occasion-scoped key can identify an order. The current
  // schema has none. Never infer one from a volunteer, a timestamp or a link set.
  const identified = index(db.orders, row => row.orderKey);
  if (db.orders.some(row => !row.orderKey)) issues.push({ code: 'unverified' });
  for (const order of orders) {
    const { orderKey, instituteKey: institute, amount, status, source, comment } = order;
    const userId = users.get(userKey(order))?.id;
    const contact = contacts.get(contactKey(order.volunteerKey));
    const volunteerId = contact?.volunteerId;
    const instituteId = institute ? institutes.get(instituteKey({ ...institute, volunteerId }))?.id : null;
    if (!userId) issues.push({ code: 'user', orderKey });
    if (!contact) issues.push({ code: 'contact', orderKey });
    else if (institute && !instituteId) issues.push({ code: 'institute', orderKey });
    const stored = identified.get(orderKey);
    if (identified.has(orderKey)) {
      counts.existingOrders++;
      if (!stored || !same(stored, { userId, volunteerId, contactId: contact?.id, instituteId, amount, status, source, comment }) ||
          Date.parse(stored.createdAt) !== Date.parse(order.createdAt)) issues.push({ code: 'existingOrder', orderKey });
    }
    const links = stored && index(stored.links, row => row.recipientId);
    if (stored && stored.links.length !== order.recipients.length) issues.push({ code: 'existingLinks', orderKey });
    for (const { recipientKey, homeName, recipientStatus } of order.recipients) {
      const homeId = homes.get(homeName)?.id;
      if (!homeId) issues.push({ code: 'home', orderKey, recipientKey });
      if (links) {
        const recipient = resolved.get(recipientKey);
        const link = links.get(recipient?.recipientId);
        if (!link || !same(link, { homeId, seniorId: recipient?.seniorId, recipientStatus })) {
          issues.push({ code: 'existingLinks', orderKey, recipientKey });
        }
      }
    }
  }
}

export function reviewBirthdayFiles(text) {
  const issues = [];
  const counts = { recipients: 0, orders: 0, links: 0, eligiblePluses: 0, sources: countSources(), existingRecipients: 0, existingOrders: 0 };
  const batch = checkFiles(text, issues);
  if (batch) countPackage(batch, counts, issues);
  return { batch, issues, counts };
}

export async function reviewBirthdays(text, loadDatabase, offset = 0) {
  const { batch, issues, counts } = reviewBirthdayFiles(text);
  const databaseChecked = !issues.length;
  if (databaseChecked) compareDatabase(batch, await loadDatabase(batch), counts, issues);
  let classification = 'new';
  if (issues.length) classification = 'conflict';
  else if (counts.existingRecipients === counts.recipients && counts.existingOrders === counts.orders) classification = 'present';
  else if (counts.existingRecipients || counts.existingOrders) {
    classification = 'partial';
    issues.push({ code: 'partial' });
  }
  return { classification, ready: classification === 'new', databaseChecked, counts,
    issues: issues.slice(offset, offset + page), pagination: { offset, limit: page, total: issues.length } };
}
