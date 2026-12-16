import { defaultSeniorsImportLimits, seniorsImportPreviewQuerySchema } from '../../shared/dist/schemas/seniors-import-preview.schema.js';
import { commitSeniorsImport, recoverSeniorsImport } from '../controllers/commit-seniors-import.js';
import { previewSeniorsImport } from '../controllers/preview-seniors-import.js';
import { digest } from '../import/confirmation.js';
import { seniorsImportAccess, seniorsImportBinding } from '../import/seniors-access.js';
import { boundedImportUpload, emptyImportBody, importEndpoint, importIdempotencyKey, limitImports, readImportText } from '../import/transport.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { seniorsImportActorLimiter, seniorsImportIpLimiter } from '../security/rate-limit.js';

const errors = 'ERRORS.SENIORS_IMPORT';
const limit = limitImports(seniorsImportActorLimiter, seniorsImportIpLimiter);
const readUpload = boundedImportUpload(defaultSeniorsImportLimits.maxBytes, errors);
const recoveryGuards = [...seniorsImportAccess.authenticate, limit, importIdempotencyKey(errors)];

export const previewSeniorsImportRoute = [...seniorsImportAccess.authenticate,
  (_req, _res, next) => { seniorsImportAccess.assertEnabled(); next(); },
  limit, validateRequest(seniorsImportPreviewQuerySchema, 'query'), readUpload,
  importEndpoint(`${errors}.PREVIEW_FAILED`, async (req, res) => {
    const source = readImportText(req.body, errors);
    const binding = seniorsImportBinding(req.user, digest(req.body));
    const data = await previewSeniorsImport(source, req.user, binding, req.query.issueOffset, req.get('x-lang'));
    res.status(200).json({ data });
  }),
];

export const commitSeniorsImportRoute = [...recoveryGuards, readUpload,
  importEndpoint(`${errors}.COMMIT_FAILED`, async (req, res) => {
    const data = await commitSeniorsImport({ actor: req.user, bytes: req.body,
      idempotencyKeyDigest: req.importKeyDigest, token: req.get('Import-Confirmation'), correlationId: req.correlationId });
    res.status(data.replayed ? 200 : 201).json({ data });
  }),
];

export const receiptSeniorsImportRoute = [...recoveryGuards, emptyImportBody(errors),
  importEndpoint(`${errors}.RECEIPT_FAILED`, async (req, res) => {
    const data = await recoverSeniorsImport(req.user, req.importKeyDigest);
    res.status(200).json({ data });
  }),
];
