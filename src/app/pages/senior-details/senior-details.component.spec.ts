import { HttpTestingController } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { provideComponentTesting } from '../../testing/component-test-providers';
import { SeniorsListComponent } from '../seniors-list/seniors-list.component';
import { RoleService } from '../../services/role.service';
import { AddressService } from '../../services/address.service';
import { HomeService } from '../../services/home.service';
import { SeniorService } from '../../services/senior.service';
import { RelationPick, Senior } from '../../interfaces/advanced-model';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SeniorDetailsComponent } from './senior-details.component';
import { seniorCalendarDay, seniorSchema } from '../../../../shared/schemas/senior.schema';
import { seniorPickerTimestamp, seniorPickerValue } from '../../services/date-utils.service';

describe('SeniorDetailsComponent', () => {
  let component: SeniorDetailsComponent;
  let fixture: ComponentFixture<SeniorDetailsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SeniorDetailsComponent],
      providers: provideComponentTesting(),
    }).compileComponents();

    spyOn(TestBed.inject(RoleService), 'getRolesNamesList').and.returnValue(of({ data: [] }));
    spyOn(TestBed.inject(AddressService), 'getListOfToponyms').and.returnValue(of({ data: [] }));
    spyOn(TestBed.inject(HomeService), 'getActiveHomesPickList').and.returnValue(of([]));
    fixture = TestBed.createComponent(SeniorDetailsComponent);
    component = fixture.componentInstance;
    const config = new SeniorsListComponent().seniorDialogConfig;
    fixture.componentRef.setInput('data', { ...config, operation: 'create', controlsDisable: false } satisfies typeof config);
    fixture.detectChanges();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('defaults to the Moscow day and checks required, earlier and same-day dates', () => {
    const start = component.mainForm.controls['dateOfStart'];
    const exit = component.mainForm.controls['dateOfExit'];
    expect(seniorCalendarDay(seniorPickerTimestamp(start.value)!)).toBe(seniorCalendarDay(new Date()));
    expect(seniorPickerValue(new Date('2026-04-30T21:01:00Z'))).toEqual(new Date(2026, 4, 1));
    start.setValue(null);
    expect(start.hasError('required')).toBeTrue();
    start.setValue(new Date(2026, 4, 3));
    exit.setValue(new Date(2026, 4, 2));
    expect(component.mainForm.getError('seniorDates')).toBe('FORM_VALIDATION.EXIT_BEFORE_ADMISSION');
    exit.setValue(new Date(2026, 4, 3));
    expect(component.mainForm.hasError('seniorDates')).toBeFalse();
    start.setValue(new Date(2026, 4, 4));
    expect(component.mainForm.hasError('seniorDates')).toBeTrue();
    exit.setValue(null);
    expect(component.mainForm.hasError('seniorDates')).toBeFalse();
  });

  it('keeps unknown dates empty and preserves the original instant for unchanged picker days', () => {
    expect(seniorSchema.shape.dateOfStart.parse(null)).toBeNull();
    expect(seniorPickerValue(null)).toBeNull();
    const stamp = new Date('2026-04-30T21:53:21.456Z');
    expect(seniorPickerTimestamp(new Date(2026, 4, 1), stamp)).toBe(stamp);
    expect(seniorPickerTimestamp(new Date(2026, 4, 2), stamp)?.toISOString()).toBe('2026-05-02T00:00:00.000Z');
  });

  it('allows Home selection for creation but keeps the existing Home read-only during editing', () => {
    expect(component.homeCtrl.enabled).toBeTrue();
    const getSpouses = spyOn(TestBed.inject(SeniorService), 'getSeniorsPickList').and.returnValue(of([]));
    const existing: Senior = {
      id: 10, firstName: 'Анна', patronymic: null, lastName: 'Иванова', gender: 'female',
      birthDate: '1940-05-12', dateOfStart: new Date('2026-01-02T10:00:00.000Z'),
      confirmedFirstName: true, confirmedPatronymic: false, confirmedLastName: true, confirmedBirthDate: false,
      comment: null, isRestricted: false, causeOfRestriction: null, dateOfRestriction: null,
      infoNote: null, photoLink: null, dateOfConsent: null, personalNoAddr: false,
      kindergarten: null, teacher: null, veteran: null, childOfWar: null, profession: null,
      honoraryStatus: null, interests: null, orthodoxBeliever: null, dateOfExit: null,
      spouseId: null, spouseFullName: null, homeId: 20,
      address: {
        country: { id: 143, name: 'Россия' }, region: { id: 2, shortName: 'Тверская обл.' },
        district: { id: 3, shortName: 'Калининский р-н' }, locality: { id: 4, shortName: 'г. Тверь' },
        fullPostalAddress: 'Тверская область, Тверь',
      },
      home: {
        homeName: 'Дом А', noAddress: false, specialHome: false, acceptableForSchool: true,
        isRestricted: false, dateOfRestriction: null, isClose: false, dateOfClose: null,
      },
      outdatedData: { names: [] },
    };
    const existingFixture = TestBed.createComponent(SeniorDetailsComponent);
    const config = new SeniorsListComponent().seniorDialogConfig;
    existingFixture.componentRef.setInput('data', {
      ...config, operation: 'view-edit', controlsDisable: true, object: existing,
      defaultAddressParams: { countryId: 143, regionId: 2, districtId: 3, localityId: 4 },
      addressFilterParams: { ...config.addressFilterParams, readonly: true },
    } satisfies typeof config);
    existingFixture.detectChanges();
    const editor = existingFixture.componentInstance;
    expect(editor.homeCtrl.disabled).toBeTrue();
    expect(editor.homeCtrl.value?.id).toBe(20);
    expect(editor.homeCtrl.value?.name).toContain('Дом А');

    editor.onEditClick();
    existingFixture.detectChanges();
    expect(editor.isEditModeSignal()).toBeTrue();
    expect(editor.mainForm.get('firstName')?.enabled).toBeTrue();
    expect(editor.homeCtrl.disabled).toBeTrue();
    expect(editor.homeCtrl.value?.id).toBe(20);
    expect(editor.homeCtrl.value?.fullPostalAddress).toBe('Тверская область, Тверь');

    let spouses: RelationPick[] | undefined;
    const subscription = editor.spousePickList$.subscribe(value => { spouses = value; });
    expect(getSpouses).toHaveBeenCalledWith(20);
    expect(spouses).toEqual([]);
    subscription.unsubscribe();
  });
});
