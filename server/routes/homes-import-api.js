import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { defaultHomesImportLimits } from '../../shared/dist/schemas/homes-import.schema.js';
import { homesImportPreviewQuerySchema } from '../../shared/dist/schemas/homes-import-preview.schema.js';
import { previewHomesImport } from '../controllers/preview-homes-import.js';
import { commitHomesImport, recoverHomesImport } from '../controllers/commit-homes-import.js';
import { homesImportAccess, homesImportBinding } from '../import/homes-access.js';
import { homePartnerResolutionMaxBytes } from '../import/home-partner-resolutions.js';
import { digest } from '../import/confirmation.js';
import { boundedImportUpload, importEndpoint, importIdempotencyKey, limitImports, readImportText } from '../import/transport.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { homesImportActorLimiter, homesImportIpLimiter } from '../security/rate-limit.js';
import CustomError from '../shared/customError.js';

const errors = 'ERRORS.HOMES_IMPORT';
const readUpload = boundedImportUpload(defaultHomesImportLimits.maxBytes, errors);
const limit = limitImports(homesImportActorLimiter, homesImportIpLimiter);
const readIdempotencyKey = importIdempotencyKey(errors);
const recoveryGuards = [...homesImportAccess.authenticate, limit, readIdempotencyKey];

const resolutionsUnavailable = () => new CustomError(`${errors}.RESOLUTIONS_UNAVAILABLE`, 503);

function requireEmptyBody(req, _res, next) {
  const length = req.get('Content-Length');
  if (req.get('Transfer-Encoding') || (length && !/^0+$/.test(length))) {
    return next(new CustomError(`${errors}.INVALID_UPLOAD`, 400));
  }
  return next();
}

async function readResolutionBytes() {
  let file;
  try {
    file = await open(process.env.HOMES_IMPORT_RESOLUTION_FILE, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    const info = await file.stat();
    if (!info.isFile() || info.size > homePartnerResolutionMaxBytes) throw resolutionsUnavailable();
    const bytes = Buffer.alloc(homePartnerResolutionMaxBytes + 1);
    let size = 0;
    while (size < bytes.length) {
      const { bytesRead } = await file.read(bytes, size, bytes.length - size, null);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > homePartnerResolutionMaxBytes) throw resolutionsUnavailable();
    return bytes.subarray(0, size);
  } finally {
    if (file) await file.close();
  }
}

async function readResolutions() {
  const expected = process.env.HOMES_IMPORT_RESOLUTION_SHA256;
  if (!/^[a-f0-9]{64}$/.test(expected ?? '')) throw resolutionsUnavailable();
  let timer;
  try {
    const bytes = await Promise.race([readResolutionBytes(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(resolutionsUnavailable()), 3_000).unref();
    })]);
    if (digest(bytes) !== expected || process.env.HOMES_IMPORT_RESOLUTION_SHA256 !== expected) throw resolutionsUnavailable();
    return bytes;
  } catch {
    throw resolutionsUnavailable();
  } finally {
    clearTimeout(timer);
  }
}

export const previewHomesImportRoute = [...homesImportAccess.authenticate,
  (_req, _res, next) => { homesImportAccess.assertEnabled(); next(); }, limit,
  validateRequest(homesImportPreviewQuerySchema, 'query'), readUpload,
  importEndpoint(`${errors}.PREVIEW_FAILED`, async (req, res) => {
    readImportText(req.body, errors); // Validate UTF-8 without changing the uploaded bytes.
    const binding = homesImportBinding(req.user, digest(req.body));
    const data = await previewHomesImport(req.body, await readResolutions(), req.user, binding, req.query, req.get('x-lang'));
    res.status(200).json({ data });
  }),
];

export const commitHomesImportRoute = [...recoveryGuards, readUpload,
  importEndpoint(`${errors}.COMMIT_FAILED`, async (req, res) => {
    const data = await commitHomesImport({ actor: req.user, bytes: req.body,
      idempotencyKeyDigest: req.importKeyDigest, token: req.get('Import-Confirmation'), correlationId: req.correlationId,
      loadResolutions: readResolutions });
    res.status(data.replayed ? 200 : 201).json({ data });
  }),
];

export const receiptHomesImportRoute = [...recoveryGuards, requireEmptyBody,
  importEndpoint(`${errors}.RECEIPT_FAILED`, async (req, res) => {
    const data = await recoverHomesImport(req.user, req.importKeyDigest);
    res.status(200).json({ data });
  }),
];
