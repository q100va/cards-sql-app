import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';
import { map, switchMap, take } from 'rxjs';
import { AuthService, PASSWORD_CHANGE_PATH } from '../services/auth.service';

export const waitAuthReady: CanMatchFn = () => inject(AuthService).authReadyOnce$;

export const waitBusinessAuthReady: CanMatchFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.authReadyOnce$.pipe(
    switchMap(() => auth.currentUser$.pipe(take(1))),
    map(user => user?.mustChangePassword ? router.parseUrl(PASSWORD_CHANGE_PATH) : true),
  );
};

