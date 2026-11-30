import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { selfPasswordChangeSchema } from '../../../../shared/schemas/user.schema';
import { environment } from '../../../environments/environment';
import { PRIVATE_CREDENTIAL_WRITE } from '../../services/auth.service';
import { ValidationError, validateNoSchemaResponse } from '../../utils/validate-response';

@Injectable({ providedIn: 'root' })
export class PasswordChangeService {
  private readonly http = inject(HttpClient);

  change(currentPassword: string, newPassword: string) {
    const body = selfPasswordChangeSchema.parse({ currentPassword, newPassword });
    return this.http.patch<unknown>(`${environment.apiUrl}/api/session/password`, body, {
      context: new HttpContext().set(PRIVATE_CREDENTIAL_WRITE, true),
    }).pipe(
      validateNoSchemaResponse<null>('isNull'),
      map(({ code }) => {
        if (code !== 'SUCCESS.UPDATED') throw new ValidationError('ERRORS.INVALID_SCHEMA');
      }),
    );
  }
}

const controlledErrors = new Set([
  'ERRORS.USER.CURRENT_PASSWORD_INVALID',
  'ERRORS.USER.PASSWORD_UNCHANGED',
  'ERRORS.USER.PASSWORD_NOT_CHANGED',
  'ERRORS.USER.PASSWORD_RESET_PROTECTED',
  'ERRORS.USER.PASSWORD_RESET_SELF',
  'ERRORS.PASSWORD_CHANGE_REQUIRED',
  'ERRORS.VALIDATION',
  'ERRORS.FORBIDDEN',
  'ERRORS.DATA_NOT_FOUND',
]);

export function credentialFailure(error: unknown, uncertainCode: string) {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 401) return { code: 'PASSWORD_UI.STALE_SESSION', freshSignIn: true };
    if (error.status === 429) {
      const seconds = Number(error.headers.get('Retry-After'));
      return Number.isSafeInteger(seconds) && seconds > 0
        ? { code: 'PASSWORD_UI.RETRY_AFTER', seconds }
        : { code: 'PASSWORD_UI.RATE_LIMITED' };
    }
    const code = error.error?.code;
    if (error.status >= 400 && error.status < 500 && typeof code === 'string' && controlledErrors.has(code)) {
      return { code };
    }
    if (error.status === 403) return { code: 'ERRORS.FORBIDDEN' };
    if (error.status === 400 || error.status === 422) return { code: 'ERRORS.VALIDATION' };
  }
  return { code: uncertainCode, uncertain: true };
}
