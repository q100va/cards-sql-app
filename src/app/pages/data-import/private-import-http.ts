import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { catchError, map, Observable, throwError } from 'rxjs';
import type { z } from 'zod';
import { environment } from '../../../environments/environment';
import type { ImportEntity } from './pending-import';

type ImportAction = 'preview' | 'commit' | 'receipt';
export type ImportErrors = Record<string, { status: number; message: string; refresh?: boolean; uncertain?: boolean }>;

export class ImportRequestFailure {
  constructor(readonly messageKey: string, readonly uncertain = false, readonly refresh = false) {}
}

export function privateImportPost<T>(http: HttpClient, entity: ImportEntity, action: ImportAction, body: File | null,
  headers: Record<string, string>, schema: z.ZodType<{ data: T }>, errors: ImportErrors,
  acceptsStatus: (status: number, data: T) => boolean = status => status === 200,
  params?: Record<string, number>,
): Observable<T> {
  const url = `${environment.apiUrl}/api/${entity}/import/${action}`;
  // HttpClient sends a File as a Blob. The private route also opts out of diagnostics and automatic auth replay.
  return http.post<unknown>(url, body, { headers, observe: 'response', params }).pipe(
    map(({ status, body: payload }) => {
      const parsed = schema.safeParse(payload);
      if (!parsed.success || !acceptsStatus(status, parsed.data.data)) throw new Error('Unexpected import response');
      return parsed.data.data;
    }),
    catchError(error => {
      if (error instanceof HttpErrorResponse) {
        const code: unknown = error.error?.code;
        const known = typeof code === 'string' && Object.hasOwn(errors, code) ? errors[code] : undefined;
        if (known?.status === error.status) {
          return throwError(() => new ImportRequestFailure(known.message, action === 'commit' && known.uncertain, known.refresh));
        }
        if (error.status === 401 || error.status === 403) return throwError(() => new ImportRequestFailure('ACCESS', false, true));
      }
      const commit = action === 'commit';
      return throwError(() => new ImportRequestFailure(commit ? 'UNCERTAIN' : 'REQUEST_FAILED', commit));
    }),
  );
}
