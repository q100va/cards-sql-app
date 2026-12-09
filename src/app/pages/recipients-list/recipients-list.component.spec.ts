import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { HttpTestingController } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { provideComponentTesting } from '../../testing/component-test-providers';
import { OccasionService } from '../../services/occasion.service';
import { RecipientService } from '../../services/recipient.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../services/auth.service';
import { recipientSchema } from '../../../../shared/schemas/recipient.schema';

import { RecipientsListComponent } from './recipients-list.component';

describe('RecipientsListComponent', () => {
  let component: RecipientsListComponent;
  let fixture: ComponentFixture<RecipientsListComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RecipientsListComponent],
      providers: [
        ...provideComponentTesting(),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ occasionId: '1' })) } satisfies Pick<ActivatedRoute, 'paramMap'>,
        },
      ],
    }).compileComponents();

    spyOn(TestBed.inject(OccasionService), 'getOccasionById').and.returnValue(of({
      data: { id: 1, type: 'OCCASION.BIRTHDAY.NAME', date: null, monthNameKey: null, month: null, year: 2026, amount: 0, status: 'OCCASION.STATUS.OPEN' },
    }));
    const recipient = recipientSchema.parse({
      id: 1, fullName: 'Sample Recipient', birthDay: 3, birthMonth: 9, birthYear: null,
      category: 'ordinary', acceptableForSchool: false, regionName: 'Sample Region', homeName: 'Sample Home',
      plusAmount: 0, specialComment: '', isAbsent: false,
    });
    spyOn(TestBed.inject(RecipientService), 'getRecipientsByOccasion')
      .and.returnValue(of({ data: { list: [recipient], length: 1 } }));
    TestBed.inject(TranslateService).use('en');
  });

  function render() {
    fixture = TestBed.createComponent(RecipientsListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('should create', () => {
    render();
    expect(component).toBeTruthy();
    expect(TestBed.inject(OccasionService).getOccasionById).toHaveBeenCalledWith(1);
    expect(component.occasionId).toBe(1);
  });

  it('renders recipients without an empty row menu or send action for the reviewer', async () => {
    spyOn(TestBed.inject(AuthService), 'has').and.callFake((operation) => operation === 'VIEW_FULL_RECIPIENTS_LIST');
    render();
    expect(fixture.nativeElement.textContent).toContain('Sample Recipient');
    expect(fixture.nativeElement.querySelector('[data-cy="send-recipient-btn"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-cy="add-recipient-btn"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-cy="delete-recipient-btn"]')).toBeNull();
    expect(await TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(MatMenuHarness)).toEqual([]);
  });

  it('keeps recipient deletion available to an authorized operator', async () => {
    spyOn(TestBed.inject(AuthService), 'has').and.callFake((operation) => operation === 'DELETE_RECIPIENT');
    render();
    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
    await menu.open();
    const items = await menu.getItems();
    expect(items.length).toBe(1);
    expect(await items[0].getText()).toContain('RECIPIENT.MENU.DELETE_RECIPIENT');
    expect(await items[0].isDisabled()).toBeFalse();
  });
});
