import { TestBed } from '@angular/core/testing';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';
import {
  provideHttpClientTesting,
  HttpTestingController,
} from '@angular/common/http/testing';
import {
  HTTP_INTERCEPTORS,
  HttpClient,
  HttpErrorResponse,
} from '@angular/common/http';
import { of, Subject, throwError } from 'rxjs';

import { AuthInterceptor } from './auth.interceptor';
import { AuthService } from '../services/auth.service';
import { environment } from '../../environments/environment';

class SignInServiceStub {
  private token = '';
  getToken() {
    return this.token;
  }
  setToken(t: string) {
    this.token = t;
  }

  getAuthGeneration(): number {
    return 0;
  }
  requiresPasswordChange = jasmine.createSpy('requiresPasswordChange').and.returnValue(false);
  requirePasswordChange = jasmine.createSpy('requirePasswordChange');

  // by default refresh succeeds
  recoverSession = jasmine
    .createSpy('recoverSession')
    .and.returnValue(of(void 0));

  logout = jasmine.createSpy('logout').and.returnValue(of(void 0));
}

describe('AuthInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let signIn: SignInServiceStub;

  const api = environment.apiUrl; // absolute API base; relative '/api/...' also supported

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        // HttpClient wired to DI-provided interceptors + testing backend
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),

        // dependencies
        { provide: AuthService, useClass: SignInServiceStub },

        // interceptor under test
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    signIn = TestBed.inject(AuthService) as unknown as SignInServiceStub;
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('adds credentials and Authorization to absolute and root-relative API requests', () => {
    signIn.setToken('tok_123');

    for (const url of [`${api}/api/data`, '/api/data']) {
      http.get(url).subscribe();
      const req = httpMock.expectOne(url);
      expect(req.request.withCredentials).toBeTrue();
      expect(req.request.headers.get('Authorization')).toBe('Bearer tok_123');
      req.flush({ ok: true });
    }
  });

  it('does not touch auth routes (/sign-in | /refresh | /sign-out)', () => {
    signIn.setToken('tok_123');

    // sign-in
    http.post(`${api}/api/session/sign-in`, { a: 1 }).subscribe();
    const r1 = httpMock.expectOne(`${api}/api/session/sign-in`);
    expect(r1.request.withCredentials).toBeTrue();
    expect(r1.request.headers.has('Authorization')).toBeFalse();
    r1.flush({ ok: true });

    // refresh
    http.post('/api/session/refresh', null).subscribe();
    const r2 = httpMock.expectOne('/api/session/refresh');
    expect(r2.request.withCredentials).toBeTrue();
    expect(r2.request.headers.has('Authorization')).toBeFalse();
    r2.flush({ ok: true });

    // sign-out
    http.post('/api/session/sign-out', null).subscribe();
    const r3 = httpMock.expectOne('/api/session/sign-out');
    expect(r3.request.withCredentials).toBeTrue();
    expect(r3.request.headers.has('Authorization')).toBeFalse();
    r3.flush({ ok: true });
  });

  it('leaves non-API paths, external origins and lookalike hosts uncredentialed', () => {
    signIn.setToken('tok_abc');
    const originalApi = environment.apiUrl;
    environment.apiUrl = 'https://api.example.test';

    try {
      for (const url of [
        `${environment.apiUrl}/assets/icon.svg`,
        `${environment.apiUrl}/api-status`,
        '/api/../assets/icon.svg',
        'https://other.example.test/api/data',
        `${environment.apiUrl}.invalid/api/data`,
        '//other.example.test/api/data',
      ]) {
        http.get(url).subscribe();
        const req = httpMock.expectOne(url);
        expect(req.request.withCredentials).withContext(url).toBeFalse();
        expect(req.request.headers.has('Authorization')).withContext(url).toBeFalse();
        req.flush({ ok: true });
      }
    } finally {
      environment.apiUrl = originalApi;
    }
  });

  it('on 401 triggers recoverSession and retries the request with the new token', () => {
    // old token for the first attempt
    signIn.setToken('old');

    // simulate successful refresh; set new token during refresh
    (signIn.recoverSession as jasmine.Spy).and.callFake(() => {
      signIn.setToken('new');
      return of(void 0);
    });

    let final: any;
    http.get('/api/protected').subscribe((x) => (final = x));

    // first attempt → 401
    const first = httpMock.expectOne('/api/protected');
    expect(first.request.headers.get('Authorization')).toBe('Bearer old');
    first.flush(
      { code: 'ERRORS.UNAUTHORIZED' },
      { status: 401, statusText: 'Unauthorized' }
    );

    // retry → second attempt with new token
    const second = httpMock.expectOne('/api/protected');
    expect(second.request.headers.get('Authorization')).toBe('Bearer new');
    second.flush({ data: 'ok' });

    expect(signIn.recoverSession).toHaveBeenCalledTimes(1);
    expect(final).toEqual({ data: 'ok' });
  });

  it('for parallel 401s: waits for a single refresh and retries both with the new token', () => {
    signIn.setToken('old');

    // control refresh completion manually
    const gate = new Subject<void>();
    (signIn.recoverSession as jasmine.Spy).and.returnValue(
      gate.asObservable()
    );

    // fire two parallel requests
    let res1: any, res2: any;
    http.get('/api/x').subscribe((x) => (res1 = x));
    http.get('/api/y').subscribe((x) => (res2 = x));

    // both fail with 401
    const x1 = httpMock.expectOne('/api/x');
    expect(x1.request.headers.get('Authorization')).toBe('Bearer old');
    x1.flush({ code: 'ERR' }, { status: 401, statusText: 'Unauthorized' });

    const y1 = httpMock.expectOne('/api/y');
    expect(y1.request.headers.get('Authorization')).toBe('Bearer old');
    y1.flush({ code: 'ERR' }, { status: 401, statusText: 'Unauthorized' });

    // finish refresh → interceptor should retry both
    signIn.setToken('new');
    gate.next();
    gate.complete();

    const x2 = httpMock.expectOne('/api/x');
    expect(x2.request.headers.get('Authorization')).toBe('Bearer new');
    x2.flush({ ok: 1 });

    const y2 = httpMock.expectOne('/api/y');
    expect(y2.request.headers.get('Authorization')).toBe('Bearer new');
    y2.flush({ ok: 2 });

    expect(res1).toEqual({ ok: 1 });
    expect(res2).toEqual({ ok: 2 });
    // Both callers join recovery; the real-service regressions verify one HTTP refresh.
    expect(signIn.recoverSession).toHaveBeenCalledTimes(2);
  });

  it('if refresh fails — calls logout and rethrows the error', (done) => {
    signIn.setToken('old');
    (signIn.recoverSession as jasmine.Spy).and.returnValue(
      throwError(() => new Error('refresh-fail'))
    );

    http.get('/api/protected').subscribe({
      next: () => done.fail('should fail'),
      error: (e: HttpErrorResponse | Error) => {
        expect(signIn.logout).toHaveBeenCalled();
        expect(String(e?.toString?.() ?? e)).toContain('refresh-fail'); // error is propagated to subscriber
        done();
      },
    });

    const r1 = httpMock.expectOne('/api/protected');
    r1.flush({ code: 'ERR' }, { status: 401, statusText: 'Unauthorized' });
  });

  it('does not refresh or retry on 403; propagates the error', (done) => {
    // initial token
    signIn.setToken('t1');

    // make sure interceptor won't try to refresh/logout on 403

    http.get('/api/z').subscribe({
      next: () => done.fail('expected 403 error'),
      error: (err) => {
        expect(err.status).toBe(403);
        // no refresh, no logout on 403
        expect(signIn.recoverSession).not.toHaveBeenCalled();
        expect(signIn.logout).not.toHaveBeenCalled();
        done();
      },
    });

    const req = httpMock.expectOne('/api/z');
    // original token is used
    expect(req.request.headers.get('Authorization')).toBe('Bearer t1');
    req.flush({ code: 'ERR' }, { status: 403, statusText: 'Forbidden' });

    // ensure there was no retry
    httpMock.expectNone('/api/z');
  });
});
