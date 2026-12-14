import { Component, inject, TemplateRef, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialogModule } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslatePipe } from '@ngx-translate/core';
import type { ImportReceipt } from '../../../../shared/schemas/import.schema';
import { defaultUsersImportLimits } from '../../../../shared/schemas/users-import.schema';
import { ImportFileComponent } from './import-file.component';
import { ImportPreviewComponent, type ImportPreviewSummary } from './import-preview.component';
import { ImportWorkflow } from './import-workflow';
import { ImportedCredentialsComponent } from './imported-credentials.component';
import { UsersImportApi, type ImportedCredential, type UsersImportPreview } from './users-import-api.service';

type ImportResult = { receipt: ImportReceipt; credentials: ImportedCredential[] | null };

@Component({
  imports: [MatButtonModule, MatCardModule, MatDialogModule, MatProgressBarModule, TranslatePipe,
    ImportFileComponent, ImportPreviewComponent, ImportedCredentialsComponent],
  templateUrl: './users-import.component.html',
  styleUrl: './users-import.component.css',
})
export class UsersImportComponent extends ImportWorkflow<UsersImportPreview, ImportResult> {
  protected readonly api = inject(UsersImportApi);
  protected readonly entity = 'users';
  protected readonly maxBytes = defaultUsersImportLimits.maxBytes;
  private readonly discardTemplate = viewChild.required<TemplateRef<unknown>>('discard');

  protected validRecordCount(summary: ImportPreviewSummary): number {
    return summary.validRecords;
  }

  protected finish(): void {
    const result = this.result();
    if (!result || this.activeDialog) return;
    if (!result.credentials) {
      this.result.set(null);
      return;
    }
    const ref = this.dialog.open<unknown, void, boolean>(this.discardTemplate());
    this.activeDialog = ref;
    ref.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(confirmed => {
      if (this.activeDialog !== ref) return;
      this.activeDialog = undefined;
      if (confirmed) this.result.set(null);
    });
  }
}
