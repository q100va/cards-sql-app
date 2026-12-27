import { OverlayContainer } from '@angular/cdk/overlay';
import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import fileSaver from 'file-saver';
import { BehaviorSubject, Subject } from 'rxjs';
import type { AuthUser } from '../../../../shared/schemas/auth.schema';
import { defaultVolunteersImportLimits } from '../../../../shared/schemas/volunteers-import.schema';
import { environment } from '../../../environments/environment';
import { AuthInterceptor } from '../../interceptors/auth.interceptor';
import { AuthService } from '../../services/auth.service';
import { CatalogueImportComponent } from './catalogue-import.component';
import { clearPendingImport, readPendingImport, storePendingImport } from './pending-import';
import type { VolunteersImportPreview, VolunteersImportResult } from './volunteers-import-api.service';

const actor: AuthUser = { id: 42, userName: 'fixture', firstName: 'Fixture', lastName: 'Actor', roleId: 1,
  roleName: 'Administrator', mustChangePassword: false };
const otherActor = { ...actor, id: 43 };
const grants = ['IMPORT_VOLUNTEERS', 'ADD_NEW_VOLUNTEER'];
const base = `${environment.apiUrl}/api/volunteers/import`;
const result: VolunteersImportResult = {
  receipt: { id: '917f8716-150c-41bd-8750-2c33cf52cfe1', correlationId: '6788c4f6-142c-4c17-a396-2cedf60f17b0',
    entityType: 'volunteers', actorUserId: actor.id, recordCount: 1, policyVersion: 2,
    completedAt: '2026-01-01T00:00:00Z', outcome: 'committed' },
  counts: { volunteers: 1, addresses: 0, contacts: 1, outdatedNames: 1, institutes: 1, coordinations: 1, subscriptions: 1,
    activeSearches: 1, restrictedSearches: 1, manualGeographies: 1, volunteerMappings: 2, instituteMappings: 1 },
  mappings: { volunteers: [{ sourceRow: 7, volunteerId: 12 }, { sourceRow: 9, volunteerId: 12 }],
    institutes: [{ sourceRow: 7, instituteIndex: 0, instituteId: 74 }] },
};

function eligible(manualGeographies = 0, lifetime = 900_000): VolunteersImportPreview {
  return {
    sourceValid: true, databaseValidation: 'passed', counts: { totalRecords: 1, addresses: 0, resolvedAddresses: 0,
      contacts: 1, outdatedNames: 1, institutes: 1, coordinations: 1, resolvedCoordinations: 1, subscriptions: 1,
      resolvedSubscriptions: 1, manualGeographies, eligibleRecords: 1, blockingIssues: 0, warnings: manualGeographies },
    issues: [], pagination: { issues: { offset: 0, limit: 25, total: manualGeographies } }, eligibleForConfirmation: true,
    confirmation: { token: `cards-import-v1.fixture.${'s'.repeat(43)}`, expiresAt: new Date(Date.now() + lifetime).toISOString() },
  };
}

function source(): File {
  const bytes = new TextEncoder().encode('\uFEFF[\r\n{}\r\n]');
  const file = new File([bytes], 'fixture.json');
  spyOn(file, 'arrayBuffer').and.callFake(async () => bytes.buffer.slice(0));
  return file;
}

describe('Volunteers Import', () => {
  let fixture: ComponentFixture<CatalogueImportComponent>;
  let http: HttpTestingController;
  let overlay: HTMLElement;
  let user: BehaviorSubject<AuthUser>;
  const permissions = signal(grants);
  const recoverSession = jasmine.createSpy('recoverSession');

  beforeEach(() => {
    user = new BehaviorSubject(actor);
    permissions.set(grants);
    recoverSession.calls.reset();
    spyOn(crypto.subtle, 'digest').and.callFake(async () => new Uint8Array(32).fill(9).buffer);
    TestBed.configureTestingModule({
      imports: [CatalogueImportComponent, NoopAnimationsModule],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting(), provideTranslateService(),
        { provide: ActivatedRoute, useValue: { snapshot: { data: { importEntity: 'volunteers' } } } },
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: AuthService, useValue: { currentUser$: user, sessionChanged$: new Subject<void>(),
          has: (operation: string) => permissions().includes(operation), getAuthGeneration: () => user.value.id,
          getCurrentUserSnapshot: () => user.value, getToken: () => 'synthetic-access', recoverSession } }],
    });
    http = TestBed.inject(HttpTestingController);
    overlay = TestBed.inject(OverlayContainer).getContainerElement();
    createPage();
  });

  afterEach(() => {
    fixture.destroy();
    for (const entity of ['volunteers', 'seniors'] as const) {
      const pending = readPendingImport(actor.id, entity);
      if (pending) clearPendingImport(actor.id, pending.key, entity);
    }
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

  function request(action: string) {
    return http.expectOne(req => req.method === 'POST' && req.url === `${base}/${action}`);
  }

  function runPreview(data = eligible()) {
    click('preview-volunteers-import');
    const upload = request('preview');
    upload.flush({ data });
    fixture.detectChanges();
    return upload;
  }

  function openConfirmation(): void {
    click('review-volunteers-import');
    tick();
    fixture.detectChanges();
  }

  it('enforces the shared size limit and sends exact bytes once after explicit geography acknowledgement', fakeAsync(() => {
    const maxBytes = defaultVolunteersImportLimits.maxBytes;
    select(new File([new Uint8Array(maxBytes + 1)], 'large.json'));
    expect(button('preview-volunteers-import')?.disabled).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('VOLUNTEERS_FEEDBACK.FILE_TOO_LARGE');
    select(new File([new Uint8Array(maxBytes)], 'limit.json'));
    expect(button('preview-volunteers-import')?.disabled).toBeFalse();

    const file = source();
    select(file);
    const data = eligible(1);
    expect(runPreview(data).request.serializeBody()).toBe(file);
    expect(fixture.nativeElement.textContent).toContain('VOLUNTEERS_COUNTS.manualGeographies');
    openConfirmation();
    const confirm = button('commit-volunteers-import', overlay)!;
    expect(confirm.disabled).toBeTrue();
    confirm.click();
    http.expectNone(`${base}/commit`);
    const check = overlay.querySelector<HTMLInputElement>('[data-cy="acknowledge-volunteers-manual-geography"] input')!;
    check.click();
    fixture.detectChanges();
    expect(confirm.disabled).toBeFalse();
    confirm.click();
    confirm.click();
    tick();
    const commit = request('commit');
    expect(commit.request.serializeBody()).toBe(file);
    expect(commit.request.headers.get('Import-Confirmation')).toBe(data.confirmation!.token);
    expect(commit.request.headers.get('Import-Acknowledge-Manual-Geography')).toBe('true');
    expect(commit.request.headers.get('Idempotency-Key')).toBe(readPendingImport(actor.id, 'volunteers')!.key);
    commit.flush({ data: { ...result, replayed: false } }, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('VOLUNTEERS_COUNTS.instituteMappings');
    expect(readPendingImport(actor.id, 'volunteers')).toBeNull();
  }));

  it('offers an explicit retry after a busy Commit and asks for geography acknowledgement again', fakeAsync(() => {
    const file = source();
    select(file);
    runPreview(eligible(1));
    const acknowledge = () => {
      overlay.querySelector<HTMLInputElement>('[data-cy="acknowledge-volunteers-manual-geography"] input')!.click();
      fixture.detectChanges();
    };
    openConfirmation();
    acknowledge();
    button('commit-volunteers-import', overlay)!.click();
    tick();
    request('commit').flush({ code: 'ERRORS.VOLUNTEERS_IMPORT.BUSY' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('FEEDBACK.CATALOGUE_BUSY');
    expect(readPendingImport(actor.id, 'volunteers')).toBeNull();
    http.expectNone(`${base}/commit`);
    openConfirmation();
    expect(button('commit-volunteers-import', overlay)?.disabled).toBeTrue();
    acknowledge();
    button('commit-volunteers-import', overlay)!.click();
    tick();
    const retry = request('commit');
    expect(retry.request.serializeBody()).toBe(file);
    expect(retry.request.headers.get('Import-Acknowledge-Manual-Geography')).toBe('true');
    retry.flush({ data: { ...result, replayed: false } }, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(result.receipt.id);
  }));

  it('pages errors and warnings, and disables Commit when the batch has blockers', () => {
    const file = source();
    select(file);
    const data = eligible();
    data.counts.blockingIssues = 1;
    data.counts.warnings = 25;
    data.pagination.issues.total = 26;
    data.issues = [{ row: 1, sourceRow: 713, field: 'address.locality', code: 'VOLUNTEERS_IMPORT.GEOGRAPHY_NOT_FOUND',
      severity: 'error', message: 'Fixture blocking issue' }];
    runPreview(data);
    expect(fixture.nativeElement.textContent).toContain('Fixture blocking issue');
    expect(fixture.nativeElement.textContent).toContain('713');
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.error');
    expect(button('review-volunteers-import')?.disabled).toBeTrue();
    click('volunteers-issues-next');
    const page = request('preview');
    expect(page.request.serializeBody()).toBe(file);
    expect(page.request.params.get('issueOffset')).toBe('25');
    page.flush({ data: { ...data, pagination: { issues: { offset: 25, limit: 25, total: 26 } },
      issues: [{ row: 26, code: 'VOLUNTEERS_IMPORT.DUPLICATE_NAME', severity: 'warning', message: 'Fixture warning' }] } });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Fixture warning');
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.warning');
    expect(button('review-volunteers-import')?.disabled).toBeTrue();
  });

  it('disables a previously acknowledged confirmation on expiry and closes it when authorization changes', fakeAsync(() => {
    select(source());
    runPreview(eligible(1, 100));
    openConfirmation();
    overlay.querySelector<HTMLInputElement>('[data-cy="acknowledge-volunteers-manual-geography"] input')!.click();
    fixture.detectChanges();
    expect(button('commit-volunteers-import', overlay)?.disabled).toBeFalse();
    tick(101);
    fixture.detectChanges();
    expect(button('commit-volunteers-import', overlay)?.disabled).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('FEEDBACK.EXPIRED');
    permissions.set(['IMPORT_VOLUNTEERS']);
    fixture.detectChanges();
    tick();
    expect(button('commit-volunteers-import', overlay)).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('VOLUNTEERS_FEEDBACK.ACCESS');
    http.expectNone(`${base}/commit`);
  }));

  it('keeps pending recovery scoped to the actor and entity, and downloads only the recovered receipt and mappings', async () => {
    const download = spyOn(fileSaver, 'saveAs');
    const pending = { key: 'f02cf30a-fe56-4ddf-84f6-09345ce80628', fingerprint: 'a'.repeat(64) };
    storePendingImport(actor.id, pending, 'seniors');
    fixture.destroy();
    createPage();
    expect(button('check-volunteers-receipt')).toBeNull();
    storePendingImport(actor.id, pending, 'volunteers');
    user.next(otherActor);
    fixture.detectChanges();
    expect(button('check-volunteers-receipt')).toBeNull();
    user.next(actor);
    fixture.detectChanges();
    click('check-volunteers-receipt');
    const receipt = request('receipt');
    expect(receipt.request.body).toBeNull();
    expect(receipt.request.headers.get('Idempotency-Key')).toBe(pending.key);
    expect(receipt.request.headers.has('Import-Confirmation')).toBeFalse();
    receipt.flush({ data: result });
    fixture.detectChanges();
    expect(readPendingImport(actor.id, 'volunteers')).toBeNull();
    expect(readPendingImport(actor.id, 'seniors')).toEqual(pending);
    click('download-volunteers-receipt');
    const [blob, name] = download.calls.mostRecent().args;
    expect(name).toBe(`volunteers-import-receipt-${result.receipt.id}.json`);
    expect((blob as Blob).type).toBe('application/json');
    expect(JSON.parse(await (blob as Blob).text())).toEqual(result);
    user.next(otherActor);
    fixture.detectChanges();
    expect(button('download-volunteers-receipt')).toBeNull();
  });

  it('does not retry a lost Commit automatically and recovers using the same key', fakeAsync(() => {
    select(source());
    runPreview();
    openConfirmation();
    expect(overlay.querySelector('[data-cy="acknowledge-volunteers-manual-geography"]')).toBeNull();
    button('commit-volunteers-import', overlay)!.click();
    tick();
    const commit = request('commit');
    const key = commit.request.headers.get('Idempotency-Key');
    expect(commit.request.headers.has('Import-Acknowledge-Manual-Geography')).toBeFalse();
    commit.error(new ProgressEvent('error'));
    http.expectNone(`${base}/commit`);
    expect(recoverSession).not.toHaveBeenCalled();
    fixture.destroy();
    createPage();
    click('check-volunteers-receipt');
    const receipt = request('receipt');
    expect(receipt.request.headers.get('Idempotency-Key')).toBe(key);
    receipt.flush({ data: result });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(result.receipt.id);
  }));
});
