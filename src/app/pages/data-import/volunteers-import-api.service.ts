import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map } from 'rxjs';
import { volunteersImportCommitResponseSchema, volunteersImportReceiptResponseSchema, type VolunteersImportReceiptResponse }
  from '../../../../shared/schemas/volunteers-import-commit.schema';
import { volunteersImportPreviewResponseSchema, type VolunteersImportPreviewResponse }
  from '../../../../shared/schemas/volunteers-import-preview.schema';
import { catalogueImportErrors, privateImportPost, type ImportErrors } from './private-import-http';

export type VolunteersImportPreview = VolunteersImportPreviewResponse['data'];
export type VolunteersImportResult = VolunteersImportReceiptResponse['data'];

const errors: ImportErrors = {
  ...catalogueImportErrors('VOLUNTEERS_IMPORT'),
  'ERRORS.VOLUNTEERS_IMPORT.MANUAL_GEOGRAPHY_ACKNOWLEDGEMENT_REQUIRED': {
    status: 409, message: 'MANUAL_GEOGRAPHY_ACKNOWLEDGEMENT_REQUIRED', refresh: true,
  },
  'ERRORS.VOLUNTEERS_IMPORT.DATABASE_WORKLOAD_LIMIT': { status: 503, message: 'DATABASE_WORKLOAD_LIMIT', refresh: true },
};

@Injectable({ providedIn: 'root' })
export class VolunteersImportApi {
  private readonly http = inject(HttpClient);

  preview(file: File, issueOffset?: number) {
    return privateImportPost(this.http, 'volunteers', 'preview', file, { 'Content-Type': 'application/json' },
      volunteersImportPreviewResponseSchema, errors, undefined, issueOffset === undefined ? undefined : { issueOffset }).pipe(
      map(preview => preview.counts.blockingIssues > 0 ?
        { ...preview, eligibleForConfirmation: false, confirmation: undefined } : preview),
    );
  }

  commit(file: File, confirmation: string, key: string, acknowledgedManualGeography: boolean) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json', 'Import-Confirmation': confirmation, 'Idempotency-Key': key,
    };
    if (acknowledgedManualGeography) headers['Import-Acknowledge-Manual-Geography'] = 'true';
    return privateImportPost(this.http, 'volunteers', 'commit', file, headers, volunteersImportCommitResponseSchema, errors,
      (status, data) => status === (data.replayed ? 200 : 201));
  }

  receipt(key: string) {
    return privateImportPost(this.http, 'volunteers', 'receipt', null, { 'Idempotency-Key': key },
      volunteersImportReceiptResponseSchema, errors);
  }
}
