import { defaultUsersImportLimits, parseUsersImportSource } from '../../shared/dist/schemas/users-import.schema.js';
import { previewUsersImport } from '../controllers/preview-users-import.js';
import { commitUsersImport, lookupUsersImportReceipt } from '../controllers/commit-users-import.js';
import { digest } from '../import/confirmation.js';
import { boundedImportUpload, importEndpoint, limitImports, readIdempotencyKey, readImportText } from '../import/transport.js';
import { usersImportAccess, usersImportBinding } from '../import/users-access.js';
import { usersImportActorLimiter, usersImportIpLimiter } from '../security/rate-limit.js';

const readUpload = boundedImportUpload(defaultUsersImportLimits.maxBytes);
const limit = limitImports(usersImportActorLimiter, usersImportIpLimiter);

function requireEnabled(_req, _res, next) {
  try {
    usersImportAccess.assertEnabled();
    next();
  } catch (error) {
    next(error);
  }
}

const uploadGuards = [...usersImportAccess.authenticate, requireEnabled, limit];

export const previewUsersImportRoute = [...uploadGuards, readUpload,
  importEndpoint('ERRORS.USERS_IMPORT.PREVIEW_FAILED', async (req, res) => {
    const source = parseUsersImportSource(readImportText(req.body));
    const binding = usersImportBinding(req.user, digest(req.body));
    const data = await previewUsersImport(source, req.user, binding);
    return res.status(200).json({ data });
  }),
];

export const commitUsersImportRoute = [...uploadGuards, readIdempotencyKey, readUpload,
  importEndpoint('ERRORS.USERS_IMPORT.COMMIT_FAILED', async (req, res) => {
    const bytes = req.body;
    const data = await commitUsersImport({ actor: req.user, bytes, requestDigest: digest(bytes),
      idempotencyKeyDigest: req.importKeyDigest, token: req.get('Import-Confirmation'), correlationId: req.correlationId });
    return res.status(data.replayed ? 200 : 201).json({ data });
  }),
];

export const receiptUsersImportRoute = [...usersImportAccess.authenticate, limit, readIdempotencyKey,
  importEndpoint('ERRORS.USERS_IMPORT.RECEIPT_FAILED', async (req, res) => {
    const data = await lookupUsersImportReceipt(req.user, req.importKeyDigest);
    return res.status(200).json({ data });
  }),
];
