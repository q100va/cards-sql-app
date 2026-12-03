import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { USERS_IMPORT_ISSUE, USERS_IMPORT_PREVIEW_ISSUE } from '../../../../shared/schemas/users-import.schema';
import type { UsersImportPreview } from './users-import-api.service';

export type ImportPreviewSummary = Omit<UsersImportPreview, 'confirmation'>;
const issueCodes = new Set<string>([...Object.values(USERS_IMPORT_ISSUE), ...Object.values(USERS_IMPORT_PREVIEW_ISSUE)]);
const fieldKeys = new Set(['userName', 'firstName', 'lastName', 'role', 'isRestricted', 'causeOfRestriction', 'dateOfRestriction',
  'date_created', 'phoneNumber', 'email', 'telegramId', 'telegramNickname', 'id', '_id', '__v', 'address']);

@Component({
  selector: 'app-import-preview',
  imports: [TranslatePipe],
  template: `
    <dl class="summary">
      <div><dt>{{ 'DATA_IMPORT.TOTAL' | translate }}</dt><dd>{{ summary().totalRecords ?? ('DATA_IMPORT.UNKNOWN' | translate) }}</dd></div>
      <div><dt>{{ 'DATA_IMPORT.VALID' | translate }}</dt><dd>{{ summary().validRecords }}</dd></div>
      <div><dt>{{ 'DATA_IMPORT.INVALID' | translate }}</dt><dd>{{ summary().invalidRecords }}</dd></div>
      <div><dt>{{ 'DATA_IMPORT.SOURCE_STATUS' | translate }}</dt>
        <dd>{{ (summary().sourceValid ? 'DATA_IMPORT.passed' : 'DATA_IMPORT.failed') | translate }}</dd></div>
      <div><dt>{{ 'DATA_IMPORT.DATABASE_STATUS' | translate }}</dt>
        <dd>{{ 'DATA_IMPORT.' + summary().databaseValidation | translate }}</dd></div>
      <div><dt>{{ 'DATA_IMPORT.SOURCE_ISSUES' | translate }}</dt><dd>{{ summary().blockingErrors.length }}</dd></div>
      <div><dt>{{ 'DATA_IMPORT.DATABASE_ISSUES' | translate }}</dt><dd>{{ summary().databaseErrors.length }}</dd></div>
      <div><dt>{{ 'DATA_IMPORT.CONFLICTS' | translate }}</dt><dd>{{ usernameConflicts() }}</dd></div>
      <div><dt>{{ 'DATA_IMPORT.WARNINGS' | translate }}</dt><dd>{{ summary().warnings.length }}</dd></div>
    </dl>
    @if (summary().roleSummary.length) {
      <h3>{{ 'DATA_IMPORT.ROLES' | translate }}</h3>
      <ul>
        @for (role of summary().roleSummary; track role.roleName) {
          <li>{{ ('DATA_IMPORT.ROLE.' + role.roleName) | translate }} · {{ role.records }} · {{ 'DATA_IMPORT.' + role.status | translate }}</li>
        }
      </ul>
    }
    @if (summary().blockingErrors.length || summary().databaseErrors.length || summary().warnings.length) {
      <div class="table-scroll" tabindex="0" role="region" [attr.aria-label]="'DATA_IMPORT.ISSUES' | translate">
        <table>
          <caption>{{ 'DATA_IMPORT.ISSUES' | translate }}</caption>
          <thead><tr>
            <th scope="col">{{ 'DATA_IMPORT.ROW' | translate }}</th><th scope="col">{{ 'DATA_IMPORT.FIELD' | translate }}</th>
            <th scope="col">{{ 'DATA_IMPORT.DESCRIPTION' | translate }}</th>
          </tr></thead>
          <tbody>
            @for (group of [summary().blockingErrors, summary().databaseErrors, summary().warnings]; track $index) {
              @for (issue of group; track $index) {
                <tr>
                  <td>{{ issue.row ?? '—' }}</td>
                  <td>{{ issue.field ? (fieldLabel(issue.field) | translate) : '—' }}</td>
                  <td>{{ ('DATA_IMPORT.' + issue.severity) | translate }} · {{ issueLabel(issue.code) | translate }}</td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: [`
    .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 0.75rem 1rem; margin-block: .5rem 1rem; }
    dt, caption { font-weight: 600; } dd { margin: .25rem 0 0; }
    h3 { margin-block-end: .25rem; }
    .table-scroll { overflow: auto; max-block-size: 24rem; }
    table { border-collapse: collapse; inline-size: 100%; }
    caption, th, td { text-align: start; padding: .5rem; }
    th, td { border-block-end: 1px solid var(--mat-sys-outline-variant, #ccc); }
  `],
})
export class ImportPreviewComponent {
  readonly summary = input.required<ImportPreviewSummary>();
  protected readonly usernameConflicts = computed(() => this.summary().databaseErrors.filter(({ code }) =>
    code === USERS_IMPORT_PREVIEW_ISSUE.existingUsername || code === USERS_IMPORT_PREVIEW_ISSUE.equivalentUsername,
  ).length);

  protected issueLabel(code: string): string {
    return issueCodes.has(code) ? `DATA_IMPORT.ISSUE.${code.replaceAll('.', '_')}` : 'DATA_IMPORT.ISSUE.UNKNOWN';
  }

  protected fieldLabel(field: string): string {
    if (field === 'date_created.$date') return 'DATA_IMPORT.FIELDS.date_created';
    return `DATA_IMPORT.FIELDS.${fieldKeys.has(field) ? field : 'unknown'}`;
  }
}
