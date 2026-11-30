import { AsyncPipe } from '@angular/common';
import { afterNextRender, Component, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { AuthService } from '../../services/auth.service';
import { PasswordFormComponent } from '../../shared/password-management/password-form.component';

@Component({
  selector: 'app-my-profile',
  imports: [AsyncPipe, TranslatePipe, MatButtonModule, MatCardModule, PasswordFormComponent],
  template: `
    <article data-cy="my-profile">
      @if (user$ | async; as user) {
        <mat-card appearance="outlined">
          <mat-card-header><h1 mat-card-title>{{ 'PASSWORD_UI.PROFILE' | translate }}</h1></mat-card-header>
          <mat-card-content>
            <dl>
              <div><dt>{{ 'SESSION.USER_NAME_LABEL' | translate }}</dt><dd>{{ user.userName }}</dd></div>
              <div><dt>{{ 'PASSWORD_UI.NAME' | translate }}</dt><dd>{{ fullName(user.firstName, user.lastName) }}</dd></div>
              <div><dt>{{ 'PASSWORD_UI.ROLE' | translate }}</dt><dd>{{ user.roleName }}</dd></div>
            </dl>
          </mat-card-content>
        </mat-card>
      }
      <mat-card appearance="outlined" role="region" aria-labelledby="profile-security-title">
        <mat-card-header><h2 mat-card-title id="profile-security-title">{{ 'PASSWORD_UI.SECURITY' | translate }}</h2></mat-card-header>
        <mat-card-content>
          @if (showForm()) {
            <app-password-form [allowCancel]="true" (cancelled)="closeForm()" />
          } @else {
            <button #changeButton mat-stroked-button type="button" (click)="showForm.set(true)" data-cy="profile-change-password">
              {{ 'PASSWORD_UI.CHANGE' | translate }}
            </button>
          }
        </mat-card-content>
      </mat-card>
    </article>
  `,
  styles: [`
    article { box-sizing: border-box; display: grid; gap: 1rem; max-inline-size: 42rem; margin-inline: auto; padding: 1rem; }
    mat-card-header { margin-block-end: .75rem; }
    dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr)); gap: .75rem 1rem; margin: 0; }
    dt { font-size: .875rem; }
    dd { margin: .25rem 0 0; font-weight: 500; overflow-wrap: anywhere; }
  `],
})
export class MyProfileComponent {
  private readonly injector = inject(Injector);
  private readonly changeButton = viewChild<string, ElementRef<HTMLButtonElement>>('changeButton', { read: ElementRef });
  protected readonly user$ = inject(AuthService).currentUser$;
  protected readonly showForm = signal(false);

  protected fullName(firstName: string, lastName: string): string {
    return [firstName, lastName].filter(Boolean).join(' ');
  }

  protected closeForm(): void {
    this.showForm.set(false);
    afterNextRender({
      write: () => {
        const button = this.changeButton()?.nativeElement;
        if (button?.isConnected) button.focus();
      },
    }, { injector: this.injector });
  }
}
