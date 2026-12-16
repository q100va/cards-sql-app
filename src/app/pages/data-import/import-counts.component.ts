import { DecimalPipe, KeyValuePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-import-counts',
  imports: [DecimalPipe, KeyValuePipe, TranslatePipe],
  template: `
    <dl>
      @for (item of counts() | keyvalue : null; track item.key) {
        <div>
          <dt>{{ labelPrefix() + '.' + item.key | translate }}</dt>
          <dd>{{ item.value === null ? ('DATA_IMPORT.UNKNOWN' | translate) : (item.value | number) }}</dd>
        </div>
      }
    </dl>
  `,
  styles: [`
    dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: .75rem 1rem; margin-block: .5rem 1rem; }
    dt { font-weight: 600; }
    dd { margin: .25rem 0 0; }
  `],
})
export class ImportCountsComponent {
  readonly counts = input.required<Readonly<Record<string, number | null>>>();
  readonly labelPrefix = input('DATA_IMPORT.HOMES_COUNTS');
}
