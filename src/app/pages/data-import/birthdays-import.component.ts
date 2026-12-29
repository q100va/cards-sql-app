import { HttpClient } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialogModule } from '@angular/material/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { ORDER_SOURCE_OPTIONS } from '../../../../shared/constants/orders';
import type { AuthUser } from '../../../../shared/schemas/auth.schema';
import { birthdayLimits, birthdayPreviewResponseSchema, type BirthdayPreview } from '../../../../shared/schemas/birthdays-import.schema';
import { birthdayCommitResponseSchema, birthdayReceiptResponseSchema, type BirthdayResult } from '../../../../shared/schemas/birthdays-import-commit.schema';
import { canPreviewBirthdays } from '../../guards/import-permissions';
import { ImportCountsComponent } from './import-counts.component';
import { ImportFileComponent } from './import-file.component';
import { ImportPagesComponent } from './import-pages.component';
import { ImportWorkflow } from './import-workflow';
import { catalogueImportErrors, privateImportPost } from './private-import-http';

const errors = { ...catalogueImportErrors('BIRTHDAYS_IMPORT'),
  'ERRORS.BIRTHDAYS_IMPORT.DATABASE_WORKLOAD_LIMIT': { status: 503, message: 'WORKLOAD' } };
const json = { 'Content-Type': 'application/json' };

@Component({
  imports: [MatButtonModule, MatCardModule, MatDialogModule, TranslatePipe, ImportFileComponent, ImportCountsComponent, ImportPagesComponent],
  templateUrl: './birthdays-import.component.html',
  styleUrl: './users-import.component.css',
})
export class BirthdaysImportComponent extends ImportWorkflow<BirthdayPreview, BirthdayResult> {
  private readonly http = inject(HttpClient);
  private readonly user = toSignal(this.auth.currentUser$, { initialValue: null });
  protected readonly actor = computed(() => this.eligibleActor(this.user()));
  protected readonly entity = 'birthdays';
  protected readonly maxBytes = birthdayLimits.maxBytes;
  protected readonly files = { recipients: signal<File | null>(null), orders: signal<File | null>(null) };
  protected readonly kinds = ['recipients', 'orders'] as const;
  protected readonly sources = ORDER_SOURCE_OPTIONS;
  protected readonly labels = 'DATA_IMPORT.BIRTHDAYS.';
  protected readonly totals = computed(() => {
    const data = this.preview();
    if (!data) return {};
    const { sources, ...totals } = data.counts;
    return totals;
  });
  protected readonly api = {
    preview: (file: File, issueOffset = 0) => privateImportPost(this.http, this.entity, 'preview', file, json,
      birthdayPreviewResponseSchema, errors, undefined, { issueOffset }),
    commit: (file: File, token: string, key: string) => privateImportPost(this.http, this.entity, 'commit', file,
      { ...json, 'Import-Confirmation': token, 'Idempotency-Key': key }, birthdayCommitResponseSchema, errors,
      (status, data) => status === (data.replayed ? 200 : 201)),
    receipt: (key: string) => privateImportPost(this.http, this.entity, 'receipt', null, { 'Idempotency-Key': key },
      birthdayReceiptResponseSchema, errors),
  };

  constructor() {
    super();
    effect(() => this.setActor(this.actor()));
    effect(() => {
      if (this.result() || (this.hasPending() && !this.resuming() && !this.activity())) this.clearFiles();
    });
  }

  protected override eligibleActor(user: AuthUser | null): number | null {
    return user && canPreviewBirthdays(this.auth, user) ? user.id : null;
  }

  protected override setActor(actor: number | null): void {
    if (actor !== this.actorId) this.clearFiles();
    super.setActor(actor);
  }

  private clearFiles(): void {
    this.files.recipients.set(null);
    this.files.orders.set(null);
  }

  protected validRecordCount(summary: BirthdayPreview): number {
    return summary.counts.recipients;
  }

  protected select(kind: 'recipients' | 'orders', file: File | null): void {
    if (this.fileLocked() || !this.actor()) return;
    this.files[kind].set(null);
    this.selectFile(null);
    if (!file) return;
    if (!/\.json$/i.test(file.name)) return this.notice.set('FILE_TYPE');
    if (file.size > this.maxBytes) return this.notice.set('FILE_TOO_LARGE');
    this.files[kind].set(file);
    const recipients = this.files.recipients();
    const orders = this.files.orders();
    if (recipients && orders) {
      // One immutable byte envelope for preview, fingerprinting, and commit.
      this.selectFile(new File(['{"recipientsFile":', recipients, ',"ordersFile":', orders, '}'], 'birthdays.json'));
    }
  }

  protected issuePage(offset: number): void {
    this.loadPreview(file => this.api.preview(file, offset));
  }

  protected finish(): void {
    this.clearFiles();
    this.result.set(null);
  }

  protected feedbackLabel(code: string): string {
    if (code === 'FILE_TOO_LARGE') return this.labels + 'LIMIT';
    if (['ACCESS', 'DISABLED', 'WORKLOAD', 'FILE_MISMATCH'].includes(code)) return this.labels + code;
    if (['ALREADY_IMPORTED', 'IDEMPOTENCY_CONFLICT', 'TIMED_OUT', 'RECEIPT_NOT_VERIFIED'].includes(code)) {
      return 'DATA_IMPORT.HOMES_FEEDBACK.' + code;
    }
    return 'DATA_IMPORT.FEEDBACK.' + code;
  }
}
