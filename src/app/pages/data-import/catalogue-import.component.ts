import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialogModule } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import fileSaver from 'file-saver';
import type { AuthUser } from '../../../../shared/schemas/auth.schema';
import { defaultHomesImportLimits } from '../../../../shared/schemas/homes-import.schema';
import { defaultSeniorsImportLimits } from '../../../../shared/schemas/seniors-import-preview.schema';
import { defaultVolunteersImportLimits } from '../../../../shared/schemas/volunteers-import.schema';
import { canImportHomes, canImportSeniors, canImportVolunteers } from '../../guards/import-permissions';
import { HomesImportApi, type HomesImportPreview, type HomesImportResult, type HomesPreviewOffsets } from './homes-import-api.service';
import { HomesImportPreviewComponent, type HomesPreviewSummary } from './homes-import-preview.component';
import { ImportCountsComponent } from './import-counts.component';
import { ImportFileComponent } from './import-file.component';
import { ImportPagesComponent } from './import-pages.component';
import { ImportWorkflow } from './import-workflow';
import { SeniorsImportApi, type SeniorsImportPreview, type SeniorsImportResult } from './seniors-import-api.service';
import { VolunteersImportApi, type VolunteersImportPreview, type VolunteersImportResult } from './volunteers-import-api.service';

type CataloguePreview = HomesImportPreview | SeniorsImportPreview | VolunteersImportPreview;
type CatalogueSummary = HomesPreviewSummary | Omit<SeniorsImportPreview, 'confirmation'> | Omit<VolunteersImportPreview, 'confirmation'>;
type CatalogueResult = HomesImportResult | SeniorsImportResult | VolunteersImportResult;
const access = { homes: canImportHomes, seniors: canImportSeniors, volunteers: canImportVolunteers };
const limits = { homes: defaultHomesImportLimits, seniors: defaultSeniorsImportLimits, volunteers: defaultVolunteersImportLimits };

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
  imports: [MatButtonModule, MatCardModule, MatCheckboxModule, MatDialogModule, MatProgressBarModule, TranslatePipe,
    ImportFileComponent, HomesImportPreviewComponent, ImportCountsComponent, ImportPagesComponent],
  templateUrl: './catalogue-import.component.html',
  styleUrls: ['./users-import.component.css', './import-preview-table.css'],
})
export class CatalogueImportComponent extends ImportWorkflow<CataloguePreview, CatalogueResult> {
  private readonly routeEntity: unknown = inject(ActivatedRoute).snapshot.data['importEntity'];
  protected readonly entity = this.routeEntity === 'seniors' || this.routeEntity === 'volunteers' ? this.routeEntity : 'homes';
  private readonly homesApi = inject(HomesImportApi);
  private readonly seniorsApi = inject(SeniorsImportApi);
  private readonly volunteersApi = inject(VolunteersImportApi);
  protected readonly manualGeographyAcknowledged = signal(false);
  protected readonly manualGeographies = computed(() => {
    const counts = this.preview()?.counts;
    return counts && 'manualGeographies' in counts ? counts.manualGeographies : 0;
  });
  protected readonly geographyAcknowledgementReady = computed(() => !this.manualGeographies() || this.manualGeographyAcknowledged());
  protected readonly api = {
    homes: this.homesApi,
    seniors: this.seniorsApi,
    volunteers: {
      preview: (file: File) => this.volunteersApi.preview(file),
      commit: (file: File, confirmation: string, key: string) =>
        this.volunteersApi.commit(file, confirmation, key, this.manualGeographyAcknowledged()),
      receipt: (key: string) => this.volunteersApi.receipt(key),
    },
  }[this.entity];
  protected readonly maxBytes = limits[this.entity].maxBytes;
  protected readonly labels = `DATA_IMPORT.${this.entity.toUpperCase()}`;
  private readonly user = toSignal(this.auth.currentUser$, { initialValue: null });
  private readonly ownActor = computed(() => this.eligibleActor(this.user()));
  protected readonly hasAccess = computed(() => this.ownActor() !== null);

  constructor() {
    super();
    effect(() => this.setActor(this.ownActor()));
  }

  protected override eligibleActor(user: AuthUser | null): number | null {
    return user && access[this.entity](this.auth, user) ? user.id : null;
  }

  protected isHomesPreview(summary: CatalogueSummary): summary is HomesPreviewSummary {
    return 'source' in summary;
  }

  protected validRecordCount(summary: CatalogueSummary): number {
    return this.isHomesPreview(summary) ? summary.source.eligibleForWriteRecords : summary.counts.eligibleRecords;
  }

  protected issueSourceRow(issue: SeniorsImportPreview['issues'][number] | VolunteersImportPreview['issues'][number]): number | undefined {
    return 'sourceRow' in issue ? issue.sourceRow : undefined;
  }

  protected changePage(offset: HomesPreviewOffsets | number): void {
    const pagedApi = this.entity === 'volunteers' ? this.volunteersApi : this.seniorsApi;
    this.loadPreview(file => typeof offset === 'number' ? pagedApi.preview(file, offset) : this.homesApi.preview(file, offset),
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

  protected override confirmImport(): void {
    if (!this.canConfirm()) return;
    this.manualGeographyAcknowledged.set(false);
    super.confirmImport();
  }

  protected finish(): void {
    this.result.set(null);
  }

  protected downloadReceipt(): void {
    const result = this.result();
    if (!result || this.entity === 'homes' || result.receipt.entityType !== this.entity ||
        this.eligibleActor(this.auth.getCurrentUserSnapshot()) !== result.receipt.actorUserId) return;
    const { receipt, counts } = result;
    const payload = 'mappings' in result ? { receipt, counts, mappings: result.mappings } : { receipt, counts };
    fileSaver.saveAs(new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json' }),
      `${this.entity}-import-receipt-${receipt.id}.json`);
  }

  protected feedbackLabel(code: string): string {
    switch (code) {
      case 'DISABLED': case 'ACCESS': case 'FILE_TOO_LARGE':
      case 'MANUAL_GEOGRAPHY_ACKNOWLEDGEMENT_REQUIRED': case 'DATABASE_WORKLOAD_LIMIT':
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
