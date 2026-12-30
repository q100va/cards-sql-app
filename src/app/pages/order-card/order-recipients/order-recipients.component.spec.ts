import { HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideComponentTesting } from '../../../testing/component-test-providers';
import { getDobroruInstruction, getFullInstruction, getSchoolInstruction, getShortInstruction } from '../../../utils/order-ctrls';

import { OrderRecipientsComponent } from './order-recipients.component';

describe('OrderRecipientsComponent', () => {
  let component: OrderRecipientsComponent;
  let fixture: ComponentFixture<OrderRecipientsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OrderRecipientsComponent],
      providers: provideComponentTesting(),
    }).compileComponents();

    fixture = TestBed.createComponent(OrderRecipientsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('list', []);
    fixture.componentRef.setInput('orderDetails', {
      volunteerFirstName: 'Test', occasionName: 'Test Occasion', forInstitute: false, amount: 0,
    });
    fixture.detectChanges();
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('trims first names and handles both spellings of the volunteer placeholder in every instruction', () => {
    for (const instruction of [getFullInstruction, getShortInstruction, getDobroruInstruction, getSchoolInstruction]) {
      expect(instruction('  Анна-Мария  ')[0].text).toBe('Здравствуйте, Анна-Мария!');
      for (const name of [null, undefined, '', '   ', 'Волонтер', 'Волонтёр', ' ВОЛОНТЁР ', 'волонтер']) {
        expect(instruction(name)[0].text).toBe('Добрый день!');
      }
    }
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
