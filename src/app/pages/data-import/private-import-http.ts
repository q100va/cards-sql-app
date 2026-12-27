import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { catchError, map, Observable, throwError } from 'rxjs';
import type { z } from 'zod';
import { environment } from '../../../environments/environment';
import type { ImportEntity } from './pending-import';

type ImportAction = 'preview' | 'commit' | 'receipt';
export type ImportErrors = Record<string, { status: number; message: string; refresh?: boolean; uncertain?: boolean }>;

export function catalogueImportErrors(namespace: 'HOMES_IMPORT' | 'SENIORS_IMPORT' | 'VOLUNTEERS_IMPORT'): ImportErrors {
  const prefix = `ERRORS.${namespace}.`;
  return {
    [prefix + 'DISABLED']: { status: 403, message: 'DISABLED', refresh: true },
    ...(namespace !== 'HOMES_IMPORT' && {
      [prefix + 'MAINTENANCE_REQUIRED']: { status: 403, message: 'MAINTENANCE_REQUIRED', refresh: true },
    }),
    [prefix + 'INVALID_CONFIRMATION']: { status: 400, message: 'FRESH_PREVIEW', refresh: true },
    [prefix + 'STALE_PREVIEW']: { status: 409, message: 'FRESH_PREVIEW', refresh: true },
    [prefix + 'CONFIRMATION_EXPIRED']: { status: 409, message: 'EXPIRED', refresh: true },
    [prefix + 'ALREADY_IMPORTED']: { status: 409, message: 'ALREADY_IMPORTED', refresh: true },
    [prefix + 'IDEMPOTENCY_CONFLICT']: { status: 409, message: 'IDEMPOTENCY_CONFLICT', refresh: true },
    [prefix + 'INVALID_UTF8']: { status: 400, message: 'INVALID_UTF8', refresh: true },
    [prefix + 'INVALID_UPLOAD']: { status: 400, message: 'INVALID_SOURCE', refresh: true },
    [prefix + 'UNSUPPORTED_MEDIA']: { status: 415, message: 'INVALID_SOURCE', refresh: true },
    [prefix + 'INVALID_IDEMPOTENCY_KEY']: { status: 400, message: 'REQUEST_FAILED' },
    [prefix + 'CONFIRMATION_UNAVAILABLE']: { status: 503, message: 'CONFIGURATION', refresh: true },
    [prefix + 'BUSY']: { status: 409, message: 'BUSY' },
    [prefix + 'TIMED_OUT']: { status: 503, message: 'TIMED_OUT', refresh: true },
    [prefix + 'RECEIPT_NOT_FOUND']: { status: 404, message: 'RECEIPT_NOT_FOUND' },
    [prefix + 'RECEIPT_NOT_VERIFIED']: { status: 503, message: 'RECEIPT_NOT_VERIFIED', uncertain: true },
    'IMPORT.FILE_TOO_LARGE': { status: 413, message: 'FILE_TOO_LARGE', refresh: true },
    'ERRORS.TOO_MANY_ATTEMPTS': { status: 429, message: 'BUSY' },
  };
}

export class ImportRequestFailure {
  constructor(readonly messageKey: string, readonly uncertain = false, readonly refresh = false) {}
}

export function privateImportPost<T>(http: HttpClient, entity: ImportEntity, action: ImportAction, body: File | null,
  headers: Record<string, string>, schema: z.ZodType<{ data: T }>, errors: ImportErrors,
  acceptsStatus: (status: number, data: T) => boolean = status => status === 200,
  params?: Record<string, number>,
): Observable<T> {
  const url = `${environment.apiUrl}/api/${entity}/import/${action}`;
  // HttpClient sends a File as a Blob. The private route also opts out of diagnostics and automatic auth replay.
  return http.post<unknown>(url, body, { headers, observe: 'response', params }).pipe(
    map(({ status, body: payload }) => {
      const parsed = schema.safeParse(payload);
      if (!parsed.success || !acceptsStatus(status, parsed.data.data)) throw new Error('Unexpected import response');
      return parsed.data.data;
    }),
    catchError(error => {
      if (error instanceof HttpErrorResponse) {
        const code: unknown = error.error?.code;
        const known = typeof code === 'string' && Object.hasOwn(errors, code) ? errors[code] : undefined;
        if (known?.status === error.status) {
          return throwError(() => new ImportRequestFailure(known.message, action === 'commit' && known.uncertain, known.refresh));
        }
        if (error.status === 401 || error.status === 403) return throwError(() => new ImportRequestFailure('ACCESS', false, true));
      }
      const commit = action === 'commit';
      return throwError(() => new ImportRequestFailure(commit ? 'UNCERTAIN' : 'REQUEST_FAILED', commit));
    }),
  );
}
