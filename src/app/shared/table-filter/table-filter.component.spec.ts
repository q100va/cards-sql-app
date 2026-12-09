import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { FilterComponentSource } from '../../interfaces/base-list';
import { AddressService } from '../../services/address.service';
import { HomeService } from '../../services/home.service';
import { MessageWrapperService } from '../../services/message.service';
import { PartnerService } from '../../services/partner.service';
import { UserService } from '../../services/user.service';
import { provideComponentTesting } from '../../testing/component-test-providers';
import { TableFilterComponent } from './table-filter.component';

describe('TableFilterComponent role lookup', () => {
  const roleListUrl = `${environment.apiUrl}/api/roles/get-roles-names-list`;
  const otherSources: Exclude<FilterComponentSource, 'userList'>[] = [
    'toponymCard', 'toponymList', 'userCard', 'partnerList', 'partnerCard', 'volunteerList',
    'volunteerCard', 'homeList', 'homeCard', 'seniorList', 'seniorCard',
  ];
  let http: HttpTestingController;
  let messages: jasmine.SpyObj<MessageWrapperService>;

  beforeEach(() => {
    messages = jasmine.createSpyObj<MessageWrapperService>('MessageWrapperService', ['handle']);
    TestBed.configureTestingModule({
      imports: [TableFilterComponent],
      providers: [
        ...provideComponentTesting(),
        { provide: AddressService, useValue: { getListOfToponyms: () => of({ data: [] }) } },
        { provide: HomeService, useValue: { getHomesPickList: () => of([]) } },
        { provide: PartnerService, useValue: { getPartnersPickList: () => of([]) } },
        { provide: UserService, useValue: { getUsersPickList: () => of([]) } },
        { provide: MessageWrapperService, useValue: messages },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(source: FilterComponentSource) {
    const fixture = TestBed.createComponent(TableFilterComponent);
    fixture.componentRef.setInput('source', source);
    fixture.componentRef.setInput('defaultAddressParams', { countryId: null, regionId: null, districtId: null, localityId: null });
    fixture.componentRef.setInput('labels', { blockLabel: '', closeLabel: '', notActiveLabel: '' });
    fixture.componentRef.setInput('includeOutdatedOption', false);
    fixture.componentRef.setInput('viewOption', 'all');
    fixture.componentRef.setInput('viewHomeOption', 'all');
    fixture.detectChanges();
    return fixture;
  }

  it('loads and applies the role filter for userList', fakeAsync(() => {
    const fixture = render('userList');
    const component = fixture.componentInstance;
    const roles = [{ id: 7, name: 'Reviewer', passwordResetProtected: false }];
    http.expectOne({ method: 'GET', url: roleListUrl }).flush({ data: roles });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('mat-select[formControlName="roles"]')).not.toBeNull();
    expect(component.rolesList).toEqual(roles);
    const emit = jasmine.createSpy('filterValue');
    component.filterValue.subscribe(emit);
    tick(150);
    component.form.controls.roles.setValue(roles);
    tick(150);
    expect(emit).toHaveBeenCalledWith(jasmine.objectContaining({ roles }));
  }));

  for (const source of otherSources) {
    it(`skips the role lookup for ${source}`, () => {
      const fixture = render(source);
      http.expectNone(roleListUrl);
      expect(fixture.componentInstance.rolesList).toEqual([]);
    });
  }

  it('reports a forbidden response for userList through the existing error handler', () => {
    render('userList');
    http.expectOne(roleListUrl).flush({ code: 'ERRORS.FORBIDDEN', data: null }, {
      status: 403, statusText: 'Forbidden',
    });

    expect(messages.handle).toHaveBeenCalledOnceWith(jasmine.objectContaining({ status: 403 }), {
      source: 'TableFilterComponent',
      stage: 'ngOnInit - getRolesNamesList',
      typeOfList: 'userList',
    });
  });

  it('cancels a pending userList role lookup when the filter is destroyed', () => {
    const fixture = render('userList');
    const request = http.expectOne(roleListUrl);
    fixture.destroy();
    expect(request.cancelled).toBeTrue();
  });
});
