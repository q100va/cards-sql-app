import { normalizePartnerName } from '../../shared/dist/import/homes-import-partners.js';
import { Home, HomeCoordination, ImportReceipt, User } from '../models/index.js';
import { resolveHomeGeography } from './resolve-home-geography.js';
import { resolveHomePartners } from './resolve-home-partners.js';
import { homesReviewedState } from './homes-preview-summary.js';
import { getUsersImportRoleGrants as getRoleGrants } from '../security/users-import-role-policy.js';

const authorId = 1;
const problem = (code, field, details = {}) => ({ code: `HOMES_PREVIEW.${code}`, severity: 'error', field, ...details });

async function checkExistingHomes(rows, requestDigest, transaction) {
  const issues = [];
  const names = new Set(rows.filter(row => row.homeName).map(row => normalizePartnerName(row.homeName)));
  const collisions = new Map();
  if (names.size) {
    const existing = await Home.findAll({ attributes: ['id', 'homeName', 'isRestricted'], order: [['id', 'ASC']], raw: true, transaction });
    for (const home of existing) {
      const key = normalizePartnerName(home.homeName);
      if (!names.has(key)) continue;
      if (!collisions.has(key)) collisions.set(key, []);
      collisions.get(key).push(home);
    }
  }
  for (const row of rows) {
    const candidates = row.homeName && collisions.get(normalizePartnerName(row.homeName));
    if (candidates) issues.push(problem('HOME_NAME_EXISTS', 'homeName', { ...row, existingHomeIds: candidates.map(home => home.id) }));
  }

  if (!rows.length) return { issues, author: null, collisions: [] };
  const author = await User.findByPk(authorId, { attributes: ['id', 'isRestricted'], raw: true, transaction });
  if (!author) issues.push(problem('UPDATE_AUTHOR_MISSING', 'datesOfUpdates'));
  const committed = await ImportReceipt.findOne({ where: { entityType: 'homes', requestDigest },
    attributes: ['id'], raw: true, transaction });
  if (committed) issues.push(problem('SOURCE_ALREADY_IMPORTED', null));
  return { issues, author, collisions: [...collisions.values()].flat() };
}

export async function reviewHomesImport(sourceBytes, resolutionBytes, binding, administratorRoleId, transaction) {
  const partnerResult = await resolveHomePartners(sourceBytes, { transaction, resolutionBytes, includeReview: true, requireV2: true });
  const { summary, review, plan } = partnerResult;
  const geography = await resolveHomeGeography(review.geographicDrafts, transaction);
  const database = await checkExistingHomes(review.rows, binding.requestDigest, transaction);
  const databaseIssues = [...summary.issues, ...geography.issues, ...database.issues];
  const errors = () => databaseIssues.some(issue => issue.severity === 'error');
  if (summary.source.sourceValid && !errors() && (!plan || !review.rows.length ||
      review.rows.length !== plan.homes.length || plan.homes.length !== geography.resolved.length)) {
    databaseIssues.push(problem('PLAN_INCOMPLETE', null));
  }

  const eligible = summary.source.sourceValid && !errors();
  let reviewedState;
  let affectedHomes = [];
  if (eligible) {
    const roleGrants = await getRoleGrants([administratorRoleId], transaction);
    const reusedIds = plan.partners.filter(partner => partner.existingPartnerId).map(partner => partner.existingPartnerId);
    const links = reusedIds.length ? await HomeCoordination.findAll({ where: { partnerId: reusedIds },
      attributes: ['id', 'homeId', 'partnerId', 'isRestricted', 'isRecoverable'], order: [['id', 'ASC']], raw: true, transaction }) : [];
    const partnersWithAdditions = new Set(plan.partners.filter(partner => partner.contactsToAdd.length).map(partner => partner.existingPartnerId));
    affectedHomes = [...new Set(links.filter(link => link.homeId !== null && partnersWithAdditions.has(link.partnerId)).map(link => link.homeId))].sort((a, b) => a - b);
    // Hash the private write inputs and reviewed evidence without exposing them in the token.
    reviewedState = homesReviewedState({
      sourceSha256: summary.sourceSha256, resolutionSha256: summary.resolutionSha256,
      administratorRoleId, grants: roleGrants.get(administratorRoleId),
      author: database.author, collisions: database.collisions,
      addresses: geography.resolved, references: geography.renderingReferences, postalLimit: geography.postalColumnLimit,
      plan, partnerDecisions: summary.proposals, existingPartners: review.existingPartners, links,
      warnings: [...summary.source.warnings, ...databaseIssues],
    });
  }
  return { partnerResult, geography, databaseIssues, reviewedState, affectedHomes };
}
