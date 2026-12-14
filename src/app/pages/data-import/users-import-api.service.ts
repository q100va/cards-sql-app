import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, type Observable } from 'rxjs';
import type { z } from 'zod';
import {
  usersImportCommitResponseSchema, usersImportPreviewResponseSchema, usersImportReceiptResponseSchema,
} from '../../../../shared/schemas/users-import.schema';
import { privateImportPost, type ImportErrors } from './private-import-http';

export type UsersImportPreview = z.infer<typeof usersImportPreviewResponseSchema>['data'];
export type UsersImportCommit = z.infer<typeof usersImportCommitResponseSchema>['data'];
export type ImportedCredential = Extract<UsersImportCommit, { replayed: false }>['credentials'][number];

const errors: ImportErrors = {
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

@Injectable({ providedIn: 'root' })
export class UsersImportApi {
  private readonly http = inject(HttpClient);

  preview(file: File): Observable<UsersImportPreview> {
    return privateImportPost(this.http, 'users', 'preview', file, { 'Content-Type': 'application/json' }, usersImportPreviewResponseSchema, errors);
  }

  commit(file: File, confirmation: string, key: string) {
    return privateImportPost(this.http, 'users', 'commit', file, {
      'Content-Type': 'application/json', 'Import-Confirmation': confirmation, 'Idempotency-Key': key,
    }, usersImportCommitResponseSchema, errors, (status, data) => status === (data.replayed ? 200 : 201)).pipe(
      map(data => ({ receipt: data.receipt, credentials: data.replayed ? null : data.credentials })),
    );
  }

  receipt(key: string) {
    return privateImportPost(this.http, 'users', 'receipt', null, { 'Idempotency-Key': key }, usersImportReceiptResponseSchema, errors).pipe(
      map(receipt => ({ receipt, credentials: null })),
    );
  }
}
