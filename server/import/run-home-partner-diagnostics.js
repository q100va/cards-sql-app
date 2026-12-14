import { readHomeGeographySnapshot } from './run-home-geography-diagnostics.js';
import { resolveHomePartners } from './resolve-home-partners.js';

export async function runHomePartnerDiagnostics(target, sourceBytes, resolutionBytes, options) {
  const catalogue = { partnersRead: 0, contactsRead: 0, queries: 0 };
  const { connection, country, elapsedMilliseconds, result } = await readHomeGeographySnapshot(target, client =>
    resolveHomePartners(sourceBytes, { transaction: client, resolutionBytes, referenceModels: {
      Partner: { async findAll() {
        const { rows } = await client.query(
          'SELECT id, "firstName", "lastName", patronymic, position, affiliation, "dateOfStart", "isRestricted" FROM public.partners ORDER BY id');
        catalogue.partnersRead = rows.length;
        catalogue.queries++;
        return rows;
      } },
      PartnerContact: { async findAll() {
        const { rows } = await client.query('SELECT id, "partnerId", type, content, "isRestricted" FROM public."partner-contacts" ORDER BY id');
        catalogue.contactsRead = rows.length;
        catalogue.queries++;
        return rows;
      } },
    } }), options);
  const { summary, plan } = result;
  const blockingIssues = summary.source.blockingErrors.length + summary.issues.filter(issue => issue.severity === 'error').length;
  return { connection: { ...connection, rolledBack: true }, country, elapsedMilliseconds, catalogue,
    totals: { sourceSlots: summary.sourceSlots, provisionalIdentities: summary.proposals.length,
      reusableIdentities: summary.proposals.filter(proposal => proposal.existingPartnerId != null && !proposal.needsReview).length,
      newIdentities: summary.proposals.filter(proposal => proposal.existingPartnerId == null && !proposal.needsReview).length,
      blockingIssues, importPlanAvailable: plan !== null, databaseWrites: 0 }, summary };
}
