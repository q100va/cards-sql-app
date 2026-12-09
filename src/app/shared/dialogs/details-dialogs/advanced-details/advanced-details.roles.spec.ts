import { HttpTestingController } from '@angular/common/http/testing';
import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { userSchema } from '../../../../../../shared/schemas/user.schema';
import { environment } from '../../../../../environments/environment';
import type { BaseModel } from '../../../../interfaces/base-model';
import type { DialogData } from '../../../../interfaces/dialog-props';
import { HomeDetailsComponent } from '../../../../pages/home-details/home-details.component';
import { HomesListComponent } from '../../../../pages/homes-list/homes-list.component';
import { PartnerDetailsComponent } from '../../../../pages/partner-details/partner-details.component';
import { PartnersListComponent } from '../../../../pages/partners-list/partners-list.component';
import { SeniorDetailsComponent } from '../../../../pages/senior-details/senior-details.component';
import { SeniorsListComponent } from '../../../../pages/seniors-list/seniors-list.component';
import { UserDetailsComponent } from '../../../../pages/user-details/user-details.component';
import { UsersListComponent } from '../../../../pages/users-list/users-list.component';
import { VolunteerDetailsComponent } from '../../../../pages/volunteer-details/volunteer-details.component';
import { VolunteersListComponent } from '../../../../pages/volunteers-list/volunteers-list.component';
import { AuthService } from '../../../../services/auth.service';
import { MessageWrapperService } from '../../../../services/message.service';
import { RoleService } from '../../../../services/role.service';
import { lifetimePartner } from '../../../../testing/async-lifetime.spec-fixtures';
import { provideComponentTesting } from '../../../../testing/component-test-providers';
import {
  provideResetLookups,
  resetActor,
  resetHome,
  resetSenior,
  resetVolunteer,
} from '../../../../testing/reset.spec-fixtures';

describe('AdvancedDetails role lookup', () => {
  type Operation = Parameters<AuthService['has']>[0];

  const roleUrl = `${environment.apiUrl}/api/roles/get-roles-names-list`;
  const roles = [
    { id: 2, name: 'Manager', passwordResetProtected: false },
    { id: 3, name: 'Administrator', passwordResetProtected: true },
  ];
  let grants: Set<Operation>;
  let http: HttpTestingController;

  beforeEach(async () => {
    grants = new Set<Operation>();
    await TestBed.configureTestingModule({
      imports: [
        HomeDetailsComponent,
        PartnerDetailsComponent,
        SeniorDetailsComponent,
        UserDetailsComponent,
        VolunteerDetailsComponent,
      ],
      providers: [
        ...provideComponentTesting(),
        {
          provide: AuthService,
          useValue: {
            currentUser$: of(resetActor),
            getCurrentUserSnapshot: () => resetActor,
            has: (operation: Operation) => grants.has(operation),
          } satisfies Pick<AuthService, 'currentUser$' | 'getCurrentUserSnapshot' | 'has'>,
        },
      ],
    }).compileComponents();
    provideResetLookups();
    const lookup = TestBed.inject(RoleService).getRolesNamesList;
    if (!jasmine.isSpy(lookup)) throw new Error('Expected the shared fixture lookup spy');
    lookup.and.callThrough();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render<C, T extends BaseModel>(type: Type<C>, config: DialogData<T>, owner: T | null) {
    const fixture = TestBed.createComponent(type);
    fixture.componentRef.setInput('data', {
      ...config,
      object: owner,
      operation: owner ? 'view-edit' : 'create',
      controlsDisable: !!owner,
      addressFilterParams: { ...config.addressFilterParams, readonly: !!owner },
      defaultAddressParams: { countryId: 143, regionId: 20, districtId: 30, localityId: 40 },
    } satisfies DialogData<T>);
    fixture.detectChanges();
    return fixture;
  }

  function userDetails(create = false) {
    const person = resetVolunteer();
    const owner = create ? null : userSchema.parse({
      id: person.id,
      userName: 'sample.user',
      firstName: person.firstName,
      patronymic: person.patronymic,
      lastName: person.lastName,
      roleId: 2,
      roleName: 'Manager',
      isRestricted: person.isRestricted,
      dateOfStart: person.dateOfStart,
      causeOfRestriction: person.causeOfRestriction,
      dateOfRestriction: person.dateOfRestriction,
      address: person.address,
      comment: person.comment,
      orderedContacts: {
        ...person.orderedContacts,
        phoneNumber: [{ id: 62, content: '+79991234567' }],
        telegram: [{ id: 63, content: 'https://t.me/example' }],
        telegramId: [{ id: 64, content: '#1234567' }],
        telegramPhoneNumber: [{ id: 65, content: '+79991234567' }],
      },
      outdatedData: { names: [], userNames: [], contacts: {}, addresses: [] },
    });
    return render(UserDetailsComponent, new UsersListComponent().userDialogConfig, owner);
  }

  it('displays the saved role for a read-only viewer without a role lookup grant', async () => {
    grants.add('VIEW_USER');
    const fixture = userDetails();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Manager');
    expect(fixture.componentInstance.mainForm.controls['roleId'].disabled).toBeTrue();
    http.expectNone(roleUrl);
  });

  it('loads role choices when an authorized editor first enters Edit', () => {
    grants.add('EDIT_USER');
    grants.add('VIEW_LIMITED_USERS_LIST');
    const fixture = userDetails();
    const component = fixture.componentInstance;
    http.expectNone(roleUrl);

    component.onEditClick();
    const request = http.expectOne(roleUrl);
    expect(request.request.method).toBe('GET');
    request.flush({ data: roles });
    expect(component.roles).toEqual(roles);
    expect(component.canSelectRole(roles[1])).toBeFalse();

    component.onViewClick();
    fixture.detectChanges();
    component.onEditClick();
    http.expectNone(roleUrl);
  });

  it('loads role choices for authorized User creation', () => {
    grants.add('ADD_NEW_USER');
    const fixture = userDetails(true);
    http.expectOne(roleUrl).flush({ data: roles });
    expect(fixture.componentInstance.roles).toEqual(roles);
  });

  it('skips the lookup in User create or edit contexts without the corresponding permission', () => {
    grants.add('VIEW_USER');
    const creation = userDetails(true);
    http.expectNone(roleUrl);
    creation.destroy();

    userDetails().componentInstance.onEditClick();
    http.expectNone(roleUrl);
  });

  it('passes a forbidden response to the existing handler and cancels an outstanding lookup on destroy', () => {
    grants.add('EDIT_USER');
    const fixture = userDetails();
    const component = fixture.componentInstance;
    component.onEditClick();
    http.expectOne(roleUrl).flush(null, { status: 403, statusText: 'Forbidden' });
    expect(TestBed.inject(MessageWrapperService).handle).toHaveBeenCalledWith(
      jasmine.objectContaining({ status: 403 }),
      { source: 'OwnerDialog', stage: 'getRolesNamesList', kind: 'user' },
    );

    component.onViewClick();
    component.onEditClick();
    const pending = http.expectOne(roleUrl);
    fixture.destroy();
    expect(pending.cancelled).toBeTrue();
  });

  function testNonUser<C extends { onEditClick(): void }, T extends BaseModel>(
    label: string,
    type: Type<C>,
    config: () => DialogData<T>,
    owner: () => T,
  ): void {
    it(`skips the lookup in ${label} create, view and edit modes`, () => {
      grants.add('ADD_NEW_USER');
      grants.add('EDIT_USER');
      grants.add('VIEW_LIMITED_USERS_LIST');
      const creation = render(type, config(), null);
      http.expectNone(roleUrl);
      creation.destroy();

      const details = render(type, config(), owner());
      http.expectNone(roleUrl);
      details.componentInstance.onEditClick();
      http.expectNone(roleUrl);
    });
  }

  testNonUser('Home', HomeDetailsComponent, () => new HomesListComponent().homeDialogConfig, resetHome);
  testNonUser('Partner', PartnerDetailsComponent, () => new PartnersListComponent().partnerDialogConfig, lifetimePartner);
  testNonUser('Senior', SeniorDetailsComponent, () => new SeniorsListComponent().seniorDialogConfig, resetSenior);
  testNonUser('Volunteer', VolunteerDetailsComponent, () => new VolunteersListComponent().volunteerDialogConfig, resetVolunteer);
});
