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
import { environment } from '../../../environments/environment';
import { AuthInterceptor } from '../../interceptors/auth.interceptor';
import { AuthService } from '../../services/auth.service';
import { CatalogueImportComponent } from './catalogue-import.component';
import { clearPendingImport, readPendingImport, storePendingImport } from './pending-import';
import type { SeniorsImportPreview, SeniorsImportResult } from './seniors-import-api.service';

const actor: AuthUser = { id: 42, userName: 'fixture', firstName: 'Fixture', lastName: 'Actor', roleId: 1,
  roleName: 'Administrator', mustChangePassword: false };
const grants = ['IMPORT_SENIORS', 'ADD_NEW_SENIOR'];
const base = `${environment.apiUrl}/api/seniors/import`;
const originalText = '[\r\n{}\r\n]';
const result: SeniorsImportResult = {
  receipt: { id: '917f8716-150c-41bd-8750-2c33cf52cfe1', correlationId: '6788c4f6-142c-4c17-a396-2cedf60f17b0',
    entityType: 'seniors', actorUserId: actor.id, recordCount: 2, policyVersion: 2, completedAt: '2026-01-01T00:00:00Z', outcome: 'committed' },
  counts: { seniors: 2, mappings: 3 },
};

function eligible(lifetime = 900_000): SeniorsImportPreview {
  return {
    sourceValid: true, databaseValidation: 'passed', counts: { totalRecords: 2, legacyIds: 3, resolvedRecords: 2,
      resolvedHomes: 1, eligibleRecords: 2 }, issues: [], pagination: { issues: { offset: 0, limit: 25, total: 0 } },
    eligibleForConfirmation: true, confirmation: { token: `cards-import-v1.fixture.${'s'.repeat(43)}`,
      expiresAt: new Date(Date.now() + lifetime).toISOString() },
  };
}

function source(text = originalText): File {
  const bytes = new TextEncoder().encode(text);
  const file = new File([bytes], 'fixture.json');
  spyOn(file, 'arrayBuffer').and.callFake(async () => bytes.buffer.slice(0));
  return file;
}

describe('Seniors Import', () => {
  let fixture: ComponentFixture<CatalogueImportComponent>;
  let http: HttpTestingController;
  let overlay: HTMLElement;
  const permissions = signal(grants);
  const recoverSession = jasmine.createSpy('recoverSession');

  beforeEach(() => {
    permissions.set(grants);
    recoverSession.calls.reset();
    spyOn(crypto.subtle, 'digest').and.callFake(async (_algorithm, input) =>
      new Uint8Array(32).fill(new Uint8Array(input as ArrayBuffer).length).buffer);
    TestBed.configureTestingModule({
      imports: [CatalogueImportComponent, NoopAnimationsModule],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting(), provideTranslateService(),
        { provide: ActivatedRoute, useValue: { snapshot: { data: { importEntity: 'seniors' } } } },
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: AuthService, useValue: { currentUser$: new BehaviorSubject(actor), sessionChanged$: new Subject<void>(),
          has: (operation: string) => permissions().includes(operation), getAuthGeneration: () => 1,
          getCurrentUserSnapshot: () => actor, getToken: () => 'synthetic-access', recoverSession } }],
    });
    http = TestBed.inject(HttpTestingController);
    overlay = TestBed.inject(OverlayContainer).getContainerElement();
    createPage();
  });

  afterEach(() => {
    fixture.destroy();
    const pending = readPendingImport(actor.id, 'seniors');
    if (pending) clearPendingImport(actor.id, pending.key, 'seniors');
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
    click('preview-seniors-import');
    const upload = request('preview');
    upload.flush({ data });
    fixture.detectChanges();
    return upload;
  }

  function approve() {
    click('review-seniors-import');
    tick();
    http.expectNone(`${base}/commit`);
    const confirm = button('commit-seniors-import', overlay)!;
    confirm.click();
    confirm.click();
    tick();
    fixture.detectChanges();
    return request('commit');
  }

  it('allows 10 MiB and uses the exact selected file and confirmation for one explicit commit', fakeAsync(() => {
    select(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.json'));
    expect(button('preview-seniors-import')?.disabled).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('SENIORS_FEEDBACK.FILE_TOO_LARGE');
    select(new File([new Uint8Array(10 * 1024 * 1024)], 'limit.json'));
    expect(button('preview-seniors-import')?.disabled).toBeFalse();

    const file = source();
    select(file);
    const data = eligible();
    expect(runPreview(data).request.serializeBody()).toBe(file);
    expect(fixture.nativeElement.textContent).toContain('SENIORS_COUNTS.resolvedHomes');
    const commit = approve();
    expect(commit.request.serializeBody()).toBe(file);
    expect(commit.request.headers.get('Content-Type')).toBe('application/json');
    expect(commit.request.headers.get('Import-Confirmation')).toBe(data.confirmation!.token);
    expect(commit.request.headers.get('Idempotency-Key')).toBe(readPendingImport(actor.id, 'seniors')!.key);
    expect(readPendingImport(actor.id, 'homes')).toBeNull();
    commit.flush({ data: { ...result, replayed: false } }, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(result.receipt.id);
    expect(fixture.nativeElement.textContent).toContain('SENIORS_COUNTS.seniors');
    expect(fixture.nativeElement.textContent).toContain('SENIORS_COUNTS.mappings');
    expect(readPendingImport(actor.id, 'seniors')).toBeNull();
  }));

  it('offers an explicit retry with the original file after a busy Commit', fakeAsync(() => {
    const file = source();
    select(file);
    runPreview();
    const first = approve();
    first.flush({ code: 'ERRORS.SENIORS_IMPORT.BUSY' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('FEEDBACK.CATALOGUE_BUSY');
    expect(readPendingImport(actor.id, 'seniors')).toBeNull();
    http.expectNone(`${base}/commit`);
    const retry = approve();
    expect(retry.request.serializeBody()).toBe(file);
    expect(retry.request.headers.get('Import-Confirmation')).toBe(first.request.headers.get('Import-Confirmation'));
    retry.flush({ data: { ...result, replayed: false } }, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(result.receipt.id);
  }));

  it('pages blocking issues with the original file and does not offer Commit', () => {
    const file = source();
    select(file);
    const blocked: SeniorsImportPreview = { ...eligible(), databaseValidation: 'failed', eligibleForConfirmation: false,
      confirmation: undefined, pagination: { issues: { offset: 0, limit: 25, total: 26 } },
      issues: [{ row: 1, field: 'homeName', code: 'SENIORS_IMPORT.HOME_NOT_FOUND', severity: 'error', message: 'Fixture home issue' }] };
    runPreview(blocked);
    expect(fixture.nativeElement.textContent).toContain('Fixture home issue');
    expect(fixture.nativeElement.textContent).toContain('homeName');
    expect(button('review-seniors-import')?.disabled).toBeTrue();
    click('seniors-issues-next');
    const page = request('preview');
    expect(page.request.serializeBody()).toBe(file);
    expect(page.request.params.get('issueOffset')).toBe('25');
    page.flush({ data: { ...blocked, pagination: { issues: { offset: 25, limit: 25, total: 26 } },
      issues: [{ ...blocked.issues[0], row: 26, message: 'Last fixture issue' }] } });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Last fixture issue');
    expect(button('seniors-issues-next')?.disabled).toBeTrue();
    expect(button('seniors-issues-previous')?.disabled).toBeFalse();
  });

  it('disables confirmation on expiry and closes it when a grant is revoked', fakeAsync(() => {
    select(source());
    runPreview(eligible(100));
    click('review-seniors-import');
    tick(101);
    fixture.detectChanges();
    expect(button('commit-seniors-import', overlay)?.disabled).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('FEEDBACK.EXPIRED');
    permissions.set(['IMPORT_SENIORS']);
    fixture.detectChanges();
    tick();
    expect(button('commit-seniors-import', overlay)).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('SENIORS_FEEDBACK.ACCESS');
    http.expectNone(`${base}/commit`);
  }));

  it('recovers after a lost response and navigation using an empty request and the original key', fakeAsync(() => {
    select(source());
    runPreview();
    const commit = approve();
    const key = commit.request.headers.get('Idempotency-Key');
    commit.error(new ProgressEvent('error'));
    expect(recoverSession).not.toHaveBeenCalled();
    http.expectNone(`${base}/commit`);
    fixture.destroy();
    createPage();
    expect(button('preview-seniors-import')).toBeNull();
    click('check-seniors-receipt');
    const receipt = request('receipt');
    expect(receipt.request.body).toBeNull();
    expect(receipt.request.headers.get('Idempotency-Key')).toBe(key);
    expect(receipt.request.headers.has('Import-Confirmation')).toBeFalse();
    receipt.flush({ data: result });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(result.receipt.id);
    expect(readPendingImport(actor.id, 'seniors')).toBeNull();
  }));

  it('requires the original file and a new confirmation to retry explicitly with the same key', fakeAsync(() => {
    select(source());
    runPreview();
    const initial = approve();
    const key = initial.request.headers.get('Idempotency-Key');
    initial.error(new ProgressEvent('error'));
    fixture.detectChanges();
    const missing = { code: 'ERRORS.SENIORS_IMPORT.RECEIPT_NOT_FOUND' };
    click('check-seniors-receipt');
    request('receipt').flush(missing, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    click('resume-seniors-import');
    select(source(originalText + '\n'));
    tick();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('FEEDBACK.FILE_MISMATCH');
    expect(button('preview-seniors-import')?.disabled).toBeTrue();

    const original = source();
    select(original);
    tick();
    fixture.detectChanges();
    expect(runPreview().request.serializeBody()).toBe(original);
    request('receipt').flush(missing, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    const retry = approve();
    expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
    expect(retry.request.serializeBody()).toBe(original);
    retry.flush({ data: { ...result, replayed: true } });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(result.receipt.id);
  }));

  it('downloads only sanitized receipt metadata and persisted counts', async () => {
    const download = spyOn(fileSaver, 'saveAs');
    storePendingImport(actor.id, { key: 'f02cf30a-fe56-4ddf-84f6-09345ce80628', fingerprint: 'a'.repeat(64) }, 'seniors');
    fixture.destroy();
    createPage();
    click('check-seniors-receipt');
    request('receipt').flush({ data: result });
    fixture.detectChanges();
    click('download-seniors-receipt');
    const [blob, name] = download.calls.mostRecent().args;
    expect(name).toBe(`seniors-import-receipt-${result.receipt.id}.json`);
    expect((blob as Blob).type).toBe('application/json');
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob as Blob);
    });
    expect(JSON.parse(text)).toEqual(result);
  });
});
