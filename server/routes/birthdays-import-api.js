import { birthdayLimits, birthdayQuerySchema } from '../../shared/dist/schemas/birthdays-import.schema.js';
import { birthdaysAccess, commitBirthdaysImport, previewBirthdaysImport, recoverBirthdaysImport } from '../controllers/commit-birthdays-import.js';
import { boundedImportUpload, emptyImportBody, importEndpoint, importIdempotencyKey, limitImports } from '../import/transport.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { birthdaysImportActorLimiter, birthdaysImportIpLimiter } from '../security/rate-limit.js';

const errors = 'ERRORS.BIRTHDAYS_IMPORT';
const limit = limitImports(birthdaysImportActorLimiter, birthdaysImportIpLimiter);
const upload = boundedImportUpload(birthdayLimits.maxBytes, errors);
const recovery = [...birthdaysAccess.authenticate, limit, importIdempotencyKey(errors)];

export const previewBirthdaysImportRoute = [
  ...birthdaysAccess.authenticate,
  (_req, _res, next) => { birthdaysAccess.assertEnabled(); next(); },
  limit, validateRequest(birthdayQuerySchema, 'query'), upload,
  importEndpoint(errors + '.PREVIEW_FAILED', async (req, res) => {
    const data = await previewBirthdaysImport(req.user, req.body, req.query.issueOffset);
    res.status(200).json({ data });
  }),
];

export const commitBirthdaysImportRoute = [...recovery, upload,
  importEndpoint(errors + '.COMMIT_FAILED', async (req, res) => {
    const data = await commitBirthdaysImport({ actor: req.user, bytes: req.body, idempotencyKeyDigest: req.importKeyDigest,
      token: req.get('Import-Confirmation'), correlationId: req.correlationId });
    res.status(data.replayed ? 200 : 201).json({ data });
  }),
];

export const receiptBirthdaysImportRoute = [...recovery, emptyImportBody(errors),
  importEndpoint(errors + '.RECEIPT_FAILED', async (req, res) => {
    const data = await recoverBirthdaysImport(req.user, req.importKeyDigest);
    res.status(200).json({ data });
  }),
];
