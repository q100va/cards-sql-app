import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { AuthService, PASSWORD_CHANGE_PATH } from '../services/auth.service';
import { firstValueFrom, switchMap } from 'rxjs';

export const authGuard: CanActivateFn = async (): Promise<boolean | UrlTree> => {
  const router = inject(Router);
  const auth = inject(AuthService);

  const user = await firstValueFrom(auth.currentUser$);
  if (!user) return router.parseUrl('/session/sign-in');
  return user.mustChangePassword ? router.parseUrl(PASSWORD_CHANGE_PATH) : true;
};

export const mandatoryPasswordGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const auth = inject(AuthService);
  const user = await firstValueFrom(auth.authReadyOnce$.pipe(switchMap(() => auth.currentUser$)));
  if (!user) return router.parseUrl('/session/sign-in');
  return user.mustChangePassword ? true : router.parseUrl('/');
};
