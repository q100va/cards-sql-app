import { Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { distinctUntilChanged, finalize, map, merge, skip, takeUntil } from 'rxjs';
import { selfPasswordChangeSchema } from '../../../../shared/schemas/user.schema';
import { AuthService } from '../../services/auth.service';
import { zodValidator } from '../../utils/zod-validator';
import { credentialFailure, PasswordChangeService } from './password-change.service';

const { currentPassword, newPassword } = selfPasswordChangeSchema.shape;

@Component({
  selector: 'app-password-form',
  imports: [ReactiveFormsModule, TranslatePipe, MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule],
  templateUrl: './password-form.component.html',
  styles: [`
    form { display: grid; gap: .5rem; }
    mat-form-field { inline-size: 100%; }
    .guidance { margin: 0 0 .5rem; font-size: .875rem; }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
    [role=alert] { margin: 0 0 .25rem; }
  `],
})
export class PasswordFormComponent {
  readonly allowCancel = input(false);
  readonly cancelled = output<void>();
  private readonly auth = inject(AuthService);
  private readonly service = inject(PasswordChangeService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly authChanged$ = merge(
    this.auth.sessionChanged$,
    this.auth.currentUser$.pipe(map(user => user?.id), distinctUntilChanged(), skip(1)),
  );

  protected readonly fields = [
    { name: 'currentPassword', label: 'PASSWORD_UI.CURRENT', autocomplete: 'current-password' },
    { name: 'newPassword', label: 'PASSWORD_UI.NEW', autocomplete: 'new-password' },
    { name: 'confirmation', label: 'PASSWORD_UI.CONFIRM', autocomplete: 'new-password' },
  ] as const;
  protected readonly form = new FormGroup({
    currentPassword: new FormControl('', { nonNullable: true, validators: [Validators.required, zodValidator(currentPassword)] }),
    newPassword: new FormControl('', { nonNullable: true, validators: [Validators.required, zodValidator(newPassword)] }),
    confirmation: new FormControl('', { nonNullable: true, validators: [Validators.required, zodValidator(newPassword)] }),
  }, { validators: control => {
    const password = newPassword.safeParse(control.get('newPassword')?.value);
    const confirmation = newPassword.safeParse(control.get('confirmation')?.value);
    return password.success && confirmation.success && password.data !== confirmation.data
      ? { mismatch: true } : null;
  } });
  protected readonly visible = signal<{ [field: string]: boolean }>({});
  protected readonly pending = signal(false);
  protected readonly feedback = signal<ReturnType<typeof credentialFailure> | null>(null);
  protected readonly errorMatcher: ErrorStateMatcher = {
    isErrorState: control => !!control?.touched && (control.invalid ||
      (control === this.form.controls.confirmation && this.form.hasError('mismatch'))),
  };

  constructor() {
    this.authChanged$.pipe(takeUntilDestroyed()).subscribe(() => this.clear());
    this.destroyRef.onDestroy(() => this.clear());
  }

  protected submit(): void {
    if (this.actionsBlocked()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    const generation = this.auth.getAuthGeneration();
    const { currentPassword, newPassword } = this.form.getRawValue();
    this.pending.set(true);
    this.feedback.set(null);
    this.service.change(currentPassword, newPassword).pipe(
      takeUntil(this.authChanged$),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.pending.set(false)),
    ).subscribe({
      next: () => {
        this.clear();
        this.auth.completePasswordChange(generation);
      },
      error: error => {
        const failure = credentialFailure(error, 'PASSWORD_UI.CHANGE_UNCERTAIN');
        if (failure.uncertain || failure.freshSignIn) this.clear();
        this.feedback.set(failure);
      },
    });
  }

  protected signInAgain(): void {
    this.clear();
    this.auth.logout().subscribe();
  }

  protected toggleVisibility(field: string): void {
    this.visible.update(current => ({ ...current, [field]: !current[field] }));
  }

  protected cancel(): void {
    if (!this.allowCancel() || this.actionsBlocked()) return;
    this.clear();
    this.cancelled.emit();
  }

  protected actionsBlocked(): boolean {
    return this.pending() || !!this.feedback()?.freshSignIn || !!this.feedback()?.uncertain;
  }

  private clear(): void {
    this.form.reset();
    this.visible.set({});
    this.feedback.set(null);
  }
}
