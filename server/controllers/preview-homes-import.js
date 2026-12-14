import sequelize from '../database.js';
import { confirmationContext, issueConfirmation } from '../import/confirmation.js';
import { homesImportAccess } from '../import/homes-access.js';
import { buildHomesPreview } from '../import/homes-preview-summary.js';
import { reviewHomesImport } from '../import/review-homes-import.js';

export function previewHomesImport(sourceBytes, resolutionBytes, actor, binding, query, language) {
  return homesImportAccess.read(actor, async (administratorRoleId, transaction) => {
    homesImportAccess.assertEnabled();
    const { partnerResult, geography, databaseIssues, reviewedState } = await reviewHomesImport(sourceBytes, resolutionBytes, binding, administratorRoleId, transaction);
    const confirmation = reviewedState && issueConfirmation(confirmationContext(sequelize.config, 'homes'), binding, reviewedState);
    homesImportAccess.assertEnabled();
    return buildHomesPreview(partnerResult, geography, databaseIssues, query, language, confirmation);
  });
}
