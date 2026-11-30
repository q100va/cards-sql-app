import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { ButtonModule } from 'primeng/button';
import { filter, finalize, merge, Subject, take, takeUntil } from 'rxjs';
import { AuthService } from '../../../services/auth.service';
import { UserService } from '../../../services/user.service';
import { credentialFailure } from '../../../shared/password-management/password-change.service';

export interface ResetPasswordTarget {
  userId: number;
  userName: string;
}

@Component({
  selector: 'app-reset-password-dialog',
  imports: [MatDialogModule, TranslatePipe, ButtonModule],
  templateUrl: './reset-password-dialog.component.html',
  styles: [`
    p { margin-block: 0 0.75rem; }
    .temporary-field { margin-block: 1rem; }
    .temporary-field dt { font-size: .875rem; margin-block-end: .25rem; }
    .temporary-field dd { margin: 0; }
    code { display: block; overflow-wrap: anywhere; padding: .75rem; user-select: all;
      border: 1px solid var(--mat-sys-outline, #787873); border-radius: .25rem; }
    .actions, mat-dialog-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
    .actions { margin-block-end: .75rem; }
  `],
})
export class ResetPasswordDialogComponent {
  private readonly dialog = inject(MatDialogRef<ResetPasswordDialogComponent>);
  private readonly auth = inject(AuthService);
  private readonly users = inject(UserService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly closed$ = new Subject<void>();
  private closed = false;
  private readonly generation = this.auth.getAuthGeneration();
  private readonly actorId = this.auth.getCurrentUserSnapshot()?.id;

  protected readonly target = inject<ResetPasswordTarget>(MAT_DIALOG_DATA);
  protected readonly secret = signal('');
  protected readonly revealed = signal(false);
  protected readonly pending = signal(false);
  protected readonly feedback = signal<ReturnType<typeof credentialFailure> | null>(null);
  protected readonly copyMessage = signal('');

  constructor() {
    this.dialog.beforeClosed().pipe(take(1), takeUntilDestroyed()).subscribe(() => this.clearAndStop());
    merge(
      this.auth.sessionChanged$,
      this.auth.currentUser$.pipe(filter(user => !user || user.id !== this.actorId || user.mustChangePassword)),
    ).pipe(take(1), takeUntilDestroyed()).subscribe(() => this.close());
    this.destroyRef.onDestroy(() => this.clearAndStop());
  }

  protected reset(): void {
    if (this.closed || this.pending() || this.secret() || this.feedback()?.uncertain || this.feedback()?.freshSignIn) return;
    if (this.actorId === this.target.userId || !this.auth.has('CHANGE_USER_PASSWORD')) {
      this.feedback.set({ code: this.actorId === this.target.userId
        ? 'ERRORS.USER.PASSWORD_RESET_SELF' : 'ERRORS.FORBIDDEN' });
      return;
    }
    this.pending.set(true);
    this.feedback.set(null);
    this.users.resetPassword(this.target.userId).pipe(
      takeUntil(this.closed$),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.pending.set(false)),
    ).subscribe({
      next: value => {
        if (!this.closed && this.generation === this.auth.getAuthGeneration()) this.secret.set(value);
      },
      error: error => this.feedback.set(credentialFailure(error, 'PASSWORD_UI.RESET_UNCERTAIN')),
    });
  }

  protected async copy(): Promise<void> {
    const value = this.secret();
    if (!value || this.closed) return;
    let message: string;
    try {
      await navigator.clipboard.writeText(value);
      message = 'PASSWORD_UI.COPIED';
    } catch {
      message = 'PASSWORD_UI.COPY_FAILED';
    }
    if (!this.closed && this.secret() === value) this.copyMessage.set(message);
  }

  protected signInAgain(): void {
    this.close();
    this.auth.logout().subscribe();
  }

  protected close(): void {
    this.clearAndStop();
    this.dialog.close();
  }

  private clearAndStop(): void {
    if (this.closed) return;
    this.closed = true;
    this.secret.set('');
    this.revealed.set(false);
    this.copyMessage.set('');
    this.closed$.next();
    this.closed$.complete();
  }
}
