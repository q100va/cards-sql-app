import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { OverlayContainer } from '@angular/cdk/overlay';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, Subject } from 'rxjs';
import type { AuthUser } from '../../../../shared/schemas/auth.schema';
import type { ImportReceipt } from '../../../../shared/schemas/import.schema';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../services/auth.service';
import { clearPendingImport, fingerprintImportFile, readPendingImport } from './pending-users-import';
import type { UsersImportPreview } from './users-import-api.service';
import { UsersImportComponent } from './users-import.component';

const actor: AuthUser = {
  id: 41, userName: 'synthetic-actor', firstName: 'Synthetic', lastName: 'Actor',
  roleId: 3, roleName: 'Administrator', mustChangePassword: false,
};
const receipt: ImportReceipt = {
  id: '917f8716-150c-41bd-8750-2c33cf52cfe1', correlationId: '6788c4f6-142c-4c17-a396-2cedf60f17b0',
  entityType: 'users', actorUserId: actor.id, recordCount: 1, policyVersion: 1,
  completedAt: '2025-06-16T12:30:00.000Z', outcome: 'committed',
};
const temporaryPassword = 'AbcdEfghJkmN23456789Prst';
const confirmedResponse = { data: { receipt, replayed: false,
  credentials: [{ userName: 'synthetic-imported', temporaryPassword, isRestricted: true }] } };
const token = 'cards-import-v1.c3ludGhldGlj.' + 'C'.repeat(43);

function eligible(validFor = 900_000): UsersImportPreview {
  return {
    totalRecords: 1, validRecords: 1, invalidRecords: 0, sourceValid: true, blockingErrors: [], warnings: [], databaseErrors: [],
    databaseValidation: 'passed', roleSummary: [{ roleName: 'Distributor', records: 1, status: 'allowed' }],
    eligibleForConfirmation: true, confirmation: { token, expiresAt: new Date(Date.now() + validFor).toISOString() },
  };
}

const sourceBytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('[ \r\n  {} ]')]);
const pendingStorageKey = `cards.users-import.pending.v1:${environment.apiUrl}:${actor.id}`;

function source(name = 'synthetic.json', bytes = sourceBytes): File {
  const contents = new Uint8Array(bytes).buffer;
  const file = new File([contents], name, { type: 'application/json' });
  // Keep the async sequence deterministic in fakeAsync tests that drive the dialog and HTTP together.
  spyOn(file, 'arrayBuffer').and.callFake(async () => contents.slice(0));
  return file;
}

describe('Users Import fingerprint', () => {
  it('hashes exact file bytes with SHA-256 independently of the filename', async () => {
    const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    expect(await fingerprintImportFile(new File(['abc'], 'first.json'))).toBe(expected);
    expect(await fingerprintImportFile(new File(['abc'], 'renamed.json'))).toBe(expected);
    expect(await fingerprintImportFile(new File(['abc\n'], 'first.json'))).not.toBe(expected);
  });
});

describe('Users Import page', () => {
  let fixture: ComponentFixture<UsersImportComponent>;
  let http: HttpTestingController;
  let overlay: HTMLElement;
  let currentUser$: BehaviorSubject<AuthUser | null>;
  let sessionChanged$: Subject<void>;
  let generation: number;
  const base = `${environment.apiUrl}/api/users/import`;

  beforeEach(() => {
    spyOn(crypto.subtle, 'digest').and.callFake(async (_algorithm, input) => {
      const bytes = new Uint8Array(input as ArrayBuffer);
      const same = bytes.length === sourceBytes.length && bytes.every((byte, index) => byte === sourceBytes[index]);
      return new Uint8Array(32).fill(same ? 0x11 : 0x22).buffer;
    });
    currentUser$ = new BehaviorSubject<AuthUser | null>(actor);
    sessionChanged$ = new Subject<void>();
    generation = 1;
    TestBed.configureTestingModule({
      imports: [UsersImportComponent, NoopAnimationsModule],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideTranslateService(), {
        provide: AuthService, useValue: {
          currentUser$, sessionChanged$, getAuthGeneration: () => generation, getCurrentUserSnapshot: () => currentUser$.value,
        },
      }],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { DATA_IMPORT: {
      CONFIRM_ATOMIC: 'Import all {{count}} users together.', FILE_BYTES: '{{size}} bytes',
    } });
    translate.use('en').subscribe();
    http = TestBed.inject(HttpTestingController);
    overlay = TestBed.inject(OverlayContainer).getContainerElement();
    createPage();
  });

  afterEach(() => {
    fixture.destroy();
    const key = readPendingImport(actor.id)?.key;
    if (key) clearPendingImport(actor.id, key);
    http.verify();
  });

  function createPage(): void {
    fixture = TestBed.createComponent(UsersImportComponent);
    fixture.detectChanges();
  }

  function find<T extends HTMLElement = HTMLElement>(selector: string): T | null {
    return fixture.nativeElement.querySelector(selector);
  }

  function button(id: string): HTMLButtonElement | null {
    return find<HTMLButtonElement>(`[data-cy="${id}"]`);
  }

  function click(id: string): void {
    button(id)!.click();
    fixture.detectChanges();
  }

  function select(file: File): void {
    const picker = find<HTMLInputElement>('input[type=file]')!;
    const files = new DataTransfer();
    files.items.add(file);
    picker.files = files.files;
    picker.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function request(path: string): TestRequest {
    return http.expectOne({ method: 'POST', url: `${base}/${path}` });
  }

  function preview(file = source(), validFor?: number): File {
    select(file);
    click('preview-users-import');
    request('preview').flush({ data: eligible(validFor) });
    fixture.detectChanges();
    return file;
  }

  function action(id: string): void {
    overlay.querySelector<HTMLButtonElement>(`[data-cy="${id}"]`)!.click();
    tick();
    fixture.detectChanges();
  }

  function sendCommit(): TestRequest {
    click('review-users-import');
    tick();
    action('commit-users-import');
    return request('commit');
  }

  function missingReceipt(): void {
    const lookup = request('receipt');
    expect(lookup.request.headers.get('Idempotency-Key')).toBe(readPendingImport(actor.id)?.key ?? null);
    lookup.flush({ code: 'ERRORS.USERS_IMPORT.RECEIPT_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
  }

  function interruptAndResume(): string {
    preview();
    const original = sendCommit();
    const key = original.request.headers.get('Idempotency-Key')!;
    fixture.destroy();
    expect(original.cancelled).toBeTrue();
    createPage();
    http.expectNone(req => req.url.startsWith(base));
    click('check-import-receipt');
    missingReceipt();
    click('resume-users-import');
    return key;
  }

  it('keeps the filename local, validates the size, and transmits the selected file with its original bytes', async () => {
    select(new File([new Uint8Array(1024 * 1024 + 1)], 'large.json'));
    expect(button('preview-users-import')?.disabled).toBeTrue();
    expect(find('[role=alert]')?.textContent).toContain('FILE_TOO_LARGE');
    select(new File(['[]'], 'wrong.txt'));
    expect(find('[role=alert]')?.textContent).toContain('FILE_TYPE');
    const file = source();
    select(file);
    expect(fixture.nativeElement.textContent).toContain('synthetic.json');
    expect(fixture.nativeElement.textContent).toContain(`${file.size}`);
    click('preview-users-import');
    const upload = request('preview');
    expect(upload.request.headers.get('Content-Type')).toBe('application/json');
    expect(upload.request.headers.has('Content-Disposition')).toBeFalse();
    expect(upload.request.body).toBe(file);
    const transmitted = new Uint8Array(await (upload.request.serializeBody() as File).arrayBuffer());
    expect(transmitted).toEqual(new Uint8Array(await file.arrayBuffer()));
    upload.flush({ data: eligible() });
    fixture.detectChanges();
    expect(button('review-users-import')?.disabled).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.EXPIRES_AT');
    http.expectNone(`${base}/commit`);
  });

  it('shows safe validation issues and clears the preview and confirmation when a file is replaced', () => {
    preview();
    select(new File(['[]'], 'different.json'));
    expect(button('review-users-import')).toBeNull();
    click('preview-users-import');
    request('preview').flush({ data: { ...eligible(), confirmation: undefined, sourceValid: false, validRecords: 0, invalidRecords: 1,
      eligibleForConfirmation: false, databaseValidation: 'not_checked', roleSummary: [],
      blockingErrors: [{ row: 1, field: 'userName', code: 'IMPORT.REQUIRED', severity: 'error' },
        { row: 1, field: 'sensitiveMarker', code: 'SENSITIVE_MARKER', severity: 'error' }],
    } });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.ISSUE.IMPORT_REQUIRED');
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.ISSUE.UNKNOWN');
    expect(fixture.nativeElement.textContent).not.toMatch(/sensitiveMarker|SENSITIVE_MARKER/);
    expect(button('review-users-import')?.disabled).toBeTrue();
  });

  it('cancels an in-flight preview on replacement and does not confirm expired previews', fakeAsync(() => {
    select(source());
    click('preview-users-import');
    const old = request('preview');
    select(new File(['[]'], 'new-selection.json'));
    expect(old.cancelled).toBeTrue();
    preview(source(), 40);
    click('review-users-import');
    tick(41);
    fixture.detectChanges();
    expect(overlay.querySelector<HTMLButtonElement>('[data-cy="commit-users-import"]')?.disabled).toBeTrue();
    http.expectNone(`${base}/commit`);
    expect(find('[role=alert]')?.textContent).toContain('EXPIRED');
  }));

  it('waits for explicit confirmation, sends the headers once and masks credentials until revealed', fakeAsync(() => {
    const file = preview();
    click('review-users-import');
    tick();
    expect(overlay.textContent).toContain('Import all 1 users together.');
    http.expectNone(`${base}/commit`);
    const commitButton = overlay.querySelector<HTMLButtonElement>('[data-cy="commit-users-import"]')!;
    commitButton.click();
    commitButton.click();
    tick();
    fixture.detectChanges();
    const upload = request('commit');
    expect(upload.request.body).toBe(file);
    expect(upload.request.headers.get('Import-Confirmation')).toBe(token);
    const key = upload.request.headers.get('Idempotency-Key');
    expect(key).toMatch(/^[0-9a-f-]{36}$/i);
    expect(JSON.parse(sessionStorage.getItem(pendingStorageKey)!)).toEqual({ key, fingerprint: '11'.repeat(32) });
    expect(find('input[type=file]')).toBeNull();
    http.expectNone(`${base}/commit`);
    upload.flush(confirmedResponse, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(readPendingImport(actor.id)).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('synthetic-imported');
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.RESTRICTED');
    expect(fixture.nativeElement.textContent).not.toContain(temporaryPassword);

    const clipboard = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    const reveal = find<HTMLButtonElement>('button[aria-pressed]')!;
    const copy = find<HTMLButtonElement>('app-imported-credentials button:not([aria-pressed])')!;
    reveal.click();
    fixture.detectChanges();
    expect(reveal.getAttribute('aria-pressed')).toBe('true');
    expect(find('#imported-password-0')?.textContent).toContain(temporaryPassword);
    expect(clipboard).not.toHaveBeenCalled();
    copy.click();
    tick();
    expect(clipboard).toHaveBeenCalledOnceWith(temporaryPassword);
    reveal.click();
    fixture.detectChanges();
    expect(find('#imported-password-0')?.textContent).not.toContain(temporaryPassword);
    click('finish-users-import');
    tick();
    expect(overlay.textContent).toContain('DATA_IMPORT.DISCARD_DETAIL');
    action('discard-imported-credentials');
    expect(find('app-imported-credentials')).toBeNull();
    expect(find('input[type=file]')).not.toBeNull();
  }));

  it('accepts a replayed result with a receipt and no credentials', fakeAsync(() => {
    preview();
    sendCommit().flush({ data: { receipt, replayed: true } });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(receipt.id);
    expect(find('app-imported-credentials')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.RECEIPT_ONLY');
    expect(readPendingImport(actor.id)).toBeNull();
  }));

  it('keeps the intended request key after a stale preview and resubmits only after new confirmation', fakeAsync(() => {
    const file = preview();
    const first = sendCommit();
    const key = first.request.headers.get('Idempotency-Key');
    first.flush({ code: 'ERRORS.USERS_IMPORT.STALE_PREVIEW' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(button('review-users-import')).toBeNull();
    expect(find('[role=alert]')?.textContent).toContain('FRESH_PREVIEW');
    expect(readPendingImport(actor.id)).toBeNull();
    click('preview-users-import');
    const refreshed = request('preview');
    expect(refreshed.request.body).toBe(file);
    refreshed.flush({ data: eligible() });
    fixture.detectChanges();
    http.expectNone(`${base}/commit`);
    const second = sendCommit();
    expect(second.request.headers.get('Idempotency-Key')).toBe(key);
    second.flush({ data: { receipt, replayed: true } });
  }));

  it('reconciles after a reload and a closed import window, and leaves a 404 unresolved', fakeAsync(() => {
    preview();
    const commit = sendCommit();
    const key = commit.request.headers.get('Idempotency-Key')!;
    commit.error(new ProgressEvent('error'));
    fixture.detectChanges();
    expect(find('input[type=file]')).toBeNull();
    fixture.destroy();
    tick(900_001);
    createPage();
    http.expectNone(req => req.url.startsWith(base));
    click('check-import-receipt');
    const missing = request('receipt');
    expect(missing.request.headers.get('Idempotency-Key')).toBe(key);
    expect(missing.request.headers.has('Import-Confirmation')).toBeFalse();
    expect(missing.request.body).toBeNull();
    missing.flush({ code: 'ERRORS.USERS_IMPORT.RECEIPT_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();
    expect(readPendingImport(actor.id)?.key).toBe(key);
    expect(find('input[type=file]')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.FEEDBACK.RECEIPT_NOT_FOUND');
    click('check-import-receipt');
    request('receipt').flush({ data: receipt });
    fixture.detectChanges();
    expect(readPendingImport(actor.id)).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.RECEIPT_ONLY');
    http.expectNone(`${base}/commit`);
  }));

  it('displays a disabled-window error without clearing another actor’s unresolved request', fakeAsync(() => {
    preview();
    const old = sendCommit();
    const key = old.request.headers.get('Idempotency-Key')!;
    currentUser$.next({ ...actor, id: 42 });
    fixture.detectChanges();
    expect(old.cancelled).toBeTrue();
    expect(readPendingImport(actor.id)?.key).toBe(key);
    expect(button('check-import-receipt')).toBeNull();
    select(source());
    click('preview-users-import');
    request('preview').flush({ code: 'ERRORS.USERS_IMPORT.DISABLED' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect(find('[role=alert]')?.textContent).toContain('DATA_IMPORT.FEEDBACK.DISABLED');
    currentUser$.next(actor);
    fixture.detectChanges();
    expect(button('check-import-receipt')).not.toBeNull();
    http.expectNone(req => req.url.startsWith(base));
  }));

  it('removes displayed credentials on logout and rejects a receipt belonging to another actor', fakeAsync(() => {
    preview();
    const commit = sendCommit();
    commit.flush({ data: { ...confirmedResponse.data, receipt: { ...receipt, actorUserId: 42 } } },
      { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(find('app-imported-credentials')).toBeNull();
    const key = readPendingImport(actor.id)!.key;
    expect(key).toBeTruthy();
    clearPendingImport(actor.id, key);
    currentUser$.next(null);
    currentUser$.next(actor);
    fixture.detectChanges();
    preview();
    sendCommit().flush(confirmedResponse, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(find('app-imported-credentials')).not.toBeNull();
    generation += 1;
    sessionChanged$.next();
    fixture.detectChanges();
    expect(find('app-imported-credentials')).toBeNull();
  }));

  it('drops the credential view when a browser page is hidden and restored from history', fakeAsync(() => {
    preview();
    sendCommit().flush(confirmedResponse, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(find('app-imported-credentials')).not.toBeNull();
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pageshow'));
    fixture.detectChanges();
    expect(find('app-imported-credentials')).toBeNull();
    http.expectNone(req => req.url.startsWith(base));
  }));

  it('treats malformed success as uncertain and keeps raw response content out of diagnostics', fakeAsync(() => {
    const log = spyOn(console, 'error');
    preview();
    sendCommit().flush({ data: { temporaryPassword, debug: 'synthetic-private-marker' } }, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(button('check-import-receipt')).not.toBeNull();
    expect(readPendingImport(actor.id)).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('synthetic-private-marker');
    expect(fixture.nativeElement.textContent).not.toContain(temporaryPassword);
    expect(log).not.toHaveBeenCalled();
    http.expectNone(`${base}/commit`);
  }));

  it('resumes an uncommitted request after refresh using the original key and a fresh explicit confirmation', fakeAsync(() => {
    const key = interruptAndResume();
    const original = source('renamed-copy.json');
    select(original);
    tick();
    fixture.detectChanges();
    expect(button('preview-users-import')?.disabled).toBeFalse();
    http.expectNone(req => req.url.startsWith(base));
    click('preview-users-import');
    const refreshed = eligible();
    refreshed.confirmation = { ...refreshed.confirmation!, token: 'cards-import-v1.cmVzdW1lZA.' + 'D'.repeat(43) };
    request('preview').flush({ data: refreshed });
    missingReceipt();
    http.expectNone(`${base}/commit`);
    const resumed = sendCommit();
    expect(resumed.request.body).toBe(original);
    expect(resumed.request.headers.get('Idempotency-Key')).toBe(key);
    expect(resumed.request.headers.get('Import-Confirmation')).toBe(refreshed.confirmation.token);
    resumed.flush(confirmedResponse, { status: 201, statusText: 'Created' });
    fixture.detectChanges();
    expect(readPendingImport(actor.id)).toBeNull();
    expect(find('app-imported-credentials')).not.toBeNull();
  }));

  it('rejects different bytes under the same filename and preserves the pending reference', fakeAsync(() => {
    const key = interruptAndResume();
    const changed = new Uint8Array(sourceBytes);
    changed[4] = 9;
    select(source('synthetic.json', changed));
    tick();
    fixture.detectChanges();
    expect(find('[role=alert]')?.textContent).toContain('FILE_MISMATCH');
    expect(button('preview-users-import')?.disabled).toBeTrue();
    expect(readPendingImport(actor.id)).toEqual({ key, fingerprint: '11'.repeat(32) });
    http.expectNone(req => req.url.startsWith(base));
  }));

  it('reconciles when preview sees usernames created by the original request', fakeAsync(() => {
    const key = interruptAndResume();
    select(source());
    tick();
    fixture.detectChanges();
    click('preview-users-import');
    request('preview').flush({ data: { ...eligible(), eligibleForConfirmation: false, confirmation: undefined,
      databaseValidation: 'failed', databaseErrors: [
        { code: 'USERS_IMPORT.EXISTING_USERNAME', row: 1, field: 'userName', severity: 'error' },
      ],
    } });
    const lookup = request('receipt');
    expect(lookup.request.headers.get('Idempotency-Key')).toBe(key);
    lookup.flush({ data: receipt });
    fixture.detectChanges();
    expect(readPendingImport(actor.id)).toBeNull();
    expect(fixture.nativeElement.textContent).toContain(receipt.id);
    expect(find('app-imported-credentials')).toBeNull();
    http.expectNone(`${base}/commit`);
  }));

  it('displays only the receipt when the original commit wins the race after the recovery preview', fakeAsync(() => {
    const key = interruptAndResume();
    select(source());
    tick();
    fixture.detectChanges();
    click('preview-users-import');
    request('preview').flush({ data: eligible() });
    missingReceipt();
    const resumed = sendCommit();
    expect(resumed.request.headers.get('Idempotency-Key')).toBe(key);
    resumed.flush({ data: { receipt, replayed: true } });
    fixture.detectChanges();
    expect(find('app-imported-credentials')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.RECEIPT_ONLY');
    expect(readPendingImport(actor.id)).toBeNull();
  }));

  it('keeps a legacy key usable for receipt lookup without treating an arbitrary file as the original', fakeAsync(() => {
    const legacyKey = 'abcdef01-2345-4678-8abc-0123456789ab';
    sessionStorage.setItem(pendingStorageKey, legacyKey);
    fixture.destroy();
    createPage();
    click('check-import-receipt');
    missingReceipt();
    expect(button('resume-users-import')).toBeNull();
    expect(find('input[type=file]')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('DATA_IMPORT.LEGACY_PENDING');
    expect(sessionStorage.getItem(pendingStorageKey)).toBe(legacyKey);
    click('check-import-receipt');
    request('receipt').flush({ data: receipt });
    fixture.detectChanges();
    expect(readPendingImport(actor.id)).toBeNull();
    expect(find('app-imported-credentials')).toBeNull();
    http.expectNone(`${base}/commit`);
  }));

  it('preserves the original pending reference when the window closes during recovery', fakeAsync(() => {
    const key = interruptAndResume();
    select(source());
    tick();
    fixture.detectChanges();
    click('preview-users-import');
    request('preview').flush({ data: eligible() });
    missingReceipt();
    sendCommit().flush({ code: 'ERRORS.USERS_IMPORT.DISABLED' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect(readPendingImport(actor.id)?.key).toBe(key);
    expect(find('[role=alert]')?.textContent).toContain('DATA_IMPORT.FEEDBACK.DISABLED');
    click('check-import-receipt');
    request('receipt').flush({ data: receipt });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(receipt.id);
    expect(find('app-imported-credentials')).toBeNull();
  }));
});
