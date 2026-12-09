import { HttpTestingController } from '@angular/common/http/testing';
import {
  TestBed,
  fakeAsync,
  flushMicrotasks,
  tick,
} from '@angular/core/testing';
import { delay, of } from 'rxjs';
import {
  updateUserDataSchema,
  userSchema,
} from '../../../../shared/schemas/user.schema';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../services/auth.service';
import { provideComponentTesting } from '../../testing/component-test-providers';
import {
  provideResetLookups,
  resetActor,
  resetVolunteer,
} from '../../testing/reset.spec-fixtures';
import { UsersListComponent } from '../users-list/users-list.component';
import { UserDetailsComponent } from './user-details.component';
import { RoleService } from '../../services/role.service';
import { AddressService } from '../../services/address.service';

describe('UserDetailsComponent shared save preflight', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [UserDetailsComponent],
      providers: [
        ...provideComponentTesting(),
        {
          provide: AuthService,
          useValue: {
            currentUser$: of(resetActor),
            getCurrentUserSnapshot: () => resetActor,
            has: (operation: Parameters<AuthService['has']>[0]) => operation === 'EDIT_USER',
          } satisfies Pick<
            AuthService,
            'currentUser$' | 'getCurrentUserSnapshot' | 'has'
          >,
        },
      ],
    }).compileComponents();
    provideResetLookups();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('requires the username preflight before duplicate checking and allows a corrected username to proceed through saving', fakeAsync(() => {
    const person = resetVolunteer();
    const persisted = userSchema.parse({
      id: person.id,
      userName: 'current.user',
      firstName: person.firstName,
      patronymic: person.patronymic,
      lastName: person.lastName,
      roleId: 2,
      roleName: 'Manager',
      isRestricted: false,
      causeOfRestriction: null,
      dateOfRestriction: null,
      dateOfStart: person.dateOfStart,
      comment: null,
      address: person.address,
      orderedContacts: {
        ...person.orderedContacts,
        phoneNumber: [{ id: 62, content: '+79991234567' }],
        telegram: [{ id: 63, content: 'https://t.me/editor' }],
        telegramId: [{ id: 64, content: '#1234567' }],
        telegramPhoneNumber: [{ id: 65, content: '+79991234567' }],
      },
      outdatedData: { names: [], userNames: [], contacts: {}, addresses: [] },
    });

    const roles = [
      { id: 1, name: 'Editor', passwordResetProtected: true },
      { id: 2, name: 'Manager', passwordResetProtected: false },
    ];

    (
      TestBed.inject(RoleService).getRolesNamesList as jasmine.Spy
    ).and.returnValue(of({ data: roles }));
    const fixture = TestBed.createComponent(UserDetailsComponent);
    const component = fixture.componentInstance;
    const config = new UsersListComponent().userDialogConfig;
    fixture.componentRef.setInput('data', {
      ...config,
      operation: 'view-edit',
      controlsDisable: true,
      object: persisted,
      addressFilterParams: { ...config.addressFilterParams, readonly: true },
      defaultAddressParams: {
        countryId: 143,
        regionId: 20,
        districtId: 30,
        localityId: 40,
      },
    } satisfies typeof config);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const baseUrl = `${environment.apiUrl}/api/users`;
    const has = spyOn(TestBed.inject(AuthService), 'has').and.callFake(
      (operation) => operation === 'EDIT_USER' || operation === 'CHANGE_USER_PASSWORD',
    );
    const action = () => fixture.nativeElement.querySelector('button.password');
    expect(component.canSelectRole({ id: 3, name: 'Administrator', passwordResetProtected: true })).toBeFalse();
    expect(component.canSelectRole({ id: 4, name: 'Ordinary', passwordResetProtected: false })).toBeTrue();
    const actor = spyOn(TestBed.inject(AuthService), 'getCurrentUserSnapshot')
      .and.returnValue({ ...resetActor, id: persisted.id });
    expect(component.canSelectRole({ id: 4, name: 'Ordinary', passwordResetProtected: false })).toBeFalse();
    expect(component.canSelectRole(roles[1])).toBeTrue();
    actor.and.returnValue(resetActor);
    expect(action()).toBeNull();
    component.onEditClick();
    fixture.detectChanges();
    expect(action()?.textContent).toContain('PASSWORD_UI.RESET');
    component.onViewClick();
    fixture.detectChanges();
    expect(action()).toBeNull();
    component.onEditClick();
    has.and.callFake((operation) => operation === 'EDIT_USER');
    fixture.detectChanges();
    expect(action()).toBeNull();
    has.and.callFake((operation) => operation === 'EDIT_USER' || operation === 'CHANGE_USER_PASSWORD');
    fixture.detectChanges();
    expect(action()).not.toBeNull();
    // Hide reset when the target role is protected.
    component.roles = [roles[0], { ...roles[1], passwordResetProtected: true }];
    fixture.detectChanges();
    expect(action()).toBeNull();

    // Hide reset when role information is unavailable.
    component.roles = [];
    fixture.detectChanges();
    expect(action()).toBeNull();

    // Restore the ordinary target role.
    component.roles = roles;
    fixture.detectChanges();
    expect(action()?.textContent).toContain('PASSWORD_UI.RESET');

    // Unsaved role changes must not affect password reset availability.
    component.mainForm.controls['roleId'].setValue(1);
    fixture.detectChanges();

    expect(component.existingOwner?.roleId).toBe(2);
    expect(action()?.textContent).toContain('PASSWORD_UI.RESET');

    // A protected persisted role remains protected.
    component.roles = [roles[0], { ...roles[1], passwordResetProtected: true }];

    fixture.detectChanges();
    expect(action()).toBeNull();

    component.mainForm.controls['roleId'].setValue(2);
    component.roles = roles;
    fixture.detectChanges();

    component.mainForm.controls['userName'].setValue('taken.user');
    component.mainForm.controls['comment'].setValue('Keep my edit');
    tick();
    expect(component.mainForm.valid).toBeTrue();
    expect(component.IsSaveDisabledSignal()).toBeFalse();

    component.onSaveClick('justSave');
    const taken = http.expectOne(
      `${baseUrl}/check-user-name?userName=taken.user&id=10`,
    );
    expect(taken.request.method).toBe('GET');
    http.expectNone(`${baseUrl}/check-user-data/`);
    http.expectNone(`${baseUrl}/update-user`);
    taken.flush({ data: true });
    flushMicrotasks();
    expect(component.showSpinner()).toBeFalse();
    expect(component.isEditModeSignal()).toBeTrue();
    expect(component.mainForm.controls['comment'].value).toBe('Keep my edit');
    http.expectNone(`${baseUrl}/check-user-data/`);
    http.expectNone(`${baseUrl}/update-user`);

    component.mainForm.controls['userName'].setValue('available.user');
    tick();
    component.onSaveClick('justSave');
    const available = http.expectOne(
      `${baseUrl}/check-user-name?userName=available.user&id=10`,
    );
    http.expectNone(`${baseUrl}/check-user-data/`);
    available.flush({ data: false });
    const duplicates = http.expectOne(`${baseUrl}/check-user-data/`);
    http.expectNone(`${baseUrl}/update-user`);
    duplicates.flush({ data: { duplicatesName: [], duplicatesContact: [] } });
    flushMicrotasks();
    const update = http.expectOne(`${baseUrl}/update-user`);
    expect(
      updateUserDataSchema.safeParse(update.request.body).success,
    ).toBeTrue();
    expect(update.request.body).toEqual({
      id: persisted.id,
      changingData: {
        main: { userName: 'available.user', comment: 'Keep my edit' },
        address: null,
        contacts: null,
      },
      restoringData: {
        names: null,
        userNames: null,
        addresses: null,
        contacts: {},
      },
      outdatingData: {
        names: null,
        userName: persisted.userName,
        address: null,
        contacts: null,
      },
      deletingData: {
        names: null,
        userNames: null,
        addresses: null,
        contacts: null,
      },
    });
    update.flush({
      data: {
        ...persisted,
        userName: 'available.user',
        comment: 'Keep my edit',
      },
    });
    tick();
    expect(component.existingOwner?.userName).toBe('available.user');
    expect(component.mainForm.controls['userName'].value).toBe(
      'available.user',
    );
    expect(component.isEditModeSignal()).toBeFalse();
    fixture.detectChanges();
    expect(action()).toBeNull();
    expect(component.showSpinner()).toBeFalse();
  }));

  it('hides password reset in creation mode even with reset authority', () => {
    spyOn(TestBed.inject(AuthService), 'has').and.returnValue(true);
    const fixture = TestBed.createComponent(UserDetailsComponent);
    const config = new UsersListComponent().userDialogConfig;
    fixture.componentRef.setInput('data', {
      ...config,
      operation: 'create',
      object: null,
    });
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('input[type=password]'),
    ).not.toBeNull();
    expect(fixture.nativeElement.querySelector('button.password')).toBeNull();
  });

  it('preserves the address and resets the initial values after saving a role change', fakeAsync(() => {
    const person = resetVolunteer();
    const persisted = userSchema.parse({
      id: person.id,
      userName: 'current.user',
      firstName: person.firstName,
      patronymic: person.patronymic,
      lastName: person.lastName,
      roleId: 2,
      roleName: 'Manager',
      isRestricted: false,
      causeOfRestriction: null,
      dateOfRestriction: null,
      dateOfStart: person.dateOfStart,
      comment: null,
      address: person.address,
      orderedContacts: {
        ...person.orderedContacts,
        phoneNumber: [{ id: 62, content: '+79991234567' }],
        telegram: [{ id: 63, content: 'https://t.me/editor' }],
        telegramId: [{ id: 64, content: '#1234567' }],
        telegramPhoneNumber: [{ id: 65, content: '+79991234567' }],
      },
      outdatedData: { names: [], userNames: [], contacts: {}, addresses: [] },
    });

    const roles = [
      { id: 1, name: 'Editor', passwordResetProtected: true },
      { id: 2, name: 'Manager', passwordResetProtected: false },
    ];

    (
      TestBed.inject(RoleService).getRolesNamesList as jasmine.Spy
    ).and.returnValue(of({ data: roles }));

    (
      TestBed.inject(AddressService).getListOfToponyms as jasmine.Spy
    ).and.callFake(
      (_ids, type: 'countries' | 'regions' | 'districts' | 'localities') =>
        of({
          data: [
            {
              id: {
                countries: 143,
                regions: 20,
                districts: 30,
                localities: 40,
              }[type],
              name: type,
            },
          ],
        }).pipe(delay(10)),
    );

    const fixture = TestBed.createComponent(UserDetailsComponent);
    const component = fixture.componentInstance;
    const config = new UsersListComponent().userDialogConfig;

    const addressParams = {
      countryId: 143,
      regionId: 20,
      districtId: 30,
      localityId: 40,
    };

    fixture.componentRef.setInput('data', {
      ...config,
      operation: 'view-edit',
      controlsDisable: true,
      object: persisted,
      addressFilterParams: { ...config.addressFilterParams, readonly: true },
      defaultAddressParams: { ...addressParams },
    } satisfies typeof config);

    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();

    const addressFilter = component['addressFilterComponent'];
    expect(addressFilter).toBeDefined();

    const expectAddressPreserved = () => {
      expect(addressFilter.form.getRawValue()).toEqual(
        jasmine.objectContaining({
          country: 143,
          region: 20,
          district: 30,
          locality: 40,
        }),
      );
    };

    // Verify the original address in view mode.
    expectAddressPreserved();

    component.onEditClick();
    tick(100);
    fixture.detectChanges();

    expectAddressPreserved();

    // Change only the user's role.
    component.mainForm.controls['roleId'].setValue(1);
    tick();
    fixture.detectChanges();

    expect(component.mainForm.valid).toBeTrue();
    expect(component.IsSaveDisabledSignal()).toBeFalse();

    const http = TestBed.inject(HttpTestingController);
    const baseUrl = `${environment.apiUrl}/api/users`;

    component.onSaveClick('justSave');

    const preflight = http.match((req) =>
      req.url.startsWith(`${baseUrl}/check-user-name`),
    );

    preflight.forEach((req) => req.flush({ data: false }));

    const duplicates = http.expectOne(`${baseUrl}/check-user-data/`);
    duplicates.flush({
      data: { duplicatesName: [], duplicatesContact: [] },
    });

    flushMicrotasks();

    const update = http.expectOne(`${baseUrl}/update-user`);

    expect(
      updateUserDataSchema.safeParse(update.request.body).success,
    ).toBeTrue();

    expect(update.request.body.changingData.main.roleId).toBe(1);
    expect(update.request.body.changingData.address).toBeNull();

    update.flush({
      data: {
        ...persisted,
        roleId: 1,
        roleName: 'Editor',
      },
    });

    tick(100);
    fixture.detectChanges();

    // Verify the saved user and restored view state.
    expect(component.existingOwner?.roleId).toBe(1);
    expect(component.isEditModeSignal()).toBeFalse();
    expect(component.showSpinner()).toBeFalse();
    expectAddressPreserved();

    // Re-enter edit mode without making any changes.
    component.onEditClick();
    tick(100);
    fixture.detectChanges();

    expectAddressPreserved();
    expect(component.mainForm.controls['roleId'].value).toBe(1);
    expect(component.IsSaveDisabledSignal()).toBeTrue();
  }));
});
