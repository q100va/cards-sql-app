import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { z } from 'zod';
import { homesImportCommitResponseSchema, homesImportReceiptResponseSchema } from '../../../../shared/schemas/homes-import-commit.schema';
import { homesImportPreviewResponseSchema, type HomesImportPreviewResponse } from '../../../../shared/schemas/homes-import-preview.schema';
import { catalogueImportErrors, privateImportPost, type ImportErrors } from './private-import-http';

export type HomesImportPreview = HomesImportPreviewResponse['data'];
export type HomesImportResult = z.infer<typeof homesImportReceiptResponseSchema>['data'];
export type HomesPreviewOffsets = { homeOffset: number; partnerOffset: number; issueOffset: number };

const errors: ImportErrors = {
  ...catalogueImportErrors('HOMES_IMPORT'),
  'ERRORS.HOMES_IMPORT.RESOLUTIONS_UNAVAILABLE': { status: 503, message: 'RESOLUTIONS_UNAVAILABLE', refresh: true },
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
