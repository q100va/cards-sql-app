import { formatDate, registerLocaleData } from '@angular/common';
import localeRu from '@angular/common/locales/ru';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { AuditService } from '../../services/audit.service';
import { provideComponentTesting } from '../../testing/component-test-providers';
import { loadPublicTranslations } from '../../testing/public-translations.spec-fixtures';
import { AuditTableComponent } from './audit-table.component';
import { auditPageSchema } from '../../../../shared/schemas/audit.schema';

describe('AuditTableComponent filter control semantics', () => {
  let fixture: ComponentFixture<AuditTableComponent>;
  let component: AuditTableComponent;
  let getPage: jasmine.Spy<AuditService['getAuditPage']>;
  const textFilters = [
    { property: 'pendingEntityId', field: 'entityId', label: 'entity ID', value: '42' },
    { property: 'pendingUserId', field: 'userId', label: 'user ID', value: '7' },
    { property: 'pendingCorrelationId', field: 'correlationId', label: 'correlation ID', value: 'request-7' },
  ] as const;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AuditTableComponent], providers: provideComponentTesting(),
    }).compileComponents();
    await loadPublicTranslations();
    getPage = spyOn(TestBed.inject(AuditService), 'getAuditPage').and.returnValue(of({ data: { rows: [], count: 0 } }));
  });

  function render() {
    fixture = TestBed.createComponent(AuditTableComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  function button(name: string): HTMLButtonElement {
    const host: HTMLElement = fixture.nativeElement;
    const control = host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
    expect(control).not.toBeNull();
    if (!control) throw new Error(`Expected native ${name} button`);
    expect(control.type).toBe('button');
    return control;
  }

  it('renders named native non-submit controls without making empty filters actionable', () => {
    render();
    for (const label of ['date range', ...textFilters.map(filter => filter.label)]) {
      for (const action of ['Apply', 'Clear']) {
        const control = button(`${action} ${label} filter`);
        expect(control.disabled).toBeTrue();
        expect(control.style.visibility).toBe('hidden');
      }
    }
  });

  it('formats the displayed audit date using the active language after a switch', fakeAsync(() => {
    registerLocaleData(localeRu);
    const createdAt = new Date(2026, 0, 2, 14, 30);
    getPage.and.returnValue(of({
      data: {
        count: 1,
        rows: [{
          id: 1, model: 'user', action: 'auth', entityId: null, diff: { event: 'sign-in' },
          actorUserId: null, correlationId: null, ip: null, userAgent: null, createdAt,
        }],
      },
    }));
    render();
    tick(160);
    fixture.detectChanges();
    const date = (): string => fixture.nativeElement.querySelector('tbody td').textContent.trim();
    expect(date()).toBe(formatDate(createdAt, 'short', 'en'));
    TestBed.inject(TranslateService).use('ru');
    fixture.detectChanges();
    expect(date()).toBe(formatDate(createdAt, 'short', 'ru'));
  }));

  it('renders import totals in both languages without snapshots and filters the receipt model', fakeAsync(() => {
    registerLocaleData(localeRu);
    const base = { event: 'import_completed', outcome: 'committed', recordCount: 5000 };
    const rows = [
      { ...base, entityType: 'users' },
      { ...base, entityType: 'homes', policyVersion: 2, counts: {
        homes: 5000, addresses: 5000, homeContacts: 0, outdatedNames: 0, updateDates: 0,
        newPartners: 31, reusedPartners: 1, partnerContacts: 0, coordinations: 32,
        homeSearchRows: 5000, partnerSearchRows: 31, exclusions: 0,
      } },
      { ...base, entityType: 'seniors', policyVersion: 1, counts: { seniors: 5000, mappings: 5100 } },
      { ...base, entityType: 'volunteers', policyVersion: 1, counts: {
        volunteers: 5000, addresses: 0, contacts: 9100, outdatedNames: 0, institutes: 0,
        coordinations: 5000, subscriptions: 0, activeSearches: 5000, restrictedSearches: 0,
        manualGeographies: 0, volunteerMappings: 5000, instituteMappings: 0,
      } },
    ].map((diff, id) => ({
      id: id + 1, model: 'import_receipts', action: 'create', entityId: null, actorUserId: 1,
      correlationId: null, ip: null, userAgent: null, createdAt: new Date(), diff,
    }));
    getPage.and.returnValue(of({ data: auditPageSchema.parse({ rows, count: rows.length }) }));
    render();
    tick(160);
    fixture.detectChanges();
    const summaries = () => Array.from<HTMLElement>(
      fixture.nativeElement.querySelectorAll('tbody td:nth-child(7)'),
    ).map(cell => cell.textContent?.trim().replace(/\s+/g, ' '));
    expect(summaries()).toEqual([
      'User import completed. Records imported — 5,000.',
      'Homes and Partners import completed. Homes imported — 5,000. New partners — 31.',
      'Senior import completed. Records imported — 5,000. Legacy ID mappings — 5,100.',
      'Volunteer import completed. Records imported — 5,000. Contacts — 9,100.',
    ]);
    expect(fixture.nativeElement.querySelector('pre.snapshot')).toBeNull();
    TestBed.inject(TranslateService).use('ru');
    fixture.detectChanges();
    expect(summaries()).toEqual([
      'Импорт пользователей завершён. Загружено записей — 5 000.',
      'Импорт интернатов и партнёров завершён. Загружено интернатов — 5 000. Новых партнёров — 31.',
      'Импорт резидентов завершён. Загружено записей — 5 000. Сопоставлений прежних идентификаторов — 5 100.',
      'Импорт волонтёров завершён. Загружено записей — 5 000. Контактов — 9 100.',
    ]);
    expect(component.models).toContain('import_receipts');
    component.onFilter({ model: { value: 'import_receipts' } });
    tick(160);
    expect(getPage.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({
      model: 'import_receipts', limit: 10, offset: 0,
    }));
  }));

  it('preserves apply/clear callbacks for entity, user, and correlation filters', fakeAsync(() => {
    render();
    tick(160);
    const filterEvent = spyOn(component, 'onFilter').and.callThrough();
    for (const filter of textFilters) {
      component[filter.property] = filter.value;
      fixture.detectChanges();
      tick();
      fixture.detectChanges();
      const apply = button(`Apply ${filter.label} filter`);
      const clear = button(`Clear ${filter.label} filter`);
      expect(apply.disabled).toBeFalse();
      expect(clear.disabled).toBeFalse();
      apply.click();
      tick(150); // Existing Audit query debounce after the column filter callback.
      expect(filterEvent.calls.mostRecent().args[0]?.[filter.field]?.value).toBe(filter.value);
      expect(getPage.calls.mostRecent().args[0][filter.field]).toBe(filter.value);
      clear.click();
      tick(150);
      fixture.detectChanges();
      expect(component[filter.property]).toBe('');
      expect(getPage.calls.mostRecent().args[0][filter.field]).toBeUndefined();
      expect(clear.disabled).toBeTrue();
      expect(clear.style.visibility).toBe('hidden');
    }
  }));

  it('preserves date-range packing and the existing clear callback', fakeAsync(() => {
    render();
    tick(160);
    const filterEvent = spyOn(component, 'onFilter').and.callThrough();
    component.rangeDates = [new Date(2026, 4, 1), new Date(2026, 4, 2)];
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    const apply = button('Apply date range filter');
    const clear = button('Clear date range filter');
    expect(apply.disabled).toBeFalse();
    apply.click();
    tick(150);
    expect(filterEvent.calls.mostRecent().args[0]?.['date']?.value)
      .toBe('2026-05-01T00:00:00.000Z|2026-05-03T00:00:00.000Z');
    expect(getPage.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({
      from: '2026-05-01T00:00:00.000Z', to: '2026-05-03T00:00:00.000Z',
    }));
    clear.click();
    tick(150);
    fixture.detectChanges();
    expect(component.rangeDates).toBeNull();
    expect(getPage.calls.mostRecent().args[0].from).toBeUndefined();
    expect(getPage.calls.mostRecent().args[0].to).toBeUndefined();
    expect(clear.disabled).toBeTrue();
  }));
});
