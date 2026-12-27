import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import type { AuthUser } from '../../../../shared/schemas/auth.schema';
import { environment } from '../../../environments/environment';
import { AuthInterceptor } from '../../interceptors/auth.interceptor';
import { AuthService } from '../../services/auth.service';
import type { HomesImportPreview, HomesImportResult } from './homes-import-api.service';
import { CatalogueImportComponent } from './catalogue-import.component';
import { clearPendingImport, readPendingImport } from './pending-import';

const actor: AuthUser = {
  id: 31, userName: 'fixture', firstName: 'Fixture', lastName: 'Actor', roleId: 1,
  roleName: 'Administrator', mustChangePassword: false,
};
const grants = ['IMPORT_HOMES', 'ADD_NEW_HOME', 'ADD_NEW_PARTNER', 'EDIT_PARTNER'];
const sourceText = '\uFEFF{\r\n "version": 1, "homes": [], "partners": [], "relationships": []\r\n}';
const reference = { row: 1, homeName: 'Fixture home', legacyOid: '0'.repeat(24) };
const proposal = { homes: 1, addresses: 1, homeContacts: 1, outdatedNames: 1, updateDates: 2, newPartners: 0,
  reusedPartners: 1, partnerContacts: 1, coordinations: 1 };
const result: HomesImportResult = {
  receipt: { id: '917f8716-150c-41bd-8750-2c33cf52cfe1', correlationId: '6788c4f6-142c-4c17-a396-2cedf60f17b0',
    entityType: 'homes', actorUserId: actor.id, recordCount: 1, policyVersion: 1,
    completedAt: '2026-01-01T00:00:00.000Z', outcome: 'committed' },
  counts: { ...proposal, homeSearchRows: 2, partnerSearchRows: 1, exclusions: 1 },
};
const emptyPage = { offset: 0, limit: 25, total: 0 };

function eligible(validFor = 900_000, reviewedState = 'a'.repeat(64)): HomesImportPreview {
  const expiresAt = Date.now() + validFor;
  const payload = btoa(JSON.stringify({ reviewedState, credentialVersion: 1, environment: 'fixture', policyVersion: 1, expiresAt }))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return {
    source: { sourceValid: true, totalRecords: 2, eligibleRecords: 1, validRecords: 1, invalidRecords: 0, activeHomes: 1,
      restrictedHomes: 0, unresolvedRecords: 0, eligibleForWriteRecords: 1, ineligibleForWriteRecords: 0,
      exclusions: [{ ...reference, row: 2, homeName: 'Excluded fixture' }] },
    databaseValidation: 'passed', geographicDraftsChecked: 1, partnerSlotsChecked: 1, counts: { ...proposal, partners: 1 },
    homes: [], partners: [], blockingIssues: [], warnings: [], issueTotals: [],
    pagination: { homes: { offset: 0, limit: 50, total: 0 }, partners: { offset: 0, limit: 50, total: 0 },
      blockingIssues: emptyPage, warnings: emptyPage },
    eligibleForConfirmation: true, confirmation: { token: `cards-import-v1.${payload}.${'C'.repeat(43)}`, expiresAt: new Date(expiresAt).toISOString() },
  };
}

describe('Homes and Partners Import', () => {
  const base = `${environment.apiUrl}/api/homes/import`;
  let fixture: ComponentFixture<CatalogueImportComponent>;
  let http: HttpTestingController;
  let overlay: HTMLElement;
  const permissions = signal(grants);
  const session = new Subject<void>();
  const recoverSession = jasmine.createSpy('recoverSession');

  beforeEach(() => {
    permissions.set(grants);
    recoverSession.calls.reset();
    spyOn(crypto.subtle, 'digest').and.callFake(async (_algorithm, input) =>
      new Uint8Array(32).fill(new Uint8Array(input as ArrayBuffer)[0]).buffer);
    TestBed.configureTestingModule({
      imports: [CatalogueImportComponent, NoopAnimationsModule],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting(), provideTranslateService(),
        { provide: ActivatedRoute, useValue: { snapshot: { data: { importEntity: 'homes' } } } }, {
        provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true,
      }, { provide: AuthService, useValue: {
        currentUser$: new BehaviorSubject(actor), sessionChanged$: session, has: (operation: string) => permissions().includes(operation),
        getAuthGeneration: () => 1, getCurrentUserSnapshot: () => actor, getToken: () => 'synthetic-access', recoverSession,
      } }],
    });
    http = TestBed.inject(HttpTestingController);
    overlay = TestBed.inject(OverlayContainer).getContainerElement();
    createPage();
  });

  afterEach(() => {
    fixture.destroy();
    const saved = readPendingImport(actor.id, 'homes');
    if (saved) clearPendingImport(actor.id, saved.key, 'homes');
    http.verify();
  });

  function createPage(): void {
    fixture = TestBed.createComponent(CatalogueImportComponent);
    fixture.detectChanges();
  }

  function button(id: string, container: HTMLElement = fixture.nativeElement): HTMLButtonElement | null {
    return container.querySelector(`[data-cy="${id}"]`);
  }

  function click(id: string): void {
    button(id)!.click();
    fixture.detectChanges();
  }

  function select(file: File): void {
    const picker = fixture.nativeElement.querySelector('input[type=file]') as HTMLInputElement;
    const files = new DataTransfer();
    files.items.add(file);
    picker.files = files.files;
    picker.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function source(value = sourceText): File {
    const buffer = new TextEncoder().encode(value).buffer;
    const file = new File([buffer], 'fixture.json');
    spyOn(file, 'arrayBuffer').and.callFake(async () => buffer.slice(0));
    return file;
  }

  function request(path: string): TestRequest {
    return http.expectOne(req => req.method === 'POST' && req.url === `${base}/${path}`);
  }

  function preview(data = eligible(), file = source()): File {
    select(file);
    click('preview-homes-import');
    const upload = request('preview');
    expect(upload.request.body).toBe(file);
    expect(upload.request.headers.get('Content-Type')).toBe('application/json');
    upload.flush({ data });
    fixture.detectChanges();
    return file;
  }

  function commit(): TestRequest {
    click('review-homes-import');
    tick();
    const confirm = button('commit-homes-import', overlay)!;
    http.expectNone(`${base}/commit`);
    confirm.click();
    confirm.click();
    tick();
    fixture.detectChanges();
    return request('commit');
  }

  it('enforces the 2 MiB limit and submits the same bytes and confirmation once after explicit approval', fakeAsync(() => {
    select(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'large.json'));
    expect(button('preview-homes-import')?.disabled).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('HOMES_FEEDBACK.FILE_TOO_LARGE');

    const data = eligible();
    const file = preview(data);
    expect(fixture.nativeElement.textContent).toContain('Excluded fixture');
    expect(fixture.nativeElement.textContent).not.toContain(reference.legacyOid);
    const upload = commit();
    expect(upload.request.serializeBody()).toBe(file);
    expect(upload.request.headers.get('Import-Confirmation')).toBe(data.confirmation!.token);
    expect(upload.request.headers.get('Authorization')).toBe('Bearer synthetic-access');
    expect(upload.request.headers.get('Idempotency-Key')).toBe(readPendingImport(actor.id, 'homes')?.key ?? null);
    expect(readPendingImport(actor.id, 'users')).toBeNull();
    upload.flush({ data: { ...result, replayed: false } }, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(result.receipt.id);
    expect(fixture.nativeElement.textContent).toContain('HOMES_COUNTS.homeSearchRows');
    expect(readPendingImport(actor.id, 'homes')).toBeNull();
  }));

  it('pages warnings and blocking issues with their shared offset and the original file', () => {
    const data = eligible();
    const issue = { code: 'HOMES_PREVIEW.PLAN_INCOMPLETE', severity: 'error' as const, message: 'Fixture blocking issue',
      field: null, members: [reference], memberCount: 1, existingPartnerIds: [] };
    const blocked = { ...data, eligibleForConfirmation: false, confirmation: undefined, blockingIssues: [issue],
      warnings: [{ ...issue, severity: 'warning' as const, message: 'Fixture warning' }],
      pagination: { ...data.pagination, blockingIssues: { ...emptyPage, total: 26 }, warnings: { ...emptyPage, total: 26 } } };
    const file = preview(blocked);
    expect(fixture.nativeElement.textContent).toContain('Fixture blocking issue');
    expect(fixture.nativeElement.textContent).toContain('Fixture warning');
    expect(button('review-homes-import')?.disabled).toBeTrue();
    click('warnings-next');
    const page = request('preview');
    expect(page.request.body).toBe(file);
    expect(page.request.params.get('issueOffset')).toBe('25');
    page.flush({ data: { ...blocked, pagination: { ...blocked.pagination, blockingIssues: { ...blocked.pagination.blockingIssues, offset: 25 },
      warnings: { ...blocked.pagination.warnings, offset: 25 } } } });
    fixture.detectChanges();
    expect(button('blockingIssues-next')?.disabled).toBeTrue();
    expect(button('warnings-previous')?.disabled).toBeFalse();
  });

  it('shows create and reuse decisions from the same prepared upload', () => {
    const data = eligible();
    const entry = { key: 'local-1', existingPartnerId: null, decision: 'new' as const, needsReview: false,
      members: [reference], homeLinks: [{ legacyOid: reference.legacyOid, slots: [] }], selectedPositionSource: null,
      position: 'Fixture director', affiliation: 2, contacts: [] };
    preview({ ...data, partners: [entry, { ...entry, key: 'partner:165', decision: 'reviewed', existingPartnerId: 165 }],
      pagination: { ...data.pagination, partners: { offset: 0, total: 2, limit: 50 } } });
    expect(fixture.nativeElement.textContent).toContain('HOMES_LABEL.new');
    expect(fixture.nativeElement.textContent).toContain('HOMES_LABEL.reuse');
  });

  it('retains the original confirmation on equivalent pages and clears it when review state changes', fakeAsync(() => {
    const initial = eligible(100);
    initial.pagination.partners.total = 51;
    preview(initial);
    click('partners-next');
    const page = request('preview');
    expect(page.request.params.get('partnerOffset')).toBe('50');
    const equivalent = eligible(900_000);
    page.flush({ data: { ...equivalent, pagination: { ...equivalent.pagination, partners: { offset: 50, limit: 50, total: 51 } } } });
    fixture.detectChanges();
    tick(101);
    fixture.detectChanges();
    expect(button('review-homes-import')?.disabled).toBeTrue();

    preview({ ...eligible(), pagination: initial.pagination });
    click('partners-next');
    request('preview').flush({ data: eligible(900_000, 'b'.repeat(64)) });
    fixture.detectChanges();
    expect(button('review-homes-import')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('FEEDBACK.FRESH_PREVIEW');
  }));

  it('closes confirmation and drops private preview data when a required permission is revoked', fakeAsync(() => {
    preview();
    click('review-homes-import');
    tick();
    expect(button('commit-homes-import', overlay)).not.toBeNull();
    permissions.set(grants.slice(0, -1));
    fixture.detectChanges();
    tick();
    expect(button('commit-homes-import', overlay)).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Excluded fixture');
    http.expectNone(`${base}/commit`);
  }));

  it('does not refresh or retry a denied commit automatically', fakeAsync(() => {
    preview();
    commit().flush({ code: 'ERRORS.UNAUTHORIZED', details: 'private response contents' }, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    expect(recoverSession).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('HOMES_FEEDBACK.ACCESS');
    expect(fixture.nativeElement.textContent).not.toContain('private response contents');
    http.expectNone(`${base}/commit`);
  }));

  it('recovers the receipt after navigation and a lost response without sending the file or confirmation', fakeAsync(() => {
    preview();
    const upload = commit();
    const key = upload.request.headers.get('Idempotency-Key');
    upload.error(new ProgressEvent('error'));
    fixture.destroy();
    createPage();
    expect(button('preview-homes-import')).toBeNull();
    click('check-homes-receipt');
    const receipt = request('receipt');
    expect(receipt.request.headers.get('Idempotency-Key')).toBe(key);
    expect(receipt.request.headers.has('Import-Confirmation')).toBeFalse();
    expect(receipt.request.body).toBeNull();
    receipt.flush({ data: result });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(result.receipt.id);
    expect(readPendingImport(actor.id, 'homes')).toBeNull();
  }));
});
