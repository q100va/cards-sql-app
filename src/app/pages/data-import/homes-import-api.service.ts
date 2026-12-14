import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { z } from 'zod';
import { homesImportCommitResponseSchema, homesImportReceiptResponseSchema } from '../../../../shared/schemas/homes-import-commit.schema';
import { homesImportPreviewResponseSchema, type HomesImportPreviewResponse } from '../../../../shared/schemas/homes-import-preview.schema';
import { privateImportPost, type ImportErrors } from './private-import-http';

export type HomesImportPreview = HomesImportPreviewResponse['data'];
export type HomesImportResult = z.infer<typeof homesImportReceiptResponseSchema>['data'];
export type HomesPreviewOffsets = { homeOffset: number; partnerOffset: number; issueOffset: number };

const errors: ImportErrors = {
  'ERRORS.HOMES_IMPORT.DISABLED': { status: 403, message: 'DISABLED', refresh: true },
  'ERRORS.HOMES_IMPORT.MAINTENANCE_REQUIRED': { status: 403, message: 'MAINTENANCE_REQUIRED', refresh: true },
  'ERRORS.HOMES_IMPORT.INVALID_CONFIRMATION': { status: 400, message: 'FRESH_PREVIEW', refresh: true },
  'ERRORS.HOMES_IMPORT.STALE_PREVIEW': { status: 409, message: 'FRESH_PREVIEW', refresh: true },
  'ERRORS.HOMES_IMPORT.CONFIRMATION_EXPIRED': { status: 409, message: 'EXPIRED', refresh: true },
  'ERRORS.HOMES_IMPORT.ALREADY_IMPORTED': { status: 409, message: 'ALREADY_IMPORTED', refresh: true },
  'ERRORS.HOMES_IMPORT.IDEMPOTENCY_CONFLICT': { status: 409, message: 'IDEMPOTENCY_CONFLICT', refresh: true },
  'ERRORS.HOMES_IMPORT.INVALID_UTF8': { status: 400, message: 'INVALID_UTF8', refresh: true },
  'ERRORS.HOMES_IMPORT.INVALID_UPLOAD': { status: 400, message: 'INVALID_SOURCE', refresh: true },
  'ERRORS.HOMES_IMPORT.UNSUPPORTED_MEDIA': { status: 415, message: 'INVALID_SOURCE', refresh: true },
  'ERRORS.HOMES_IMPORT.INVALID_IDEMPOTENCY_KEY': { status: 400, message: 'REQUEST_FAILED' },
  'IMPORT.FILE_TOO_LARGE': { status: 413, message: 'FILE_TOO_LARGE', refresh: true },
  'ERRORS.HOMES_IMPORT.CONFIRMATION_UNAVAILABLE': { status: 503, message: 'CONFIGURATION', refresh: true },
  'ERRORS.HOMES_IMPORT.RESOLUTIONS_UNAVAILABLE': { status: 503, message: 'RESOLUTIONS_UNAVAILABLE', refresh: true },
  'ERRORS.TOO_MANY_ATTEMPTS': { status: 429, message: 'BUSY' },
  'ERRORS.HOMES_IMPORT.BUSY': { status: 409, message: 'BUSY' },
  'ERRORS.HOMES_IMPORT.TIMED_OUT': { status: 503, message: 'TIMED_OUT', refresh: true },
  'ERRORS.HOMES_IMPORT.RECEIPT_NOT_FOUND': { status: 404, message: 'RECEIPT_NOT_FOUND' },
  'ERRORS.HOMES_IMPORT.RECEIPT_NOT_VERIFIED': { status: 503, message: 'RECEIPT_NOT_VERIFIED', uncertain: true },
};

@Injectable({ providedIn: 'root' })
export class HomesImportApi {
  private readonly http = inject(HttpClient);

  preview(file: File, offsets?: HomesPreviewOffsets) {
    return privateImportPost(this.http, 'homes', 'preview', file, { 'Content-Type': 'application/json' },
      homesImportPreviewResponseSchema, errors, undefined, offsets);
  }

  commit(file: File, confirmation: string, key: string) {
    return privateImportPost(this.http, 'homes', 'commit', file, {
      'Content-Type': 'application/json', 'Import-Confirmation': confirmation, 'Idempotency-Key': key,
    }, homesImportCommitResponseSchema, errors, (status, data) => status === (data.replayed ? 200 : 201));
  }

  receipt(key: string) {
    return privateImportPost(this.http, 'homes', 'receipt', null, { 'Idempotency-Key': key }, homesImportReceiptResponseSchema, errors);
  }
}
