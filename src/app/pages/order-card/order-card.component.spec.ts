import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { HttpTestingController } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { provideComponentTesting } from '../../testing/component-test-providers';
import { OccasionService } from '../../services/occasion.service';
import { OrderService } from '../../services/order.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { resetVolunteer } from '../../testing/reset.spec-fixtures';
import { OrderRecipientsComponent } from './order-recipients/order-recipients.component';

import { OrderCardComponent } from './order-card.component';

describe('OrderCardComponent', () => {
  let component: OrderCardComponent;
  let fixture: ComponentFixture<OrderCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OrderCardComponent],
      providers: [
        ...provideComponentTesting(),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ typeId: '1' })) } satisfies Pick<ActivatedRoute, 'paramMap'>,
        },
      ],
    }).compileComponents();

    spyOn(TestBed.inject(OccasionService), 'getActualOccasions').and.returnValue(of({
      data: [{ id: 1, type: 'OCCASION.BIRTHDAY.NAME', date: null, monthNameKey: null, month: '11', year: 2026, amount: 0, status: 'OCCASION.STATUS.OPEN' }],
    }));
    spyOn(TestBed.inject(OrderService), 'getOrderFiltersData').and.returnValue(of({ data: { regions: [], homes: [] } }));
    fixture = TestBed.createComponent(OrderCardComponent);
    component = fixture.componentInstance;

    fixture.detectChanges();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('greets a newly created order by first name just like a saved order', () => {
    component.volunteer = { ...resetVolunteer(), firstName: 'Светлана', lastName: 'Тестова', patronymic: 'Ивановна' };
    component.list = [{ homeId: 1, postAddress: 'Postal address', infoNote: null, noAddressNote: null, homeRecipients: [] }];
    fixture.detectChanges();
    const recipients = fixture.debugElement.query(By.directive(OrderRecipientsComponent)).injector.get(OrderRecipientsComponent);
    recipients.settingsForm.controls.newerInstruction.setValue(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-order-recipients p').textContent.trim()).toBe('Здравствуйте, Светлана!');
    expect(recipients.buildClipboardText().split('\n')[0]).toBe('Здравствуйте, Светлана!');
  });

  it('should create', () => {
    expect(component).toBeTruthy();
    expect(TestBed.inject(OccasionService).getActualOccasions).toHaveBeenCalledWith('1');
    expect(component.orderTypeId).toBe('1');
  });
});
