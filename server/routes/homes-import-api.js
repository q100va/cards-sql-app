import { defaultHomesImportLimits } from '../../shared/dist/schemas/homes-import.schema.js';
import { homesImportPreviewQuerySchema } from '../../shared/dist/schemas/homes-import-preview.schema.js';
import { previewHomesImport } from '../controllers/preview-homes-import.js';
import { commitHomesImport, recoverHomesImport } from '../controllers/commit-homes-import.js';
import { homesImportAccess, homesImportBinding } from '../import/homes-access.js';
import { digest } from '../import/confirmation.js';
import { boundedImportUpload, emptyImportBody, importEndpoint, importIdempotencyKey, limitImports, readImportText } from '../import/transport.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { homesImportActorLimiter, homesImportIpLimiter } from '../security/rate-limit.js';

const errors = 'ERRORS.HOMES_IMPORT';
const readUpload = boundedImportUpload(defaultHomesImportLimits.maxBytes, errors);
const limit = limitImports(homesImportActorLimiter, homesImportIpLimiter);
const readIdempotencyKey = importIdempotencyKey(errors);
const recoveryGuards = [...homesImportAccess.authenticate, limit, readIdempotencyKey];

export const previewHomesImportRoute = [...homesImportAccess.authenticate,
  (_req, _res, next) => { homesImportAccess.assertEnabled(); next(); }, limit,
  validateRequest(homesImportPreviewQuerySchema, 'query'), readUpload,
  importEndpoint(`${errors}.PREVIEW_FAILED`, async (req, res) => {
    readImportText(req.body, errors); // Validate UTF-8 without changing the uploaded bytes.
    const binding = homesImportBinding(req.user, digest(req.body));
    const data = await previewHomesImport(req.body, req.user, binding, req.query, req.get('x-lang'));
    res.status(200).json({ data });
  }),
];

export const commitHomesImportRoute = [...recoveryGuards, readUpload,
  importEndpoint(`${errors}.COMMIT_FAILED`, async (req, res) => {
    const data = await commitHomesImport({ actor: req.user, bytes: req.body,
      idempotencyKeyDigest: req.importKeyDigest, token: req.get('Import-Confirmation'), correlationId: req.correlationId });
    res.status(data.replayed ? 200 : 201).json({ data });
  }),
];

export const receiptHomesImportRoute = [...recoveryGuards, emptyImportBody(errors),
  importEndpoint(`${errors}.RECEIPT_FAILED`, async (req, res) => {
    const data = await recoverHomesImport(req.user, req.importKeyDigest);
    res.status(200).json({ data });
  }),
];
