import { computed, DestroyRef, Directive, inject, signal, TemplateRef, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { TranslateService } from '@ngx-translate/core';
import { map, type Observable, type Subscription } from 'rxjs';
import { ADMINISTRATOR_ROLE_NAME } from '../../../../shared/constants/administration';
import type { AuthUser } from '../../../../shared/schemas/auth.schema';
import type { ImportReceipt } from '../../../../shared/schemas/import.schema';
import { AuthService } from '../../services/auth.service';
import { clearPendingImport, fingerprintImportFile, readPendingImport, storePendingImport,
  type ImportEntity, type PendingImport } from './pending-import';
import type { ImportRequestFailure } from './private-import-http';

type Activity = 'preview' | 'confirm' | 'verifying' | 'commit' | 'receipt';
type ImportConfirmation = { token: string; expiresAt: string };
type ConfirmablePreview = { eligibleForConfirmation: boolean; confirmation?: ImportConfirmation };
type PreviewSummary<Preview> = Preview extends ConfirmablePreview ? Omit<Preview, 'confirmation'> : never;

interface ImportApi<Preview, Result> {
  preview(file: File): Observable<Preview>;
  commit(file: File, confirmation: string, key: string): Observable<Result>;
  receipt(key: string): Observable<Result>;
}

@Directive({ host: { '(window:pagehide)': 'onPageHide()', '(window:pageshow)': 'onPageShow()' } })
export abstract class ImportWorkflow<Preview extends ConfirmablePreview & { completed?: Result }, Result extends { receipt: ImportReceipt }> {
  protected abstract readonly api: ImportApi<Preview, Result>;
  protected abstract readonly entity: ImportEntity;
  protected abstract readonly maxBytes: number;
  protected abstract validRecordCount(summary: PreviewSummary<Preview>): number;

  protected readonly auth = inject(AuthService);
  protected readonly dialog = inject(MatDialog);
  protected readonly destroyRef = inject(DestroyRef);
  private readonly translate = inject(TranslateService);
  protected readonly language = toSignal(this.translate.onLangChange.pipe(map(event => event.lang)), {
    initialValue: this.translate.getCurrentLang() || 'en',
  });
  private readonly confirmTemplate = viewChild.required<TemplateRef<{ $implicit: number }>>('confirm');

  protected readonly file = signal<File | null>(null);
  protected readonly preview = signal<PreviewSummary<Preview> | null>(null);
  protected readonly expiresAt = signal<string | null>(null);
  protected readonly result = signal<Result | null>(null);
  protected readonly activity = signal<Activity | null>(null);
  protected readonly notice = signal('');
  private readonly pending = signal<PendingImport | null>(null);
  private readonly receiptMissing = signal(false);
  protected readonly resuming = signal(false);
  protected readonly confirmation = signal<ImportConfirmation | undefined>(undefined);
  protected readonly hasConfirmation = computed(() => !!this.confirmation());
  protected readonly hasPending = computed(() => this.pending() !== null);
  protected readonly canResume = computed(() => this.receiptMissing() && !!this.pending()?.fingerprint && !this.resuming());
  protected readonly legacyPending = computed(() => this.receiptMissing() && !this.pending()?.fingerprint);
  protected readonly fileLocked = computed(() => (this.hasPending() && !this.resuming()) || this.result() !== null ||
    this.activity() === 'confirm' || this.activity() === 'verifying' || this.activity() === 'commit' || this.activity() === 'receipt');
  protected readonly canConfirm = computed(() => !this.activity() && !this.fileLocked() && !!this.file() && this.hasConfirmation());
  protected actorId: number | null = null;
  private intendedKey: string | undefined;
  private request?: Subscription;
  protected activeDialog?: MatDialogRef<unknown, boolean>;
  private expiryTimer?: ReturnType<typeof setTimeout>;
  private selectionVersion = 0;

  ngOnInit(): void {
    this.auth.sessionChanged$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.setActor(null));
    this.auth.currentUser$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(user => this.setActor(this.eligibleActor(user)));
    this.destroyRef.onDestroy(() => this.setActor(null));
  }

  protected selectFile(file: File | null): void {
    if (this.fileLocked()) return;
    this.selectionVersion += 1;
    this.request?.unsubscribe();
    this.activity.set(null);
    this.clearPreview();
    this.intendedKey = undefined;
    this.file.set(null);
    this.notice.set('');
    if (!file) return;
    if (!/\.json$/i.test(file.name)) {
      this.notice.set('FILE_TYPE');
    } else if (file.size > this.maxBytes) {
      this.notice.set('FILE_TOO_LARGE');
    } else if (this.resuming()) {
      void this.verifyResumeFile(file);
    } else {
      this.file.set(file);
    }
  }

  protected runPreview(): void {
    this.loadPreview(file => this.api.preview(file));
  }

  protected loadPreview(load: (file: File) => Observable<Preview>, onPage?: (data: Preview) => void): void {
    const file = this.file();
    const actor = this.actorId;
    if (!file || actor === null || this.fileLocked() || this.activity() || !this.owns(actor, this.auth.getAuthGeneration())) return;
    if (!onPage) this.clearPreview();
    this.notice.set('');
    this.activity.set('preview');
    const generation = this.auth.getAuthGeneration();
    this.request = load(file).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: data => {
        if (!this.owns(actor, generation) || this.file() !== file) return;
        if (onPage) {
          this.activity.set(null);
          onPage(data);
          return;
        }
        const pending = this.pending();
        // A concurrent submission can have won under a different idempotency key.
        // Resuming already verified the file fingerprint against this actor's pending request.
        if (this.resuming() && pending && data.completed) this.complete(actor, pending, data.completed);
        else if (this.resuming() && pending) this.lookupReceipt(actor, pending, () => this.acceptPreview(data));
        else this.acceptPreview(data);
      },
      error: (failure: ImportRequestFailure) => {
        if (!this.owns(actor, generation) || this.file() !== file) return;
        if (failure.refresh) this.clearPreview();
        this.activity.set(null);
        this.notice.set(failure.messageKey);
      },
    });
  }

  protected confirmImport(): void {
    const actor = this.actorId;
    const file = this.file();
    const summary = this.preview();
    const generation = this.auth.getAuthGeneration();
    if (!this.canConfirm() || actor === null || !file || !summary || !this.owns(actor, generation) || !this.checkConfirmation()) return;
    this.activity.set('confirm');
    const ref = this.dialog.open<unknown, number, boolean>(this.confirmTemplate(), { data: this.validRecordCount(summary) });
    this.activeDialog = ref;
    ref.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(confirmed => {
      if (this.activeDialog !== ref || !this.owns(actor, generation)) return;
      this.activeDialog = undefined;
      this.activity.set(null);
      const confirmation = this.checkConfirmation();
      if (confirmed && confirmation) void this.commit(actor, generation, file, confirmation.token);
    });
  }

  protected checkReceipt(): void {
    const actor = this.actorId;
    const pending = this.pending();
    if (actor === null || !pending || this.activity() || !this.owns(actor, this.auth.getAuthGeneration())) return;
    this.lookupReceipt(actor, pending);
  }

  protected resumeImport(): void {
    if (!this.canResume() || this.activity()) return;
    this.resuming.set(true);
    this.notice.set('');
  }

  private lookupReceipt(actor: number, pending: PendingImport, afterMissing?: () => void): void {
    const generation = this.auth.getAuthGeneration();
    this.activity.set('receipt');
    this.notice.set('');
    this.request = this.api.receipt(pending.key).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        if (this.owns(actor, generation)) this.complete(actor, pending, result);
      },
      error: (failure: ImportRequestFailure) => {
        if (!this.owns(actor, generation)) return;
        this.activity.set(null);
        if (failure.messageKey === 'RECEIPT_NOT_FOUND') {
          this.receiptMissing.set(true);
          if (afterMissing) {
            afterMissing();
            return;
          }
        }
        this.notice.set(failure.messageKey);
      },
    });
  }

  protected formatDate(value: string): string {
    return new Intl.DateTimeFormat(this.language(), { dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(value));
  }

  protected onPageHide(): void {
    this.setActor(null);
  }

  protected onPageShow(): void {
    this.setActor(this.eligibleActor(this.auth.getCurrentUserSnapshot()));
  }

  private async verifyResumeFile(file: File): Promise<void> {
    const pending = this.pending();
    const actor = this.actorId;
    if (!pending?.fingerprint || actor === null) return;
    const generation = this.auth.getAuthGeneration();
    const version = this.selectionVersion;
    this.activity.set('verifying');
    let fingerprint: string;
    try {
      fingerprint = await fingerprintImportFile(file);
    } catch {
      if (this.ownsSelection(actor, generation, version)) {
        this.activity.set(null);
        this.notice.set('FINGERPRINT_FAILED');
      }
      return;
    }
    if (!this.ownsSelection(actor, generation, version)) return;
    this.activity.set(null);
    if (fingerprint === pending.fingerprint) this.file.set(file);
    else this.notice.set('FILE_MISMATCH');
  }

  private acceptPreview({ confirmation, ...summary }: Preview): void {
    this.activity.set(null);
    this.preview.set(summary as PreviewSummary<Preview>);
    if (!summary.eligibleForConfirmation || !confirmation) return;
    this.expiresAt.set(confirmation.expiresAt);
    this.confirmation.set(confirmation);
    const remaining = Date.parse(confirmation.expiresAt) - Date.now();
    if (remaining <= 0) this.expirePreview();
    else this.expiryTimer = setTimeout(() => this.expirePreview(), remaining);
  }

  private async commit(actor: number, generation: number, file: File, confirmation: string): Promise<void> {
    const resume = this.resuming() ? this.pending() : null;
    const version = this.selectionVersion;
    this.activity.set('verifying');
    let fingerprint = resume?.fingerprint;
    if (!resume) {
      try {
        fingerprint = await fingerprintImportFile(file);
      } catch {
        if (this.ownsSelection(actor, generation, version)) {
          this.activity.set(null);
          this.notice.set('FINGERPRINT_FAILED');
        }
        return;
      }
    }
    if (!this.ownsSelection(actor, generation, version)) return;
    if (!fingerprint || this.checkConfirmation()?.token !== confirmation) {
      this.activity.set(null);
      return;
    }
    let pending: Required<PendingImport>;
    try {
      const saved = readPendingImport(actor, this.entity);
      if (saved && (saved.key !== resume?.key || saved.fingerprint !== fingerprint)) {
        this.enterReconciliation(saved);
        return;
      }
      pending = { key: resume?.key ?? (this.intendedKey ??= crypto.randomUUID()), fingerprint };
      storePendingImport(actor, pending, this.entity);
    } catch {
      this.activity.set(null);
      this.notice.set('PENDING_STORAGE');
      return;
    }
    this.pending.set(pending);
    this.activity.set('commit');
    this.notice.set('');
    this.request = this.api.commit(file, confirmation, pending.key).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: data => {
        if (this.owns(actor, generation)) {
          this.complete(actor, pending, data);
        }
      },
      error: (failure: ImportRequestFailure) => {
        if (!this.owns(actor, generation)) return;
        if (failure.uncertain) {
          this.enterReconciliation(pending);
          return;
        }
        // A rejection of a resumed commit does not settle the original attempt.
        if (!resume) this.resolvePending(actor, pending.key);
        if (failure.refresh) this.clearPreview();
        this.activity.set(null);
        this.notice.set(failure.messageKey);
      },
    });
  }

  private complete(actor: number, pending: PendingImport, result: Result): void {
    if (result.receipt.actorUserId !== actor) {
      this.enterReconciliation(pending);
      return;
    }
    this.resolvePending(actor, pending.key);
    this.intendedKey = undefined;
    this.clearPreview();
    this.file.set(null);
    this.notice.set('');
    this.result.set(result);
    this.activity.set(null);
  }

  private resolvePending(actor: number, key: string): void {
    try { clearPendingImport(actor, key, this.entity); } catch { /* A later visit can check the same safe receipt. */ }
    this.pending.set(null);
    this.receiptMissing.set(false);
    this.resuming.set(false);
  }

  private enterReconciliation(pending: PendingImport): void {
    this.file.set(null);
    this.clearPreview();
    this.pending.set(pending);
    this.receiptMissing.set(false);
    this.resuming.set(false);
    this.activity.set(null);
    this.notice.set('UNCERTAIN');
  }

  protected setActor(actor: number | null): void {
    if (actor === this.actorId) return;
    this.actorId = actor;
    this.selectionVersion += 1;
    this.request?.unsubscribe();
    const dialog = this.activeDialog;
    this.activeDialog = undefined;
    dialog?.close(false);
    this.file.set(null);
    this.clearPreview();
    this.result.set(null);
    this.pending.set(null);
    this.receiptMissing.set(false);
    this.resuming.set(false);
    this.intendedKey = undefined;
    this.activity.set(null);
    this.notice.set('');
    if (actor !== null) {
      try { this.pending.set(readPendingImport(actor, this.entity)); } catch { this.notice.set('PENDING_STORAGE'); }
    }
  }

  protected eligibleActor(user: AuthUser | null): number | null {
    return user?.roleName === ADMINISTRATOR_ROLE_NAME && !user.mustChangePassword ? user.id : null;
  }

  private owns(actor: number, generation: number): boolean {
    return this.actorId === actor && this.auth.getAuthGeneration() === generation &&
      this.eligibleActor(this.auth.getCurrentUserSnapshot()) === actor;
  }

  private ownsSelection(actor: number, generation: number, version: number): boolean {
    return this.selectionVersion === version && this.owns(actor, generation);
  }

  protected clearPreview(): void {
    clearTimeout(this.expiryTimer);
    this.confirmation.set(undefined);
    this.preview.set(null);
    this.expiresAt.set(null);
  }

  private expirePreview(): void {
    this.confirmation.set(undefined);
    if (!this.hasPending() || this.resuming()) this.notice.set('EXPIRED');
  }

  private checkConfirmation(): ImportConfirmation | undefined {
    const confirmation = this.confirmation();
    if (confirmation && Date.parse(confirmation.expiresAt) <= Date.now()) {
      this.expirePreview();
      return undefined;
    }
    return confirmation;
  }
}
