import { HttpClient } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { ORDER_SOURCE_OPTIONS } from '../../../../shared/constants/orders';
import { birthdayLimits, birthdayPreviewResponseSchema, type BirthdayPreview } from '../../../../shared/schemas/birthdays-import.schema';
import { canPreviewBirthdays } from '../../guards/import-permissions';
import { AuthService } from '../../services/auth.service';
import { ImportCountsComponent } from './import-counts.component';
import { ImportFileComponent } from './import-file.component';
import { ImportPagesComponent } from './import-pages.component';
import { catalogueImportErrors, ImportRequestFailure, privateImportPost } from './private-import-http';

@Component({
  imports: [MatButtonModule, MatCardModule, TranslatePipe, ImportFileComponent, ImportCountsComponent, ImportPagesComponent],
  templateUrl: './birthdays-import.component.html',
  styleUrl: './users-import.component.css',
})
export class BirthdaysImportComponent {
  private readonly auth = inject(AuthService);
  private readonly user = toSignal(this.auth.currentUser$, { initialValue: null });
  private readonly http = inject(HttpClient);
  private readonly destroy = takeUntilDestroyed<BirthdayPreview>();
  private request?: Subscription;
  protected readonly actor = computed(() => {
    const user = this.user();
    return user && canPreviewBirthdays(this.auth, user) ? user.id : null;
  });
  protected readonly files = { recipients: signal<File | null>(null), orders: signal<File | null>(null) };
  protected readonly kinds = ['recipients', 'orders'] as const;
  protected readonly sources = ORDER_SOURCE_OPTIONS;
  protected readonly result = signal<BirthdayPreview | null>(null);
  protected readonly totals = computed(() => {
    const result = this.result();
    if (!result) return {};
    const { sources, ...totals } = result.counts;
    return totals;
  });
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly labels = 'DATA_IMPORT.BIRTHDAYS.';

  constructor() {
    effect(() => {
      this.actor();
      this.request?.unsubscribe();
      this.files.recipients.set(null);
      this.files.orders.set(null);
      this.result.set(null);
      this.error.set('');
      this.busy.set(false);
    });
  }

  protected select(kind: 'recipients' | 'orders', file: File | null): void {
    if (this.busy() || !this.actor()) return;
    this.result.set(null);
    this.files[kind].set(null);
    this.error.set('');
    if (file && !/\.json$/i.test(file.name)) this.error.set('DATA_IMPORT.FEEDBACK.FILE_TYPE');
    else if (file && file.size > birthdayLimits.maxBytes) this.error.set(this.labels + 'LIMIT');
    else this.files[kind].set(file);
  }

  protected preview(issueOffset = 0): void {
    const recipients = this.files.recipients();
    const orders = this.files.orders();
    if (!recipients || !orders || this.busy() || !this.actor()) return;
    // Embed the original JSON bytes, without parsing away duplicate fields or including filenames.
    const body = new File(['{"recipientsFile":', recipients, ',"ordersFile":', orders, '}'], 'preview.json');
    this.error.set('');
    this.result.set(null);
    if (body.size > birthdayLimits.maxBytes) {
      this.error.set(this.labels + 'LIMIT');
      return;
    }
    this.busy.set(true);
    this.request = privateImportPost(this.http, 'birthdays', 'preview', body, { 'Content-Type': 'application/json' },
      birthdayPreviewResponseSchema, { ...catalogueImportErrors('BIRTHDAYS_IMPORT'),
        'ERRORS.BIRTHDAYS_IMPORT.DATABASE_WORKLOAD_LIMIT': { status: 503, message: 'WORKLOAD' } },
      undefined, { issueOffset }).pipe(this.destroy).subscribe({
      next: result => {
        this.result.set(result);
        this.busy.set(false);
      },
      error: (failure: ImportRequestFailure) => {
        const key = failure.messageKey;
        this.error.set(['ACCESS', 'DISABLED', 'WORKLOAD', 'FILE_TOO_LARGE'].includes(key)
          ? this.labels + (key === 'FILE_TOO_LARGE' ? 'LIMIT' : key) : 'DATA_IMPORT.FEEDBACK.' + key);
        this.busy.set(false);
      },
    });
  }
}
