import { Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { HomesImportPreview, HomesPreviewOffsets } from './homes-import-api.service';
import { ImportCountsComponent } from './import-counts.component';
import { ImportPagesComponent } from './import-pages.component';

export type HomesPreviewSummary = Omit<HomesImportPreview, 'confirmation'>;
type PreviewSection = keyof HomesPreviewSummary['pagination'];

const sections: PreviewSection[] = ['blockingIssues', 'warnings', 'homes', 'partners'];
const offsetKeys: Record<PreviewSection, keyof HomesPreviewOffsets> = {
  homes: 'homeOffset', partners: 'partnerOffset', blockingIssues: 'issueOffset', warnings: 'issueOffset',
};

@Component({
  selector: 'app-homes-import-preview',
  imports: [TranslatePipe, ImportCountsComponent, ImportPagesComponent],
  templateUrl: './homes-import-preview.component.html',
  styleUrl: './import-preview-table.css',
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

  protected changePage(section: PreviewSection, offset: number): void {
    const { homes, partners, blockingIssues } = this.summary().pagination;
    this.pageChange.emit({ homeOffset: homes.offset, partnerOffset: partners.offset, issueOffset: blockingIssues.offset,
      [offsetKeys[section]]: offset });
  }

}
