import { Component, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialogModule } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslatePipe } from '@ngx-translate/core';
import type { AuthUser } from '../../../../shared/schemas/auth.schema';
import { defaultHomesImportLimits } from '../../../../shared/schemas/homes-import.schema';
import { canImportHomes } from '../../guards/import-permissions';
import { HomesImportApi, type HomesImportPreview, type HomesImportResult, type HomesPreviewOffsets } from './homes-import-api.service';
import { HomesImportPreviewComponent, type HomesPreviewSummary } from './homes-import-preview.component';
import { ImportCountsComponent } from './import-counts.component';
import { ImportFileComponent } from './import-file.component';
import { ImportWorkflow } from './import-workflow';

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
    ImportFileComponent, HomesImportPreviewComponent, ImportCountsComponent],
  templateUrl: './homes-import.component.html',
  styleUrl: './users-import.component.css',
})
export class HomesImportComponent extends ImportWorkflow<HomesImportPreview, HomesImportResult> {
  protected readonly api = inject(HomesImportApi);
  protected readonly entity = 'homes';
  protected readonly maxBytes = defaultHomesImportLimits.maxBytes;
  private readonly user = toSignal(this.auth.currentUser$, { initialValue: null });
  protected readonly hasAccess = computed(() => canImportHomes(this.auth, this.user()));
  private readonly ownActor = computed(() => this.eligibleActor(this.user()));

  constructor() {
    super();
    effect(() => this.setActor(this.ownActor()));
  }

  protected override eligibleActor(user: AuthUser | null): number | null {
    return user && canImportHomes(this.auth, user) ? user.id : null;
  }

  protected validRecordCount(summary: HomesPreviewSummary): number {
    return summary.source.eligibleForWriteRecords;
  }

  protected changePage(offsets: HomesPreviewOffsets): void {
    this.loadPreview(file => this.api.preview(file, offsets), ({ confirmation, ...summary }) => {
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

  protected feedbackLabel(code: string): string {
    switch (code) {
      case 'DISABLED': case 'ACCESS': case 'FILE_TOO_LARGE': case 'MAINTENANCE_REQUIRED':
      case 'ALREADY_IMPORTED': case 'IDEMPOTENCY_CONFLICT': case 'RESOLUTIONS_UNAVAILABLE':
      case 'TIMED_OUT': case 'RECEIPT_NOT_VERIFIED':
        return `DATA_IMPORT.HOMES_FEEDBACK.${code}`;
      default:
        return `DATA_IMPORT.FEEDBACK.${code}`;
    }
  }
}
