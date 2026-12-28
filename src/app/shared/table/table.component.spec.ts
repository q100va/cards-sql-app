import { registerLocaleData } from '@angular/common';
import localeRu from '@angular/common/locales/ru';
import { HttpTestingController } from '@angular/common/http/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of } from 'rxjs';
import { provideComponentTesting } from '../../testing/component-test-providers';
import { PartnersListComponent } from '../../pages/partners-list/partners-list.component';
import { PartnerService } from '../../services/partner.service';
import { HomeService } from '../../services/home.service';
import { RoleService } from '../../services/role.service';
import { AddressService } from '../../services/address.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TableComponent } from './table.component';
import type { Kind } from '../../interfaces/advanced-model';
import type { Home } from '../../interfaces/advanced-model';
import { By } from '@angular/platform-browser';
import { HomesListComponent } from '../../pages/homes-list/homes-list.component';
import { SeniorsListComponent } from '../../pages/seniors-list/seniors-list.component';
import { SeniorService } from '../../services/senior.service';
import { FileService } from '../../services/file.service';
import { resetSenior } from '../../testing/reset.spec-fixtures';
import { BaseListComponent } from '../base-list/base-list.component';
import { MessageWrapperService } from '../../services/message.service';
import { homeSchema, homesQueryDTOSchema } from '../../../../shared/schemas/home.schema';
import { environment } from '../../../environments/environment';
import { TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../services/auth.service';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';

describe('TableComponent', () => {
  let component: TableComponent<Kind>;
  let fixture: ComponentFixture<TableComponent<Kind>>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TableComponent],
      providers: provideComponentTesting(),
    }).compileComponents();

    spyOn(TestBed.inject(PartnerService), 'getList').and.returnValue(of({ data: { list: [], length: 0 } }));
    spyOn(TestBed.inject(RoleService), 'getRolesNamesList').and.returnValue(of({ data: [] }));
    spyOn(TestBed.inject(HomeService), 'getHomesPickList').and.returnValue(of([]));
    spyOn(TestBed.inject(AddressService), 'getListOfToponyms').and.returnValue(of({ data: [] }));
    fixture = TestBed.createComponent(TableComponent);
    component = fixture.componentInstance;
    const host = new PartnersListComponent();
    fixture.componentRef.setInput('kind', 'partner');
    fixture.componentRef.setInput('params', host.params);
    fixture.componentRef.setInput('ownerDialogConfig', host.partnerDialogConfig);
    fixture.detectChanges();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders and exports the same resident calendar dates in both languages', async () => {
    registerLocaleData(localeRu);
    const list = ['1949-09-29', '1800-09-29', null].map((birthDate, id) => ({
      ...resetSenior(), id: id + 1, birthDate,
      dateOfStart: id ? null : new Date('2026-01-31T21:02:03Z'),
      dateOfExit: id ? null : new Date('2026-02-01T21:00:00Z'),
    }));
    spyOn(TestBed.inject(SeniorService), 'getList').and.returnValue(of({ data: { list, length: list.length } }));
    const exportFile = spyOn(TestBed.inject(FileService), 'export').and.resolveTo();
    const seniors = new SeniorsListComponent();
    const table = TestBed.createComponent(TableComponent);
    table.componentRef.setInput('kind', 'senior');
    table.componentRef.setInput('params', seniors.params);
    table.componentRef.setInput('ownerDialogConfig', seniors.seniorDialogConfig);
    for (const [language, dates] of Object.entries({
      ru: ['29.09.1949', '29.09.1800', ''],
      en: ['09/29/1949', '09/29/1800', ''],
    })) {
      TestBed.inject(TranslateService).use(language);
      table.detectChanges();
      TestBed.flushEffects();
      table.detectChanges();
      const cells = table.debugElement.queryAll(By.css('td.mat-column-birthDate'));
      expect(cells.map(cell => cell.nativeElement.textContent.trim())).toEqual(dates);
      const admissions = [language === 'ru' ? '01.02.2026' : '02/01/2026', '', ''];
      const exits = [language === 'ru' ? '02.02.2026' : '02/02/2026', '', ''];
      expect(table.debugElement.queryAll(By.css('td.mat-column-dateOfStart')).map(cell => cell.nativeElement.textContent.trim())).toEqual(admissions);
      expect(table.debugElement.queryAll(By.css('td.mat-column-dateOfExit')).map(cell => cell.nativeElement.textContent.trim())).toEqual(exits);
      await table.componentInstance.exportToExcel();
      expect(exportFile.calls.mostRecent().args[0]).toEqual(
        dates.map((birthDate, i) => jasmine.objectContaining({ birthDate, dateOfStart: admissions[i], dateOfExit: exits[i] })),
      );
    }
  });
});

describe('TableComponent request loading and error fallback', () => {
  let fixture: ComponentFixture<TableComponent<Kind>>;
  let component: TableComponent<Kind>;
  let http: HttpTestingController;
  let handleError: jasmine.Spy<MessageWrapperService['handle']>;
  let granted: Set<string>;
  const url = `${environment.apiUrl}/api/homes/get-homes`;
  const rowA: Home = homeSchema.parse({
    id: 10, homeName: 'Page A Home', officialName: 'Page A Official Home',
    noAddress: false, specialHome: false, acceptableForSchool: true,
    isRestricted: false, causeOfRestriction: null, dateOfRestriction: null,
    dateOfStart: '2026-01-15T00:00:00.000Z', comment: null, infoNote: null,
    address: {
      id: 50, country: { id: 143, name: 'Country' }, region: { id: 20, shortName: 'Region' },
      district: { id: 30, shortName: 'District' }, locality: { id: 40, shortName: 'Locality' },
      postalCode: '123456', postalName: 'Home Recipient', postalAddressPart: 'Building 1',
      fullPostalAddress: '123456 Country, Region, District, Locality, Building 1', isRecoverable: true,
    },
    orderedContacts: {}, outdatedData: { contacts: {}, addresses: [], officialNames: [], coordinations: [] },
    coordinations: [], dateOfLastUpdate: null, isClose: false, dateOfClose: null,
  });
  const rowB: Home = { ...rowA, id: 20, homeName: 'Page B Home', officialName: 'Page B Official Home' };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TableComponent], providers: provideComponentTesting(),
    }).compileComponents();
    spyOn(TestBed.inject(RoleService), 'getRolesNamesList').and.returnValue(of({ data: [] }));
    spyOn(TestBed.inject(PartnerService), 'getPartnersPickList').and.returnValue(of([]));
    spyOn(TestBed.inject(AddressService), 'getListOfToponyms').and.returnValue(of({ data: [] }));
    handleError = spyOn(TestBed.inject(MessageWrapperService), 'handle').and.stub();
    granted = new Set();
    spyOn(TestBed.inject(AuthService), 'has').and.callFake((operation) => granted.has(operation));
    TestBed.inject(TranslateService).use('en');
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function updateView() {
    TestBed.flushEffects();
    fixture.detectChanges();
  }

  function takePage(page: number) {
    const request = http.expectOne(url);
    expect(request.request.method).toBe('POST');
    expect(request.request.body.page).toEqual({ size: 5, number: page });
    return request;
  }

  function start() {
    fixture = TestBed.createComponent(TableComponent);
    component = fixture.componentInstance;
    const config = new HomesListComponent();
    fixture.componentRef.setInput('kind', 'home');
    fixture.componentRef.setInput('params', config.params);
    fixture.componentRef.setInput('ownerDialogConfig', config.homeDialogConfig);
    fixture.detectChanges();
    updateView();
    return takePage(0);
  }

  function requestPage(page: number) {
    component.onChangedPage({
      pageIndex: page, pageSize: 5, previousPageIndex: component.pageIndex(), length: component.length(),
    });
    updateView();
    return takePage(page);
  }

  function baseList(): BaseListComponent {
    return fixture.debugElement.query(By.directive(BaseListComponent)).injector.get(BaseListComponent);
  }

  function expectRows(rows: Home[], length: number) {
    updateView();
    expect(component.owners).toEqual(rows);
    expect(component.dataSource.data).toEqual(rows);
    expect(component.dataSource.filteredData).toEqual(rows);
    expect(component.length()).toBe(length);
    expect(component.paginator.length).toBe(length);
    const element: HTMLElement = fixture.nativeElement;
    expect(Array.from(element.querySelectorAll('td.mat-column-homeName'), cell => cell.textContent?.trim()))
      .toEqual(rows.map(row => row.homeName));
    if (!rows.length) {
      expect(element.querySelector('tr.mat-row')?.textContent ?? '').toContain('TABLE.NO_DATA_FOR_QUERY');
    }
  }

  it('sends a schema-valid name sort when the Home name header is clicked', () => {
    start().flush({ data: { list: [rowA], length: 1 } });
    updateView();
    const element: HTMLElement = fixture.nativeElement;
    const header = element.querySelector<HTMLTableCellElement>('th.mat-column-homeName')!;

    for (const direction of ['asc', 'desc'] as const) {
      header.click();
      updateView();
      const request = takePage(0);
      const body = request.request.serializeBody();
      if (typeof body !== 'string') throw new Error('Expected a JSON list request');
      const parsed = homesQueryDTOSchema.safeParse(JSON.parse(body));
      expect(parsed.success).toBeTrue();
      expect(parsed.data?.sort).toEqual([{ field: 'name', direction }]);
      request.flush({ data: { list: [rowA], length: 1 } });
      updateView();
    }
  });

  it('opens a Home card for a reviewer and hides unfinished relationship and mutation actions', async () => {
    granted = new Set(['VIEW_HOME', 'VIEW_FULL_HOMES_LIST', 'VIEW_FULL_SENIORS_LIST', 'VIEW_FULL_PARTNERS_LIST']);
    start().flush({ data: { list: [rowA], length: 1 } });
    updateView();
    const openCard = spyOn(component, 'onOpenOwnerCardClick').and.stub();
    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
    await menu.open();
    const items = await menu.getItems();
    expect(items.length).toBe(1);
    expect(await items[0].getText()).toContain('TABLE.MENU.OPEN_CARD');
    await items[0].click();
    expect(openCard).toHaveBeenCalledOnceWith(rowA.id);
  });

  it('has no row menu when only list access and unfinished relationship actions are available', async () => {
    granted = new Set(['VIEW_FULL_HOMES_LIST', 'VIEW_FULL_SENIORS_LIST', 'VIEW_FULL_PARTNERS_LIST']);
    start().flush({ data: { list: [rowA], length: 1 } });
    updateView();
    const menus = await TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(MatMenuHarness);
    expect(menus).toEqual([]);
  });

  it('retains authorized maintenance actions and disables them for incompatible record state', async () => {
    granted = new Set(['BLOCK_HOME', 'UNBLOCK_HOME', 'DELETE_HOME']);
    start().flush({ data: { list: [rowA], length: 1 } });
    updateView();
    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
    await menu.open();
    const items = await menu.getItems();
    expect(await Promise.all(items.map((item) => item.getText()))).toEqual([
      jasmine.stringMatching(/TABLE\.MENU\.BLOCK_OWNER$/),
      jasmine.stringMatching(/TABLE\.MENU\.UNBLOCK_OWNER$/),
      jasmine.stringMatching(/TABLE\.MENU\.DELETE_OWNER$/),
    ]);
    expect(await Promise.all(items.map((item) => item.isDisabled()))).toEqual([false, true, false]);
  });

  it('keeps loading owned by pending page B when switchMap cancels page A, then displays B', () => {
    start().flush({ data: { list: [rowA], length: 12 } });
    expectRows([rowA], 12);
    const requestA = requestPage(1);
    expect(component.loading()).toBeTrue();
    expect(baseList().showSpinner()).toBeTrue();
    const requestB = requestPage(2);

    expect(requestA.cancelled).toBeTrue();
    expect(requestB.cancelled).toBeFalse();
    expect(component.loading()).toBeTrue();
    expect(baseList().showSpinner()).toBeTrue();
    requestB.flush({ data: { list: [rowB], length: 12 } });
    expectRows([rowB], 12);
    expect(component.loading()).toBeFalse();
    expect(baseList().showSpinner()).toBeFalse();
    expect(handleError).not.toHaveBeenCalled();
  });

  it('applies a successful empty page through the normal row/count and empty-state update path', () => {
    start().flush({ data: { list: [rowA], length: 12 } });
    expectRows([rowA], 12);
    const requestB = requestPage(1);
    expect(component.loading()).toBeTrue();
    requestB.flush({ data: { list: [], length: 0 } });

    expectRows([], 0);
    expect(component.loading()).toBeFalse();
    expect(baseList().showSpinner()).toBeFalse();
    expect(handleError).not.toHaveBeenCalled();
  });

  it('applies the failed current page fallback to rows/count and empty state, then accepts a later request', () => {
    start().flush({ data: { list: [rowA], length: 12 } });
    expectRows([rowA], 12);
    const requestB = requestPage(1);
    expect(component.loading()).toBeTrue();
    expect(baseList().showSpinner()).toBeTrue();
    requestB.flush({ message: 'Homes unavailable' }, { status: 500, statusText: 'Server Error' });

    expectRows([], 0);
    expect(component.loading()).toBeFalse();
    expect(baseList().showSpinner()).toBeFalse();
    expect(handleError).toHaveBeenCalledWith(
      jasmine.any(HttpErrorResponse), jasmine.objectContaining({ source: 'home-list', stage: 'getList' }),
    );

    const requestC = requestPage(0);
    expect(component.loading()).toBeTrue();
    requestC.flush({ data: { list: [rowB], length: 7 } });
    expectRows([rowB], 7);
    expect(component.loading()).toBeFalse();
    expect(baseList().showSpinner()).toBeFalse();
  });
});
