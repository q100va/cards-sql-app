import { Component, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialogModule } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import fileSaver from 'file-saver';
import type { AuthUser } from '../../../../shared/schemas/auth.schema';
import { defaultHomesImportLimits } from '../../../../shared/schemas/homes-import.schema';
import { defaultSeniorsImportLimits } from '../../../../shared/schemas/seniors-import-preview.schema';
import { canImportHomes, canImportSeniors } from '../../guards/import-permissions';
import { HomesImportApi, type HomesImportPreview, type HomesImportResult, type HomesPreviewOffsets } from './homes-import-api.service';
import { HomesImportPreviewComponent, type HomesPreviewSummary } from './homes-import-preview.component';
import { ImportCountsComponent } from './import-counts.component';
import { ImportFileComponent } from './import-file.component';
import { ImportPagesComponent } from './import-pages.component';
import { ImportWorkflow } from './import-workflow';
import { SeniorsImportApi, type SeniorsImportPreview, type SeniorsImportResult } from './seniors-import-api.service';

type CataloguePreview = HomesImportPreview | SeniorsImportPreview;
type CatalogueSummary = HomesPreviewSummary | Omit<SeniorsImportPreview, 'confirmation'>;
type CatalogueResult = HomesImportResult | SeniorsImportResult;

function reviewedState(token: string | undefined): string | null {
  if (!token) return null;
  try {
    // Compare pages only. The server verifies the signature and all claims at Commit.
    const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    const { reviewedState, environment, credentialVersion, policyVersion } = JSON.parse(atob(payload));
    if (typeof reviewedState === 'string' && /^[a-f0-9]{64}$/.test(reviewedState)) {
      return JSON.stringify([reviewedState, environment, credentialVersion, policyVersion]);
    }
  } catch { /* An unreadable page confirmation cannot establish equivalence. */ }
  return null;
}

@Component({
  imports: [MatButtonModule, MatCardModule, MatDialogModule, MatProgressBarModule, TranslatePipe,
    ImportFileComponent, HomesImportPreviewComponent, ImportCountsComponent, ImportPagesComponent],
  templateUrl: './catalogue-import.component.html',
  styleUrls: ['./users-import.component.css', './import-preview-table.css'],
})
export class CatalogueImportComponent extends ImportWorkflow<CataloguePreview, CatalogueResult> {
  protected readonly entity = inject(ActivatedRoute).snapshot.data['importEntity'] === 'seniors' ? 'seniors' : 'homes';
  protected readonly isSeniors = this.entity === 'seniors';
  private readonly homesApi = inject(HomesImportApi);
  private readonly seniorsApi = inject(SeniorsImportApi);
  protected readonly api = this.isSeniors ? this.seniorsApi : this.homesApi;
  protected readonly maxBytes = (this.isSeniors ? defaultSeniorsImportLimits : defaultHomesImportLimits).maxBytes;
  protected readonly labels = this.isSeniors ? 'DATA_IMPORT.SENIORS' : 'DATA_IMPORT.HOMES';
  private readonly user = toSignal(this.auth.currentUser$, { initialValue: null });
  private readonly ownActor = computed(() => this.eligibleActor(this.user()));
  protected readonly hasAccess = computed(() => this.ownActor() !== null);

  constructor() {
    super();
    effect(() => this.setActor(this.ownActor()));
  }

  protected override eligibleActor(user: AuthUser | null): number | null {
    const allows = this.isSeniors ? canImportSeniors : canImportHomes;
    return user && allows(this.auth, user) ? user.id : null;
  }

  protected isHomesPreview(summary: CatalogueSummary): summary is HomesPreviewSummary {
    return 'source' in summary;
  }

  protected validRecordCount(summary: CatalogueSummary): number {
    return this.isHomesPreview(summary) ? summary.source.eligibleForWriteRecords : summary.counts.eligibleRecords;
  }

  protected changePage(offset: HomesPreviewOffsets | number): void {
    this.loadPreview(file => typeof offset === 'number' ? this.seniorsApi.preview(file, offset) : this.homesApi.preview(file, offset),
      ({ confirmation, ...summary }) => {
        const original = reviewedState(this.confirmation()?.token);
        const next = reviewedState(confirmation?.token);
        if (this.hasConfirmation() && (!original || original !== next)) {
          this.clearPreview();
          this.notice.set('FRESH_PREVIEW');
          return;
        }
        this.preview.set(summary);
      });
  }

  protected finish(): void {
    this.result.set(null);
  }

  protected downloadReceipt(): void {
    const result = this.result();
    if (result?.receipt.entityType !== 'seniors' ||
        this.eligibleActor(this.auth.getCurrentUserSnapshot()) !== result.receipt.actorUserId) return;
    const { receipt, counts } = result;
    fileSaver.saveAs(new Blob([JSON.stringify({ receipt, counts }, null, 2) + '\n'], { type: 'application/json' }),
      `seniors-import-receipt-${receipt.id}.json`);
  }

  protected feedbackLabel(code: string): string {
    switch (code) {
      case 'DISABLED': case 'ACCESS': case 'FILE_TOO_LARGE':
        return `${this.labels}_FEEDBACK.${code}`;
      case 'MAINTENANCE_REQUIRED':
      case 'ALREADY_IMPORTED': case 'IDEMPOTENCY_CONFLICT': case 'RESOLUTIONS_UNAVAILABLE':
      case 'TIMED_OUT': case 'RECEIPT_NOT_VERIFIED':
        return `DATA_IMPORT.HOMES_FEEDBACK.${code}`;
      default:
        return `DATA_IMPORT.FEEDBACK.${code}`;
    }
  }
}
