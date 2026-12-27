import { HttpTestingController } from '@angular/common/http/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatTabGroupHarness } from '@angular/material/tabs/testing';
import { provideComponentTesting } from '../../testing/component-test-providers';
import { loadPublicTranslations } from '../../testing/public-translations.spec-fixtures';
import { provideResetLookups, restrictedTelegramContacts, volunteerWithRestrictedTelegramContacts } from '../../testing/reset.spec-fixtures';
import { VolunteersListComponent } from '../volunteers-list/volunteers-list.component';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { VolunteerDetailsComponent } from './volunteer-details.component';

describe('VolunteerDetailsComponent', () => {
  let fixture: ComponentFixture<VolunteerDetailsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [VolunteerDetailsComponent],
      providers: provideComponentTesting(),
    }).compileComponents();

    provideResetLookups();
    fixture = TestBed.createComponent(VolunteerDetailsComponent);
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('should create', () => {
    const config = new VolunteersListComponent().volunteerDialogConfig;
    fixture.componentRef.setInput('data', { ...config, operation: 'create', controlsDisable: false } satisfies typeof config);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('renders all restricted Telegram contact labels and values in the outdated data tab', async () => {
    const translate = await loadPublicTranslations();
    const config = new VolunteersListComponent().volunteerDialogConfig;
    fixture.componentRef.setInput('data', {
      ...config, operation: 'view-edit', controlsDisable: true, object: volunteerWithRestrictedTelegramContacts(),
      addressFilterParams: { ...config.addressFilterParams, readonly: true },
      defaultAddressParams: { countryId: 143, regionId: 20, districtId: 30, localityId: 40 },
    } satisfies typeof config);
    fixture.detectChanges();
    const tabs = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatTabGroupHarness);
    await tabs.selectTab({ label: translate.instant('TABLE.CARD.OUTDATED_DATA_LABEL') });
    const host: HTMLElement = fixture.nativeElement;
    for (const language of ['en', 'ru'] as const) {
      translate.use(language);
      fixture.detectChanges();
      expect(host.querySelector('.outdated-data.title')?.textContent?.trim()).toBe(translate.instant('TABLE.CARD.OUTDATED_CONTACTS_TITLE'));
      const rows = Array.from(host.querySelectorAll('.outdated-row .outdated-data'), row => row.textContent?.trim());
      for (const contact of restrictedTelegramContacts) {
        expect(rows).withContext(contact.type).toContain(`${contact[language]}: ${contact.content}`);
      }
    }
  });
});
