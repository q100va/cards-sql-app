import { raw } from 'express';
import { consumeCredentialLimit } from '../security/credential-limit.js';
import CustomError from '../shared/customError.js';
import { digest } from './confirmation.js';

const jsonMediaType = /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function boundedImportUpload(limit, errorNamespace = 'ERRORS.USERS_IMPORT') {
  const parse = raw({ type: () => true, limit, inflate: false });
  return (req, res, next) => {
    const encoding = req.get('Content-Encoding')?.trim().toLowerCase();
    if (!jsonMediaType.test(req.get('Content-Type') ?? '') || (encoding && encoding !== 'identity')) {
      return next(new CustomError(`${errorNamespace}.UNSUPPORTED_MEDIA`, 415));
    }
    return parse(req, res, error => {
      if (!error) {
        if (!Buffer.isBuffer(req.body)) req.body = Buffer.alloc(0);
        return next();
      }
      if (error.type === 'entity.too.large') return next(new CustomError('IMPORT.FILE_TOO_LARGE', 413));
      return next(new CustomError(`${errorNamespace}.INVALID_UPLOAD`, 400));
    });
  };
}

export function readImportText(body, errorNamespace = 'ERRORS.USERS_IMPORT') {
  try {
    return utf8.decode(body);
  } catch {
    throw new CustomError(`${errorNamespace}.INVALID_UTF8`, 400);
  }
}

export function limitImports(actorLimiter, ipLimiter) {
  return async (req, res, next) => {
    try {
      await consumeCredentialLimit(actorLimiter, String(req.user.id), res);
      await consumeCredentialLimit(ipLimiter, req.ip ?? 'unknown', res);
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export function importIdempotencyKey(errors = 'ERRORS.USERS_IMPORT') {
  return (req, _res, next) => {
    const key = req.get('Idempotency-Key');
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(key ?? '')) {
      return next(new CustomError(`${errors}.INVALID_IDEMPOTENCY_KEY`, 400));
    }
    req.importKeyDigest = digest(key);
    return next();
  };
}

export const readIdempotencyKey = importIdempotencyKey();

export function emptyImportBody(errors) {
  return (req, _res, next) => {
    const length = req.get('Content-Length');
    if (req.get('Transfer-Encoding') || (length && !/^0+$/.test(length))) {
      return next(new CustomError(`${errors}.INVALID_UPLOAD`, 400));
    }
    return next();
  };
}

export function importEndpoint(fallbackCode, handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (error) {
      return next(error instanceof CustomError ? error : new CustomError(fallbackCode, 500));
    }
  };
}
