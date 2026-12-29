import { birthdayLimits, birthdayOperations, birthdayQuerySchema } from '../../shared/dist/schemas/birthdays-import.schema.js';
import { previewBirthdaysImport } from '../controllers/preview-birthdays-import.js';
import { importAccess } from '../import/authorization.js';
import { withPrivateImportTransaction } from '../import/transaction.js';
import { boundedImportUpload, importEndpoint, limitImports, readImportText } from '../import/transport.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { birthdaysImportActorLimiter, birthdaysImportIpLimiter } from '../security/rate-limit.js';

const errors = 'ERRORS.BIRTHDAYS_IMPORT';
const access = importAccess(birthdayOperations, () => process.env.BIRTHDAYS_IMPORT_ENABLED === 'true',
  errors + '.DISABLED', withPrivateImportTransaction);

export const previewBirthdaysImportRoute = [
  ...access.authenticate,
  (_req, _res, next) => { access.assertEnabled(); next(); },
  limitImports(birthdaysImportActorLimiter, birthdaysImportIpLimiter),
  validateRequest(birthdayQuerySchema, 'query'),
  boundedImportUpload(birthdayLimits.maxBytes, errors),
  importEndpoint(errors + '.PREVIEW_FAILED', async (req, res) => {
    const data = await access.read(req.user, (_roleId, transaction) => {
      access.assertEnabled();
      return previewBirthdaysImport(readImportText(req.body, errors), transaction, req.query.issueOffset);
    });
    res.status(200).json({ data });
  }),
];
