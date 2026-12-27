import { HttpTestingController } from '@angular/common/http/testing';
import { registerLocaleData } from '@angular/common';
import localeRu from '@angular/common/locales/ru';
import { of } from 'rxjs';
import { environment } from '../../../environments/environment';
import { provideComponentTesting } from '../../testing/component-test-providers';
import { loadPublicTranslations } from '../../testing/public-translations.spec-fixtures';
import { restrictedTelegramContacts, volunteerWithRestrictedTelegramContacts } from '../../testing/reset.spec-fixtures';
import { VolunteerService } from '../../services/volunteer.service';
import { RoleService } from '../../services/role.service';
import { AddressService } from '../../services/address.service';
import { UserService } from '../../services/user.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { VolunteersListComponent } from './volunteers-list.component';

describe('VolunteersListComponent', () => {
  let component: VolunteersListComponent;
  let fixture: ComponentFixture<VolunteersListComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [VolunteersListComponent],
      providers: provideComponentTesting(),
    }).compileComponents();

    spyOn(TestBed.inject(RoleService), 'getRolesNamesList').and.returnValue(of({ data: [] }));
    spyOn(TestBed.inject(AddressService), 'getListOfToponyms').and.returnValue(of({ data: [] }));
    spyOn(TestBed.inject(UserService), 'getUsersPickList').and.returnValue(of([]));
    fixture = TestBed.createComponent(VolunteersListComponent);
    component = fixture.componentInstance;

  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('should create', () => {
    spyOn(TestBed.inject(VolunteerService), 'getList').and.returnValue(of({ data: { list: [], length: 0 } }));
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('renders restricted Telegram contacts under outdated data with localized labels after a search', async () => {
    registerLocaleData(localeRu);
    const translate = await loadPublicTranslations();
    const http = TestBed.inject(HttpTestingController);
    const url = `${environment.apiUrl}/api/volunteers/get-volunteers`;
    const response = { data: { list: [volunteerWithRestrictedTelegramContacts()], length: 1 } };
    const host: HTMLElement = fixture.nativeElement;
    const settle = () => {
      fixture.detectChanges();
      TestBed.flushEffects();
      fixture.detectChanges();
    };
    const contactCell = () => host.querySelector('td.mat-column-contacts')!;
    const outdatedRows = () => [...contactCell().querySelectorAll('.outdated-data .outer')];
    settle();
    http.expectOne(url).flush(response);
    settle();
    expect(contactCell().textContent).toContain('@current_fixture');
    expect(outdatedRows()).toEqual([]);
    for (const { content } of restrictedTelegramContacts) expect(contactCell().textContent).not.toContain(content);

    const include = Array.from(host.querySelectorAll('mat-checkbox'))
      .find(box => box.textContent?.includes(translate.instant('BASE_LIST.INCLUDE_OUTDATED')));
    include!.querySelector('input')!.click();
    settle();
    const preview = http.expectOne(url);
    expect(preview.request.body.view.includeOutdated).toBeTrue();
    preview.flush(response);
    settle();

    const input = host.querySelector<HTMLInputElement>('[data-cy="table-search-input"]')!;
    const term = restrictedTelegramContacts[0].content;
    input.value = term;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    settle();
    const search = http.expectOne(url);
    expect(search.request.body.search.value).toBe(term);
    expect(search.request.body.view.includeOutdated).toBeTrue();
    search.flush(response);
    settle();

    for (const language of ['en', 'ru'] as const) {
      translate.use(language);
      settle();
      expect(contactCell().querySelector('.outdated-data')?.textContent?.trim())
        .toBe(translate.instant('TABLE.NOTES.OUTDATED_DATA'));
      for (const contact of restrictedTelegramContacts) {
        const row = outdatedRows().find(item => item.querySelector('.inner-right')?.textContent?.trim() === contact.content);
        expect(row?.querySelector('.inner-left')?.getAttribute('title')).withContext(contact.type).toBe(contact[language]);
      }
      expect(outdatedRows().length).toBe(3);
      expect(contactCell().textContent?.match(/@current_fixture/g)?.length).toBe(1);
    }
  });
});
