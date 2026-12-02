import { raw } from 'express';
import { defaultUsersImportLimits, parseUsersImportSource } from '../../shared/dist/schemas/users-import.schema.js';
import { previewUsersImport } from '../controllers/preview-users-import.js';
import requireAuth from '../middlewares/check-auth.js';
import { requireAll } from '../middlewares/require-permission.js';
import { consumeCredentialLimit } from '../security/credential-limit.js';
import { usersImportActorLimiter, usersImportIpLimiter } from '../security/rate-limit.js';
import CustomError from '../shared/customError.js';
import { IMPORT_USERS_OPERATION } from '../shared/operations.js';

const jsonMediaType = /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i;
const parseRawBody = raw({ type: () => true, limit: defaultUsersImportLimits.maxBytes, inflate: false });
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function requireEnabled(_req, _res, next) {
  return next(process.env.USERS_IMPORT_ENABLED === 'true' ? undefined :
    new CustomError('ERRORS.USERS_IMPORT.DISABLED', 403));
}

async function limitPreview(req, res, next) {
  try {
    await consumeCredentialLimit(usersImportActorLimiter, String(req.user.id), res);
    await consumeCredentialLimit(usersImportIpLimiter, req.ip ?? 'unknown', res);
    return next();
  } catch (error) {
    return next(error);
  }
}

function readUpload(req, res, next) {
  const encoding = req.get('Content-Encoding')?.trim().toLowerCase();
  if (!jsonMediaType.test(req.get('Content-Type') ?? '') || (encoding && encoding !== 'identity')) {
    return next(new CustomError('ERRORS.USERS_IMPORT.UNSUPPORTED_MEDIA', 415));
  }
  return parseRawBody(req, res, error => {
    if (!error) return next();
    if (error.type === 'entity.too.large') return next(new CustomError('IMPORT.FILE_TOO_LARGE', 413));
    return next(new CustomError('ERRORS.USERS_IMPORT.INVALID_UPLOAD', 400));
  });
}

async function preview(req, res, next) {
  let text;
  try {
    text = utf8.decode(Buffer.isBuffer(req.body) ? req.body : undefined);
  } catch {
    return next(new CustomError('ERRORS.USERS_IMPORT.INVALID_UTF8', 400));
  }

  try {
    const source = parseUsersImportSource(text);
    const data = await previewUsersImport(source, req.user);
    return res.status(200).json({ data });
  } catch (error) {
    return next(error instanceof CustomError ? error : new CustomError('ERRORS.USERS_IMPORT.PREVIEW_FAILED', 500));
  }
}

export default [requireAuth, requireAll(IMPORT_USERS_OPERATION, 'ADD_NEW_USER'), requireEnabled, limitPreview, readUpload, preview];
