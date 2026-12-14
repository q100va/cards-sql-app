import { Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import type { HomesImportPreview, HomesPreviewOffsets } from './homes-import-api.service';
import { ImportCountsComponent } from './import-counts.component';

export type HomesPreviewSummary = Omit<HomesImportPreview, 'confirmation'>;
type PreviewSection = keyof HomesPreviewSummary['pagination'];

const sections: PreviewSection[] = ['blockingIssues', 'warnings', 'homes', 'partners'];
const offsetKeys: Record<PreviewSection, keyof HomesPreviewOffsets> = {
  homes: 'homeOffset', partners: 'partnerOffset', blockingIssues: 'issueOffset', warnings: 'issueOffset',
};

@Component({
  selector: 'app-homes-import-preview',
  imports: [MatButtonModule, TranslatePipe, ImportCountsComponent],
  templateUrl: './homes-import-preview.component.html',
  styles: [`
    h3 { margin-block-end: .25rem; }
    .table-scroll { overflow: auto; max-block-size: 24rem; }
    table { border-collapse: collapse; inline-size: 100%; }
    th, td { text-align: start; vertical-align: top; padding: .5rem; overflow-wrap: anywhere; }
    th, td { border-block-end: 1px solid var(--mat-sys-outline-variant, #ccc); }
    .page-controls { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
    .page-controls span { min-inline-size: 8rem; text-align: center; }
    .details { display: block; margin-block-start: .25rem; }
  `],
})
export class HomesImportPreviewComponent {
  readonly summary = input.required<HomesPreviewSummary>();
  readonly busy = input(false);
  readonly pageChange = output<HomesPreviewOffsets>();
  protected readonly sections = sections;
  protected readonly sourceCounts = computed(() => {
    const source = this.summary().source;
    return {
      totalRecords: source.totalRecords, eligibleRecords: source.eligibleRecords, validRecords: source.validRecords,
      invalidRecords: source.invalidRecords, activeHomes: source.activeHomes, restrictedHomes: source.restrictedHomes,
      unresolvedRecords: source.unresolvedRecords, eligibleForWriteRecords: source.eligibleForWriteRecords,
      exclusions: source.exclusions.length,
    };
  });

  protected changePage(section: PreviewSection, direction: -1 | 1): void {
    const { homes, partners, blockingIssues } = this.summary().pagination;
    const page = this.summary().pagination[section];
    const offset = Math.max(0, page.offset + direction * page.limit);
    if (this.busy() || offset === page.offset || offset >= page.total) return;
    this.pageChange.emit({ homeOffset: homes.offset, partnerOffset: partners.offset, issueOffset: blockingIssues.offset,
      [offsetKeys[section]]: offset });
  }

  protected pageEnd(page: HomesPreviewSummary['pagination'][PreviewSection]): number {
    return Math.min(page.offset + page.limit, page.total);
  }
}
