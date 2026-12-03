import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, map, Observable, throwError } from 'rxjs';
import type { z } from 'zod';
import {
  usersImportCommitResponseSchema, usersImportPreviewResponseSchema, usersImportReceiptResponseSchema,
} from '../../../../shared/schemas/users-import.schema';
import { environment } from '../../../environments/environment';

export type UsersImportPreview = z.infer<typeof usersImportPreviewResponseSchema>['data'];
export type UsersImportCommit = z.infer<typeof usersImportCommitResponseSchema>['data'];
export type ImportedCredential = Extract<UsersImportCommit, { replayed: false }>['credentials'][number];

const errors: Record<string, { status: number; message: string; refresh?: boolean }> = {
  'ERRORS.USERS_IMPORT.DISABLED': { status: 403, message: 'DISABLED', refresh: true },
  'ERRORS.USERS_IMPORT.INVALID_CONFIRMATION': { status: 400, message: 'FRESH_PREVIEW', refresh: true },
  'ERRORS.USERS_IMPORT.STALE_PREVIEW': { status: 409, message: 'FRESH_PREVIEW', refresh: true },
  'ERRORS.USERS_IMPORT.CONFIRMATION_EXPIRED': { status: 409, message: 'EXPIRED', refresh: true },
  'ERRORS.USERS_IMPORT.USERNAME_CONFLICT': { status: 409, message: 'USERNAME_CONFLICT', refresh: true },
  'ERRORS.USERS_IMPORT.INVALID_SOURCE': { status: 422, message: 'INVALID_SOURCE', refresh: true },
  'ERRORS.USERS_IMPORT.INVALID_UTF8': { status: 400, message: 'INVALID_UTF8', refresh: true },
  'ERRORS.USERS_IMPORT.INVALID_UPLOAD': { status: 400, message: 'INVALID_SOURCE', refresh: true },
  'ERRORS.USERS_IMPORT.UNSUPPORTED_MEDIA': { status: 415, message: 'INVALID_SOURCE', refresh: true },
  'ERRORS.USERS_IMPORT.INVALID_IDEMPOTENCY_KEY': { status: 400, message: 'REQUEST_FAILED' },
  'IMPORT.FILE_TOO_LARGE': { status: 413, message: 'FILE_TOO_LARGE', refresh: true },
  'ERRORS.USERS_IMPORT.CONFIRMATION_UNAVAILABLE': { status: 503, message: 'CONFIGURATION', refresh: true },
  'ERRORS.TOO_MANY_ATTEMPTS': { status: 429, message: 'BUSY' },
  'ERRORS.USERS_IMPORT.BUSY': { status: 429, message: 'BUSY' },
  'ERRORS.USERS_IMPORT.RECEIPT_NOT_FOUND': { status: 404, message: 'RECEIPT_NOT_FOUND' },
};

export class ImportRequestFailure {
  constructor(readonly messageKey: string, readonly uncertain = false, readonly refresh = false) {}
}

function privateFailure(error: unknown, commit: boolean): ImportRequestFailure {
  if (error instanceof HttpErrorResponse) {
    const code: unknown = error.error?.code;
    const known = typeof code === 'string' && Object.hasOwn(errors, code) ? errors[code] : undefined;
    if (known?.status === error.status) return new ImportRequestFailure(known.message, false, known.refresh);
    if (error.status === 401 || error.status === 403) return new ImportRequestFailure('ACCESS', false, true);
  }
  return new ImportRequestFailure(commit ? 'UNCERTAIN' : 'REQUEST_FAILED', commit);
}

@Injectable({ providedIn: 'root' })
export class UsersImportApi {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/api/users/import`;

  preview(file: File): Observable<UsersImportPreview> {
    return this.post('preview', file, { 'Content-Type': 'application/json' }, usersImportPreviewResponseSchema);
  }

  commit(file: File, confirmation: string, key: string): Observable<UsersImportCommit> {
    return this.post('commit', file, {
      'Content-Type': 'application/json', 'Import-Confirmation': confirmation, 'Idempotency-Key': key,
    }, usersImportCommitResponseSchema, (status, data) => status === (data.replayed ? 200 : 201));
  }

  receipt(key: string) {
    return this.post('receipt', null, { 'Idempotency-Key': key }, usersImportReceiptResponseSchema);
  }

  private post<T>(path: 'preview' | 'commit' | 'receipt', body: File | null, headers: Record<string, string>,
    schema: z.ZodType<{ data: T }>, acceptsStatus: (status: number, data: T) => boolean = status => status === 200): Observable<T> {
    // A File is a Blob and HttpClient sends it as-is. This path avoids generic response diagnostics.
    return this.http.post<unknown>(`${this.url}/${path}`, body, { headers, observe: 'response' }).pipe(
      map(({ status, body: payload }) => {
        const parsed = schema.safeParse(payload);
        if (!parsed.success || !acceptsStatus(status, parsed.data.data)) throw new Error('Unexpected import response');
        return parsed.data.data;
      }),
      catchError(error => throwError(() => privateFailure(error, path === 'commit'))),
    );
  }
}
