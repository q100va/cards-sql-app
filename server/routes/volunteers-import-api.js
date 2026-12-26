import { defaultVolunteersImportLimits } from '../../shared/dist/schemas/volunteers-import.schema.js';
import { volunteersImportPreviewQuerySchema } from '../../shared/dist/schemas/volunteers-import-preview.schema.js';
import { commitVolunteersImport, recoverVolunteersImport } from '../controllers/commit-volunteers-import.js';
import { previewVolunteersImport } from '../controllers/preview-volunteers-import.js';
import { digest } from '../import/confirmation.js';
import { boundedImportUpload, emptyImportBody, importEndpoint, importIdempotencyKey, limitImports, readImportText } from '../import/transport.js';
import { volunteersImportAccess, volunteersImportBinding } from '../import/volunteers-access.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { volunteersImportActorLimiter, volunteersImportIpLimiter } from '../security/rate-limit.js';

const errors = 'ERRORS.VOLUNTEERS_IMPORT';
const limit = limitImports(volunteersImportActorLimiter, volunteersImportIpLimiter);
const readUpload = boundedImportUpload(defaultVolunteersImportLimits.maxBytes, errors);
const recoveryGuards = [...volunteersImportAccess.authenticate, limit, importIdempotencyKey(errors)];

export const previewVolunteersImportRoute = [...volunteersImportAccess.authenticate,
  (_req, _res, next) => { volunteersImportAccess.assertEnabled(); next(); },
  limit, validateRequest(volunteersImportPreviewQuerySchema, 'query'), readUpload,
  importEndpoint(`${errors}.PREVIEW_FAILED`, async (req, res) => {
    const source = readImportText(req.body, errors);
    const binding = volunteersImportBinding(req.user, digest(req.body));
    const data = await previewVolunteersImport(source, req.user, binding, req.query.issueOffset, req.get('x-lang'));
    res.status(200).json({ data });
  }),
];

export const commitVolunteersImportRoute = [...recoveryGuards, readUpload,
  importEndpoint(`${errors}.COMMIT_FAILED`, async (req, res) => {
    const data = await commitVolunteersImport({ actor: req.user, bytes: req.body, idempotencyKeyDigest: req.importKeyDigest,
      token: req.get('Import-Confirmation'), acknowledgeManualGeography: req.get('Import-Acknowledge-Manual-Geography') === 'true',
      correlationId: req.correlationId });
    res.status(data.replayed ? 200 : 201).json({ data });
  }),
];

export const receiptVolunteersImportRoute = [...recoveryGuards, emptyImportBody(errors),
  importEndpoint(`${errors}.RECEIPT_FAILED`, async (req, res) => {
    const data = await recoverVolunteersImport(req.user, req.importKeyDigest);
    res.status(200).json({ data });
  }),
];
