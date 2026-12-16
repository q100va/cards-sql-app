import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { z } from 'zod';
import { seniorsImportCommitResponseSchema, seniorsImportReceiptResponseSchema } from '../../../../shared/schemas/seniors-import-commit.schema';
import { seniorsImportPreviewResponseSchema } from '../../../../shared/schemas/seniors-import-preview.schema';
import { catalogueImportErrors, privateImportPost } from './private-import-http';

export type SeniorsImportPreview = z.infer<typeof seniorsImportPreviewResponseSchema>['data'];
export type SeniorsImportResult = z.infer<typeof seniorsImportReceiptResponseSchema>['data'];

const errors = catalogueImportErrors('SENIORS_IMPORT');

@Injectable({ providedIn: 'root' })
export class SeniorsImportApi {
  private readonly http = inject(HttpClient);

  preview(file: File, issueOffset?: number) {
    return privateImportPost(this.http, 'seniors', 'preview', file, { 'Content-Type': 'application/json' },
      seniorsImportPreviewResponseSchema, errors, undefined, issueOffset === undefined ? undefined : { issueOffset });
  }

  commit(file: File, confirmation: string, key: string) {
    return privateImportPost(this.http, 'seniors', 'commit', file, {
      'Content-Type': 'application/json', 'Import-Confirmation': confirmation, 'Idempotency-Key': key,
    }, seniorsImportCommitResponseSchema, errors, (status, data) => status === (data.replayed ? 200 : 201));
  }

  receipt(key: string) {
    return privateImportPost(this.http, 'seniors', 'receipt', null, { 'Idempotency-Key': key }, seniorsImportReceiptResponseSchema, errors);
  }
}
