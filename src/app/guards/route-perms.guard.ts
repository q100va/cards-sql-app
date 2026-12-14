import { inject } from '@angular/core';
import { Router, type CanMatchFn, type UrlTree } from '@angular/router';
import { filter, map, merge, take, type Observable } from 'rxjs';
import { AuthService, PASSWORD_CHANGE_PATH, type OperationCode } from '../services/auth.service';

export function permissionGuard(allows: (auth: AuthService) => boolean): CanMatchFn {
  return (): Observable<boolean | UrlTree> => {
    const auth = inject(AuthService);
    const router = inject(Router);
    return merge(
      auth.currentUser$.pipe(
        filter(user => user?.mustChangePassword === true),
        map(() => router.parseUrl(PASSWORD_CHANGE_PATH)),
      ),
      auth.permsReadyOnce$.pipe(map(() => allows(auth) ? true : router.parseUrl('/forbidden'))),
    ).pipe(take(1));
  };
}

export const requireOp = (op: OperationCode): CanMatchFn =>
  permissionGuard((auth) => auth.has(op));

export const requireAnyOp = (...ops: OperationCode[]): CanMatchFn =>
  permissionGuard((auth) => ops.some((op) => auth.has(op)));

export const requireAllOps = (...ops: OperationCode[]): CanMatchFn =>
  permissionGuard((auth) => ops.every((op) => auth.has(op)));
