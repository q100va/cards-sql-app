import { HttpTestingController } from '@angular/common/http/testing';
import { firstValueFrom, of } from 'rxjs';
import { registerLocaleData } from '@angular/common';
import localeRu from '@angular/common/locales/ru';
import { Router } from '@angular/router';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { ORDER_STATUSES, ORDER_STATUS } from '../../../../shared/constants/orders';
import { orderSchema } from '../../../../shared/schemas/order.schema';
import { provideComponentTesting } from '../../testing/component-test-providers';
import { loadPublicTranslations } from '../../testing/public-translations.spec-fixtures';
import { AuthService } from '../../services/auth.service';
import { OrderService } from '../../services/order.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { OrdersListComponent } from './orders-list.component';

describe('OrdersListComponent', () => {
  let component: OrdersListComponent;
  let fixture: ComponentFixture<OrdersListComponent>;

  beforeEach(async () => {
    registerLocaleData(localeRu);
    await TestBed.configureTestingModule({
      imports: [OrdersListComponent],
      providers: provideComponentTesting(),
    }).compileComponents();

    const order = orderSchema.parse({
      id: 2, date: new Date(), amount: 1, userName: 'Sample Coordinator',
      volunteerName: 'Sample Volunteer', instituteName: null, contact: 'sample@example.com',
      status: ORDER_STATUSES[ORDER_STATUS.PENDING].key, statusId: ORDER_STATUS.PENDING,
      source: 'ORDER.CARD.SOURCE.SITE', occasion: 'OCCASION.BIRTHDAY.NAME 2026', occasionStatus: 1,
      comment: null,
    });
    spyOn(TestBed.inject(OrderService), 'getOrders').and.returnValue(of({
      data: {
        list: [order], length: 1,
        options: {
          users: [],
          statuses: [{ value: ORDER_STATUS.ACCEPTED, label: 'Accepted' }],
          sources: [{ value: 2, label: 'Website' }],
          nodes: [{
            key: '1', label: 'Birthday', data: { type: 1, month: null, year: null },
            children: [{
              key: '1-1', label: 'January', data: { type: 1, month: 1, year: null },
              children: [{ key: '1-1-2026', label: '2026', data: { type: 1, month: 1, year: 2026 } }],
            }],
          }],
        },
      },
    }));
  });

  function render() {
    fixture = TestBed.createComponent(OrdersListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('should create', () => {
    render();
    expect(component).toBeTruthy();
  });

  it('localizes the API status and keeps the order card as the only reviewer action', async () => {
    const translate = await loadPublicTranslations();
    spyOn(TestBed.inject(AuthService), 'has').and.callFake((operation) =>
      operation === 'VIEW_ORDER' || operation === 'VIEW_FULL_ORDERS_LIST');
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    render();
    expect(fixture.nativeElement.textContent).toContain('Pending');
    expect(fixture.nativeElement.textContent).not.toContain('ORDER.CARD.STATUS.PENDING');
    expect(await firstValueFrom(component.statusOptions$)).toEqual([{ value: ORDER_STATUS.ACCEPTED, label: 'Confirmed' }]);
    expect((await firstValueFrom(component.nodes$))[0].label).toBe('Birthdays');

    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
    await menu.open();
    const items = await menu.getItems();
    expect(items.length).toBe(1);
    expect(await items[0].getText()).toContain(translate.instant('ORDER.TABLE.VIEW'));
    await items[0].click();
    expect(navigate).toHaveBeenCalledOnceWith(['/orders/order', 2, 0]);

    translate.use('ru');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ожидает подтверждения');
    expect(await firstValueFrom(component.statusOptions$)).toEqual([{
      value: ORDER_STATUS.ACCEPTED, label: translate.instant(ORDER_STATUSES[ORDER_STATUS.ACCEPTED].key),
    }]);
    expect((await firstValueFrom(component.sourceOptions$))[0].label).toBe(translate.instant('ORDER.CARD.SOURCE.SITE'));
    const [occasion] = await firstValueFrom(component.nodes$);
    expect(occasion.label).toBe(translate.instant('OCCASION.BIRTHDAY.NAME'));
    expect(occasion.children?.[0]?.label).toBe(translate.instant('OCCASION.MONTH.JANUARY.OPT'));
    expect(occasion.children?.[0]?.children?.[0]).toEqual(jasmine.objectContaining({
      label: '2026', data: { type: 1, month: 1, year: 2026 },
    }));
    expect(TestBed.inject(OrderService).getOrders).toHaveBeenCalledTimes(1);
  });

  it('keeps the table available to list-only users without an empty row menu', async () => {
    spyOn(TestBed.inject(AuthService), 'has').and.callFake((operation) => operation === 'VIEW_FULL_ORDERS_LIST');
    render();
    expect(fixture.nativeElement.textContent).toContain('Sample Volunteer');
    expect(await TestbedHarnessEnvironment.loader(fixture).getAllHarnesses(MatMenuHarness)).toEqual([]);
  });
});
