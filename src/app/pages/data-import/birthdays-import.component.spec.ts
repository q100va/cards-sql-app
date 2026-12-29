import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { OverlayContainer } from '@angular/cdk/overlay';
import { clearPendingImport, readPendingImport, storePendingImport } from './pending-import';
import { birthdayOperations } from '../../../../shared/schemas/birthdays-import.schema';
import { environment } from '../../../environments/environment';
import { canPreviewBirthdays } from '../../guards/import-permissions';
import { AuthService } from '../../services/auth.service';
import { isPrivateImportRequest } from '../../utils/http-diagnostics';
import { BirthdaysImportComponent } from './birthdays-import.component';
import { dataImportRoutes } from './data-import.routes';

describe('Historical birthday preview', () => {
  const actor = { id: 1, userName: 'admin', firstName: 'Test', lastName: 'Actor', roleId: 1,
    roleName: 'Administrator', mustChangePassword: false };
  const currentUser$ = new BehaviorSubject(actor);
  const auth = { currentUser$, sessionChanged$: new Subject<void>(), getAuthGeneration: () => currentUser$.value.id,
    getCurrentUserSnapshot: () => currentUser$.value, has: (name: string) => birthdayOperations.includes(name) } as unknown as AuthService;
  afterEach(() => {
    const pending = readPendingImport(actor.id, 'birthdays');
    if (pending) clearPendingImport(actor.id, pending.key, 'birthdays');
  });
  beforeEach(() => {
    currentUser$.next(actor);
    TestBed.configureTestingModule({
      imports: [BirthdaysImportComponent, NoopAnimationsModule],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideTranslateService(), { provide: AuthService, useValue: auth }],
    });
  });

  it('requires two files and sends one private preview, shows keyed issues and clears on actor change', async () => {
    const fixture = TestBed.createComponent(BirthdaysImportComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const button = root.querySelector<HTMLButtonElement>('[data-cy="birthdays-preview"]')!;
    const inputs = root.querySelectorAll<HTMLInputElement>('input[type=file]');
    expect(inputs.length).toBe(2);
    inputs.forEach((input, i) => {
      expect(button.disabled).toBeTrue();
      const files = new DataTransfer();
      files.items.add(new File(['{"number":' + i + '}'], 'example.json'));
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    });
    expect(button.disabled).toBeFalse();
    button.click();
    fixture.detectChanges();
    expect(button.disabled).toBeTrue();
    const req = http.expectOne(r => r.url === environment.apiUrl + '/api/birthdays/import/preview');
    expect(req.request.method).toBe('POST');
    expect(isPrivateImportRequest(req.request)).toBeTrue();
    expect(JSON.parse(await req.request.body.text())).toEqual({ recipientsFile: { number: 0 }, ordersFile: { number: 1 } });
    req.flush({ data: { ready: false, eligibleForConfirmation: false, classification: 'conflict', databaseChecked: false,
      counts: { recipients: 1, orders: 1, links: 1, eligiblePluses: 0, existingRecipients: 0, existingOrders: 0,
        sources: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 1 } },
      pagination: { offset: 0, limit: 25, total: 1 }, issues: [{ code: 'plus', recipientKey: 'r1', stored: 1, calculated: 0 }] } });
    fixture.detectChanges();
    expect(root.querySelector('[role=status]')?.textContent).toContain('BLOCKED');
    expect(root.querySelector('li')?.textContent).toContain('r1');
    expect(root.querySelectorAll('.receipt dd').length).toBe(8);
    currentUser$.next({ ...actor, id: 2 });
    fixture.detectChanges();
    expect(root.querySelector('li')).toBeNull();
    expect(button.disabled).toBeTrue();
    http.verify();
  });

  it('invalidates either selection, confirms the exact bytes once and recovers after a lost response', fakeAsync(() => {
    const fixture = TestBed.createComponent(BirthdaysImportComponent);
    const http = TestBed.inject(HttpTestingController);
    const overlay = TestBed.inject(OverlayContainer).getContainerElement();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const button = (id: string) => root.querySelector<HTMLButtonElement>('[data-cy="birthdays-' + id + '"]');
    const select = (index: number) => {
      const input = root.querySelectorAll<HTMLInputElement>('input[type=file]')[index];
      const files = new DataTransfer();
      files.items.add(new File(['{"n":' + index + '}'], 'synthetic.json'));
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    const counts = { recipients: 2, orders: 1, links: 2, eligiblePluses: 2 };
    const token = 'cards-import-v1.fixture.' + 's'.repeat(43);
    const request = (action: string) => http.expectOne(r => r.url === environment.apiUrl + '/api/birthdays/import/' + action);
    const preview = () => {
      button('preview')!.click();
      const req = request('preview');
      req.flush({ data: { ready: true, eligibleForConfirmation: true, classification: 'new', databaseChecked: true,
        confirmation: { token, expiresAt: new Date(Date.now() + 60000).toISOString() },
        counts: { ...counts, sources: { 8: 1 }, existingRecipients: 0, existingOrders: 0 },
        issues: [], pagination: { offset: 0, limit: 25, total: 0 } } });
      fixture.detectChanges();
      return req.request.body;
    };
    select(0);
    select(1);
    for (const index of [0, 1]) {
      preview();
      expect(button('import')!.disabled).toBeFalse();
      select(index);
      expect(button('import')).toBeNull();
    }
    const file = preview();
    spyOn(file, 'arrayBuffer').and.resolveTo(new ArrayBuffer(12));
    spyOn(crypto.subtle, 'digest').and.resolveTo(new ArrayBuffer(32));
    button('import')!.click();
    tick();
    fixture.detectChanges();
    http.expectNone(r => r.url.endsWith('/commit'));
    overlay.querySelector<HTMLButtonElement>('[data-cy="birthdays-confirm"]')!.click();
    tick();
    const commit = request('commit');
    expect(commit.request.body).toBe(file);
    expect(commit.request.headers.get('Import-Confirmation')).toBe(token);
    commit.error(new ProgressEvent('error'));
    fixture.detectChanges();
    button('receipt')!.click();
    const recovery = request('receipt');
    expect(recovery.request.headers.get('Idempotency-Key')).toBe(commit.request.headers.get('Idempotency-Key'));
    const receipt = { id: '917f8716-150c-41bd-8750-2c33cf52cfe1', correlationId: '6788c4f6-142c-4c17-a396-2cedf60f17b0',
      entityType: 'birthdays', actorUserId: actor.id, recordCount: 2, outcome: 'committed', policyVersion: 1,
      completedAt: '2026-01-01T00:00:00Z' };
    recovery.flush({ data: { receipt, counts } });
    fixture.detectChanges();
    expect(root.textContent).toContain(receipt.id);
    expect(root.querySelectorAll('app-import-counts dd').length).toBe(4);
    expect(readPendingImport(actor.id, 'birthdays')).toBeNull();
    http.verify();
  }));

  it('reconciles an exact resumed package committed concurrently under a different key', fakeAsync(() => {
    storePendingImport(actor.id, { key: '917f8716-150c-41bd-8750-2c33cf52cfe1', fingerprint: '0'.repeat(64) }, 'birthdays');
    spyOn(File.prototype, 'arrayBuffer').and.resolveTo(new ArrayBuffer(12));
    spyOn(crypto.subtle, 'digest').and.resolveTo(new ArrayBuffer(32));
    const fixture = TestBed.createComponent(BirthdaysImportComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const click = (id: string) => {
      root.querySelector<HTMLButtonElement>('[data-cy="birthdays-' + id + '"]')!.click();
      fixture.detectChanges();
    };
    click('receipt');
    http.expectOne(r => r.url.endsWith('/receipt')).flush({ code: 'ERRORS.BIRTHDAYS_IMPORT.RECEIPT_NOT_FOUND' },
      { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    click('resume');
    for (const input of Array.from(root.querySelectorAll<HTMLInputElement>('input[type=file]'))) {
      const files = new DataTransfer();
      files.items.add(new File(['{}'], 'fixture.json'));
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
      tick();
      fixture.detectChanges();
    }
    click('preview');
    const counts = { recipients: 1, orders: 1, links: 1, eligiblePluses: 1 };
    const receipt = { id: '917f8716-150c-41bd-8750-2c33cf52cfe2', correlationId: '6788c4f6-142c-4c17-a396-2cedf60f17b0',
      entityType: 'birthdays', actorUserId: actor.id, recordCount: 1, outcome: 'committed', policyVersion: 1,
      completedAt: '2026-01-01T00:00:00Z' };
    http.expectOne(r => r.url.endsWith('/preview')).flush({ data: {
      ready: false, classification: 'present', eligibleForConfirmation: false, databaseChecked: true,
      counts: { ...counts, sources: { 8: 1 }, existingRecipients: 1, existingOrders: 1 }, completed: { counts, receipt },
      issues: [], pagination: { offset: 0, limit: 25, total: 0 },
    } });
    fixture.detectChanges();
    expect(root.textContent).toContain(receipt.id);
    expect(readPendingImport(actor.id, 'birthdays')).toBeNull();
    http.verify();
  }));

  it('hides the birthday tab without Import orders while keeping Volunteers available', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const grants = new Set(['ADD_NEW_OCCASION', 'ADD_NEW_RECIPIENT', 'ADD_NEW_ORDER', 'IMPORT_VOLUNTEERS', 'ADD_NEW_VOLUNTEER']);
    spyOn(auth, 'has').and.callFake(name => grants.has(name));
    const fixture = TestBed.createComponent(dataImportRoutes[0].component!);
    const tabs = () => Array.from(fixture.nativeElement.querySelectorAll('nav a') as NodeListOf<HTMLElement>,
      link => link.getAttribute('href'));
    fixture.detectChanges();
    expect(tabs()).toEqual(['/volunteers']);
    grants.add('IMPORT_ORDERS');
    currentUser$.next({ ...actor });
    fixture.detectChanges();
    expect(tabs()).toEqual(['/volunteers', '/birthdays']);
  });

  it('requires a current Administrator with every grant', () => {
    expect(canPreviewBirthdays(auth, actor)).toBeTrue();
    expect(canPreviewBirthdays(auth, { ...actor, roleName: 'Other' })).toBeFalse();
    expect(canPreviewBirthdays(auth, { ...actor, mustChangePassword: true })).toBeFalse();
    for (const denied of birthdayOperations) {
      expect(canPreviewBirthdays({ has: name => name !== denied } as AuthService, actor)).toBeFalse();
    }
  });
});
