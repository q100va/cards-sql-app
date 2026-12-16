import { Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-import-pages',
  imports: [MatButtonModule, TranslatePipe],
  template: `
    @let current = page();
    @if (current.total > current.limit && current.total > current.offset) {
      <div class="page-controls" role="group" [attr.aria-labelledby]="labelledBy()">
        <button mat-button type="button" [disabled]="busy() || current.offset === 0" (click)="changePage(-1)"
            [attr.data-cy]="section() + '-previous'">{{ 'DATA_IMPORT.HOMES_LABEL.previous' | translate }}</button>
        <span aria-live="polite">{{ 'DATA_IMPORT.HOMES_LABEL.range' | translate : { start: current.offset + 1, end: end(), total: current.total } }}</span>
        <button mat-button type="button" [disabled]="busy() || end() === current.total" (click)="changePage(1)"
            [attr.data-cy]="section() + '-next'">{{ 'DATA_IMPORT.HOMES_LABEL.next' | translate }}</button>
      </div>
    }
  `,
  styles: [`
    .page-controls { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
    .page-controls span { min-inline-size: 8rem; text-align: center; }
  `],
})
export class ImportPagesComponent {
  readonly page = input.required<{ offset: number; limit: number; total: number }>();
  readonly labelledBy = input.required<string>();
  readonly section = input.required<string>();
  readonly busy = input(false);
  readonly offsetChange = output<number>();
  protected readonly end = computed(() => Math.min(this.page().offset + this.page().limit, this.page().total));

  protected changePage(direction: -1 | 1): void {
    const { offset, limit, total } = this.page();
    const next = Math.max(0, offset + direction * limit);
    if (!this.busy() && next !== offset && next < total) this.offsetChange.emit(next);
  }
}
