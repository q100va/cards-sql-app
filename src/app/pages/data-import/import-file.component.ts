import { Component, input, output } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-import-file',
  imports: [DecimalPipe, MatButtonModule, TranslatePipe],
  template: `
    <input #picker type="file" accept=".json,application/json" hidden [disabled]="disabled()" (change)="select($event)">
    <button mat-stroked-button type="button" [attr.aria-describedby]="limitId()" [disabled]="disabled()" (click)="picker.click()">
      {{ 'DATA_IMPORT.SELECT_FILE' | translate }}
    </button>
    <p [id]="limitId()">{{ fileLimitLabel() | translate }}</p>
    @if (file(); as selected) {
      <div class="selection">
        <p><strong>{{ selected.name }}</strong> <span>{{ 'DATA_IMPORT.FILE_BYTES' | translate : { size: (selected.size | number) } }}</span></p>
        <button mat-button type="button" [disabled]="disabled()" (click)="selection.emit(null)">
          {{ 'DATA_IMPORT.REMOVE_FILE' | translate }}
        </button>
      </div>
    }
  `,
  styles: [`
    p { margin-block: .25rem; overflow-wrap: anywhere; }
    .selection { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; }
    .selection span { display: block; font-size: .875rem; }
  `],
})
export class ImportFileComponent {
  readonly file = input.required<File | null>();
  readonly disabled = input(false);
  readonly limitId = input('import-file-limit');
  readonly fileLimitLabel = input('DATA_IMPORT.FILE_LIMIT');
  readonly selection = output<File | null>();

  protected select(event: Event): void {
    const picker = event.target as HTMLInputElement;
    const chosen = picker.files?.item(0);
    picker.value = '';
    if (chosen && !this.disabled()) this.selection.emit(chosen);
  }
}
