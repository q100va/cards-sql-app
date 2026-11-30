import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../services/auth.service';
import { LanguageService } from '../../services/language.service';
import { PasswordFormComponent } from '../../shared/password-management/password-form.component';

@Component({
  selector: 'app-mandatory-password',
  imports: [MatButtonModule, MatCardModule, TranslatePipe, PasswordFormComponent],
  styleUrl: '../../shared/auth-layout/postcard-card.css',
  styles: [`
    .sign-in-card { max-inline-size: 32rem; }
    .explanation { margin-block: 0 1rem; }
    nav { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: .25rem .5rem; padding: 1rem; }
    app-password-form { text-align: start; }
  `],
  template: `
    <main class="main" data-cy="mandatory-password">
      <mat-card appearance="outlined" class="sign-in-card">
        <mat-card-header>
          <h1 mat-card-title>{{ 'MANDATORY_PASSWORD.TITLE' | translate }}</h1>
        </mat-card-header>
        <mat-card-content>
          <p class="explanation">{{ 'PASSWORD_UI.MANDATORY_EXPLANATION' | translate }}</p>
          <app-password-form />
        </mat-card-content>
        <nav [attr.aria-label]="'LANG.SWITCH' | translate">
          <button mat-button type="button" (click)="lang.set('en')">{{ 'LANG.EN' | translate }}</button>
          <button mat-button type="button" (click)="lang.set('ru')">{{ 'LANG.RU' | translate }}</button>
          <button mat-stroked-button type="button" (click)="auth.logout().subscribe()">
            {{ 'MANDATORY_PASSWORD.SIGN_OUT' | translate }}
          </button>
        </nav>
      </mat-card>
    </main>
  `,
})
export class MandatoryPasswordComponent {
  protected readonly auth = inject(AuthService);
  protected readonly lang = inject(LanguageService);
}
