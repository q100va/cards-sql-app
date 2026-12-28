import { Injectable, inject } from '@angular/core';
import { HttpInterceptor, HttpRequest, HttpHandler, HttpEvent, HttpErrorResponse } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError, switchMap, tap } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import { AuthService, PASSWORD_CHANGE_REQUIRED, PRIVATE_CREDENTIAL_WRITE, SKIP_AUTH_RECOVERY } from '../services/auth.service';
import { isClientLogTransport, isPrivateImportRequest } from '../utils/http-diagnostics';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  private readonly auth = inject(AuthService);

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    const path = this.apiPath(req.url);
    if (!path) return next.handle(req);
    const credentialed = req.clone({ withCredentials: true });
    if (this.isAuthRoute(path)) return next.handle(credentialed);

    const generation = this.auth.getAuthGeneration();
    const token = this.auth.getToken();
    const authenticated = token ? this.withAuth(credentialed, token) : credentialed;
    if (isClientLogTransport(req)) return next.handle(authenticated);
    const response = next.handle(authenticated).pipe(
      tap({ error: error => this.observeMandatoryDenial(error, generation) }),
    );
    if (isPrivateImportRequest(req) || req.context.get(SKIP_AUTH_RECOVERY) || req.context.get(PRIVATE_CREDENTIAL_WRITE)) return response;

    return response.pipe(
      catchError((error: unknown) => {
        if (!this.isAuthError(error) || generation !== this.auth.getAuthGeneration()) {
          return throwError(() => error);
        }
        return this.recoverAndRetry(authenticated, next, error, generation);
      }),
    );
  }

  private isAuthRoute(path: string): boolean {
    return path === '/api/session/sign-in'
      || path === '/api/session/refresh'
      || path === '/api/session/sign-out';
  }

  private apiPath(url: string): string {
    try {
      const origin = new URL(environment.apiUrl).origin;
      const target = url.startsWith('/api/') ? new URL(url, origin) : new URL(url);
      if (target.origin !== origin || !target.pathname.startsWith('/api/')) return '';
      return target.pathname.replace(/\/$/, '');
    } catch {
      return '';
    }
  }

  private observeMandatoryDenial(error: unknown, generation: number): void {
    if (error instanceof HttpErrorResponse && error.status === 403 &&
        error.error?.code === PASSWORD_CHANGE_REQUIRED) {
      this.auth.requirePasswordChange(generation);
    }
  }

  private withAuth<T>(req: HttpRequest<T>, token: string): HttpRequest<T> {
    return req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
  }

  private isAuthError(error: unknown): error is HttpErrorResponse {
    return error instanceof HttpErrorResponse && error.status === 401;
  }

  private recoverAndRetry(
    req: HttpRequest<unknown>, next: HttpHandler, originalError: HttpErrorResponse, generation: number,
  ): Observable<HttpEvent<unknown>> {
    return this.auth.recoverSession().pipe(
      // Keep recovery's error boundary before the retried business request.
      catchError((error: unknown) => {
        this.logoutIfCurrent(generation);
        return throwError(() => error);
      }),
      switchMap(() => {
        const token = this.auth.getToken();
        if (generation !== this.auth.getAuthGeneration() || !token) {
          this.logoutIfCurrent(generation);
          return throwError(() => originalError);
        }
        if (this.auth.requiresPasswordChange() && this.apiPath(req.url) !== '/api/session/password') {
          return throwError(() => new HttpErrorResponse({
            status: 403, url: req.url,
            error: { code: PASSWORD_CHANGE_REQUIRED, data: null },
          }));
        }
        return next.handle(this.withAuth(req, token)).pipe(
          tap({ error: (error: unknown) => {
            this.observeMandatoryDenial(error, generation);
            if (this.isAuthError(error)) this.logoutIfCurrent(generation);
          } }),
        );
      }),
    );
  }

  private logoutIfCurrent(generation: number): void {
    if (generation === this.auth.getAuthGeneration()) this.auth.logout().subscribe();
  }
}
