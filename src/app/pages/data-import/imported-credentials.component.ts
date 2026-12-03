import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import type { ImportedCredential } from './users-import-api.service';

@Component({
  selector: 'app-imported-credentials',
  imports: [MatButtonModule, TranslatePipe],
  template: `
    <p>{{ 'PASSWORD_UI.DELIVERY' | translate }} {{ 'PASSWORD_UI.FIRST_SIGN_IN' | translate }}</p>
    <p>{{ 'DATA_IMPORT.RESTRICTIONS_PRESERVED' | translate }}</p>
    <div class="table-scroll">
      <table>
        <caption>{{ 'DATA_IMPORT.CREDENTIALS' | translate }}</caption>
        <thead><tr>
          <th scope="col">{{ 'DATA_IMPORT.USERNAME' | translate }}</th>
          <th scope="col">{{ 'PASSWORD_UI.TEMPORARY_PASSWORD' | translate }}</th>
          <th scope="col">{{ 'DATA_IMPORT.ACCOUNT_STATUS' | translate }}</th>
          <th scope="col">{{ 'DATA_IMPORT.ACTIONS' | translate }}</th>
        </tr></thead>
        <tbody>
          @for (credential of credentials(); track $index; let row = $index) {
            <tr>
              <th scope="row">{{ credential.userName }}</th>
              <td><code [id]="'imported-password-' + row" [attr.aria-label]="revealed().has(row) ? null : ('PASSWORD_UI.MASKED' | translate)">
                {{ revealed().has(row) ? credential.temporaryPassword : '••••••••••••••••••••••••' }}
              </code></td>
              <td>{{ (credential.isRestricted ? 'DATA_IMPORT.RESTRICTED' : 'DATA_IMPORT.UNRESTRICTED') | translate }}</td>
              <td><div class="actions">
                <button mat-button type="button" [attr.aria-pressed]="revealed().has(row)" [attr.aria-controls]="'imported-password-' + row"
                  [attr.aria-label]="(revealed().has(row) ? 'DATA_IMPORT.HIDE_FOR' : 'DATA_IMPORT.SHOW_FOR') | translate : { name: credential.userName }"
                  (click)="toggle(row)">{{ (revealed().has(row) ? 'PASSWORD_UI.HIDE' : 'PASSWORD_UI.SHOW') | translate }}</button>
                <button mat-button type="button" [attr.aria-label]="'DATA_IMPORT.COPY_FOR' | translate : { name: credential.userName }"
                  (click)="copy(credential, row)">{{ 'PASSWORD_UI.COPY' | translate }}</button>
              </div></td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    <p role="status">{{ feedback() ? (feedback() | translate) : '' }}</p>
  `,
  styles: [`
    .table-scroll { overflow: auto; }
    table { border-collapse: collapse; inline-size: 100%; }
    caption, th, td { text-align: start; padding: .5rem; }
    caption { font-weight: 600; }
    th, td { border-block-end: 1px solid var(--mat-sys-outline-variant, #ccc); }
    code { white-space: nowrap; user-select: all; }
    .actions { display: flex; flex-wrap: wrap; }
  `],
})
export class ImportedCredentialsComponent {
  readonly credentials = input.required<readonly ImportedCredential[]>();
  protected readonly revealed = signal<ReadonlySet<number>>(new Set());
  protected readonly feedback = signal('');
  private copyAttempt = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => { this.copyAttempt += 1; });
  }

  protected toggle(index: number): void {
    const next = new Set(this.revealed());
    if (!next.delete(index)) next.add(index);
    this.revealed.set(next);
  }

  protected async copy(credential: ImportedCredential, row: number): Promise<void> {
    const attempt = ++this.copyAttempt;
    this.feedback.set('');
    let message = 'PASSWORD_UI.COPY_FAILED';
    try {
      await navigator.clipboard.writeText(credential.temporaryPassword);
      message = 'PASSWORD_UI.COPIED';
    } catch {
      // Clipboard errors can contain browser-specific details.
    }
    if (attempt === this.copyAttempt && this.credentials()[row] === credential) {
      this.feedback.set(message);
    }
  }
}
