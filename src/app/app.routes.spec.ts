import { Component } from '@angular/core';
import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { NavigationStart, Router, RouterOutlet, provideRouter, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BehaviorSubject, Subscription, of } from 'rxjs';

import { routes } from './app.routes';
import { AuthService } from './services/auth.service';
import type { AuthUser } from '../../shared/schemas/auth.schema';
import { dataImportRoutes } from './pages/data-import/data-import.routes';

@Component({ standalone: true, imports: [RouterOutlet], template: '<router-outlet />' })
class RoutePolicyPage {}

class RouteSession {
  private readonly allowed = new Set<string>();
  readonly authReadyOnce$ = of(true);
  readonly permsReadyOnce$ = of(true);
  readonly currentUser$ = new BehaviorSubject<AuthUser | null>({
    id: 11, userName: 'route-user', firstName: 'Route', lastName: 'User', roleId: 1, mustChangePassword: false, roleName: 'TEST_ROLE',
  });

  grant(...operations: string[]): void {
    operations.forEach((operation) => this.allowed.add(operation));
  }

  has(operation: string): boolean {
    return this.allowed.has(operation);
  }

  getCurrentUserSnapshot(): AuthUser | null {
    return this.currentUser$.value;
  }
}

// Replace only rendered page bodies; preserve production matching, redirects, and guards.
function routingOnly(definitions: Routes): Routes {
  return definitions.map(({ loadComponent, loadChildren, ...route }) => ({
    ...route,
    ...(route.component || loadComponent || loadChildren ? { component: RoutePolicyPage } : {}),
    ...(route.children ? { children: routingOnly(route.children) } : {}),
    ...(loadChildren ? { children: route.path === 'data-import' ? routingOnly(dataImportRoutes) : [{ path: '**', component: RoutePolicyPage }] } : {}),
  }));
}

function policyRoutes(paths: string[]): Routes {
  const protectedArea = routes.find((route) => route.path === '' && route.children);
  if (!protectedArea?.children) throw new Error('Production protected routes are missing');
  // Isolate policy from the missing denial route and unrelated prefix guards.
  // Full-configuration tests below cover those boundaries without adding a denial route.
  return routingOnly([
    ...routes.filter((route) => route.path === 'session'),
    { ...protectedArea, children: protectedArea.children.filter((route) => paths.includes(route.path ?? '')) },
    { path: 'forbidden', component: RoutePolicyPage },
  ]);
}

function expectTerminalDenial(router: Router): void {
  expect(router.url).toBe('/forbidden');
  let terminal = router.routerState.snapshot.root;
  while (terminal.firstChild) terminal = terminal.firstChild;
  expect(terminal.routeConfig?.path).withContext('denial must resolve to its own route').toBe('forbidden');
  expect(terminal.routeConfig?.redirectTo).toBeUndefined();
  expect(terminal.component).withContext('denial must render a real page').not.toBeNull();
}

describe('production routing denial destination', () => {
  let auth: RouteSession;
  let router: Router;
  let subscriptions: Subscription;

  beforeEach(async () => {
    auth = new RouteSession();
    subscriptions = new Subscription();
    TestBed.configureTestingModule({
      providers: [provideRouter(routingOnly(routes)), { provide: AuthService, useValue: auth }],
    });
    router = TestBed.inject(Router);
    await RouterTestingHarness.create();
  });

  afterEach(() => {
    subscriptions.unsubscribe();
    router.dispose();
  });

  it('/forbidden resolves to a terminal page instead of the wildcard/default protected page', async () => {
    // Let the current fallback settle so a missing route produces an assertion failure, not a loop.
    auth.grant('VIEW_FULL_USERS_LIST');
    expect(await router.navigateByUrl('/forbidden')).toBeTrue();
    expectTerminalDenial(router);
  });

  it('a denied production route finishes at the real /forbidden destination', async () => {
    auth.grant('VIEW_FULL_USERS_LIST');
    expect(await router.navigateByUrl('/audit')).toBeTrue();
    expectTerminalDenial(router);
  });

  it('protects direct Users Import links unless both effective grants are present', async () => {
    auth.currentUser$.next({ ...auth.currentUser$.value!, roleName: 'Administrator' });
    auth.grant('IMPORT_USERS');
    await router.navigateByUrl('/data-import/users');
    expectTerminalDenial(router);

    auth.grant('ADD_NEW_USER');
    expect(await router.navigateByUrl('/data-import/users')).toBeTrue();
    expect(router.url).toBe('/data-import/users');

    auth.currentUser$.next({ ...auth.currentUser$.value!, mustChangePassword: true });
    await router.navigateByUrl('/data-import');
    expect(router.url).toBe('/session/password-change');
  });

  it('routes a Homes-only administrator to Homes Import and protects both tabs independently', async () => {
    auth.grant('IMPORT_HOMES', 'ADD_NEW_HOME', 'ADD_NEW_PARTNER', 'EDIT_PARTNER');
    await router.navigateByUrl('/data-import/homes');
    expectTerminalDenial(router);

    auth.currentUser$.next({ ...auth.currentUser$.value!, roleName: 'Administrator' });
    await router.navigateByUrl('/data-import');
    expect(router.url).toBe('/data-import/homes');
    await router.navigateByUrl('/data-import/users');
    expectTerminalDenial(router);
  });

  it('blocks the Homes Import deep link when one Homes grant is missing, even with Users Import access', async () => {
    auth.currentUser$.next({ ...auth.currentUser$.value!, roleName: 'Administrator' });
    auth.grant('IMPORT_USERS', 'ADD_NEW_USER', 'IMPORT_HOMES', 'ADD_NEW_HOME', 'ADD_NEW_PARTNER');
    await router.navigateByUrl('/data-import/homes');
    expectTerminalDenial(router);
    await router.navigateByUrl('/data-import');
    expect(router.url).toBe('/data-import/users');
  });

  it('guards the Seniors Import deep link and sends a Seniors-only administrator to that tab', async () => {
    auth.grant('IMPORT_SENIORS', 'ADD_NEW_SENIOR');
    await router.navigateByUrl('/data-import/seniors');
    expectTerminalDenial(router);

    auth.currentUser$.next({ ...auth.currentUser$.value!, roleName: 'Administrator' });
    expect(await router.navigateByUrl('/data-import')).toBeTrue();
    expect(router.url).toBe('/data-import/seniors');
    expect(await router.navigateByUrl('/data-import/homes')).toBeTrue();
    expectTerminalDenial(router);
  });

  it('denies Seniors Import when the create grant is missing even with another import grant', async () => {
    auth.currentUser$.next({ ...auth.currentUser$.value!, roleName: 'Administrator' });
    auth.grant('IMPORT_USERS', 'ADD_NEW_USER', 'IMPORT_SENIORS');
    await router.navigateByUrl('/data-import/seniors');
    expectTerminalDenial(router);
  });

  it('guards Volunteers Import with the canonical role and both grants, and selects the tab when it is the only one available', async () => {
    auth.grant('IMPORT_VOLUNTEERS', 'ADD_NEW_VOLUNTEER');
    auth.currentUser$.next({ ...auth.currentUser$.value!, roleName: 'administrator' });
    await router.navigateByUrl('/data-import/volunteers');
    expectTerminalDenial(router);

    auth.currentUser$.next({ ...auth.currentUser$.value!, roleName: 'Administrator' });
    await router.navigateByUrl('/data-import');
    expect(router.url).toBe('/data-import/volunteers');
    auth.grant('IMPORT_SENIORS', 'ADD_NEW_SENIOR');
    await router.navigateByUrl('/data-import');
    expect(router.url).toBe('/data-import/seniors');
  });

  it('denies Volunteers Import without the create grant even with Users Import access', async () => {
    auth.currentUser$.next({ ...auth.currentUser$.value!, roleName: 'Administrator' });
    auth.grant('IMPORT_USERS', 'ADD_NEW_USER', 'IMPORT_VOLUNTEERS');
    await router.navigateByUrl('/data-import/volunteers');
    expectTerminalDenial(router);
  });

  it('protects the birthday deep link independently of Volunteers Import', async () => {
    auth.currentUser$.next({ ...auth.currentUser$.value!, roleName: 'Administrator' });
    auth.grant('ADD_NEW_OCCASION', 'ADD_NEW_RECIPIENT', 'ADD_NEW_ORDER', 'IMPORT_VOLUNTEERS', 'ADD_NEW_VOLUNTEER');
    await router.navigateByUrl('/data-import/birthdays');
    expectTerminalDenial(router);
    await router.navigateByUrl('/data-import');
    expect(router.url).toBe('/data-import/volunteers');
    auth.grant('IMPORT_ORDERS');
    await router.navigateByUrl('/data-import/birthdays');
    expect(router.url).toBe('/data-import/birthdays');
  });

  it('redirects a flagged administrator away from business routes without a forbidden loop', async () => {
    auth.grant('VIEW_FULL_USERS_LIST', 'VIEW_AUDIT_LOG');
    auth.currentUser$.next({ ...auth.currentUser$.value!, mustChangePassword: true });
    expect(await router.navigateByUrl('/audit')).toBeTrue();
    expect(router.url).toBe('/session/password-change');
    await router.navigateByUrl('/users');
    expect(router.url).toBe('/session/password-change');
  });

  it('sends an anonymous visitor at the mandatory route to sign-in', async () => {
    auth.currentUser$.next(null);
    expect(await router.navigateByUrl('/session/password-change')).toBeTrue();
    expect(router.url).toBe('/session/sign-in');
  });

  it('routes an ordinary user without Users permissions to the lazy profile', async () => {
    expect(await router.navigateByUrl('/')).toBeTrue();
    expect(router.url).toBe('/my-profile');
    const profile = routes.find(route => route.path === '')?.children?.find(route => route.path === 'my-profile');
    expect(profile?.loadComponent).toEqual(jasmine.any(Function));
    expect(profile?.component).toBeUndefined();
  });

  it('allows read-only occasion and recipient navigation with the corresponding read grants', async () => {
    await router.navigateByUrl('/occasions');
    expectTerminalDenial(router);
    auth.grant('VIEW_LIMITED_OCCASIONS_LIST', 'VIEW_LIMITED_RECIPIENTS_LIST');
    await router.navigateByUrl('/occasions');
    expect(router.url).toBe('/occasions');
    await router.navigateByUrl('/recipients/21');
    expect(router.url).toBe('/recipients/21');
  });

  it('allows administrators and redirects anonymous and flagged visitors from My Profile', async () => {
    const user = auth.currentUser$.value!;
    auth.grant('VIEW_FULL_USERS_LIST', 'CHANGE_USER_PASSWORD');
    await router.navigateByUrl('/my-profile');
    expect(router.url).toBe('/my-profile');
    auth.currentUser$.next(null);
    await router.navigateByUrl('/session/sign-in');
    await router.navigateByUrl('/my-profile');
    expect(router.url).toBe('/session/sign-in');
    auth.currentUser$.next({ ...user, mustChangePassword: true });
    await router.navigateByUrl('/my-profile');
    expect(router.url).toBe('/session/password-change');
  });

  it('allows an unflagged user to leave the mandatory route for the ordinary landing page', async () => {
    auth.grant('VIEW_FULL_USERS_LIST');
    expect(await router.navigateByUrl('/session/password-change')).toBeTrue();
    expect(router.url).toBe('/users');
  });

  it('permission denial terminates without cycling through the wildcard and another protected page', fakeAsync(() => {
    let settled = false;
    let escapedLoop = false;
    let forbiddenStarts = 0;
    const errors: unknown[] = [];
    subscriptions.add(router.events.subscribe((event) => {
      if (!(event instanceof NavigationStart) || event.url !== '/forbidden') return;
      forbiddenStarts += 1;
      // Bound an actual redirect cycle by navigation events rather than a timeout.
      if (forbiddenStarts === 2) {
        escapedLoop = true;
        void router.navigateByUrl('/session/sign-in').catch((error: unknown) => errors.push(error));
      }
    }));
    void router.navigateByUrl('/audit').then(
      () => (settled = true),
      (error: unknown) => { errors.push(error); settled = true; },
    );
    flushMicrotasks();

    expect(errors).toEqual([]);
    expect(settled).withContext('denied navigation must finish').toBeTrue();
    expect(escapedLoop).withContext('a second /forbidden attempt exposes a redirect cycle').toBeFalse();
    expect(forbiddenStarts).toBe(1);
    expectTerminalDenial(router);
  }));
});

describe('audit route permission contract', () => {
  let auth: RouteSession;
  let router: Router;

  beforeEach(async () => {
    auth = new RouteSession();
    TestBed.configureTestingModule({
      providers: [provideRouter(policyRoutes(['audit'])), { provide: AuthService, useValue: auth }],
    });
    router = TestBed.inject(Router);
    await RouterTestingHarness.create();
  });

  afterEach(() => router.dispose());

  it('VIEW_AUDIT_LOG grants navigation to /audit', async () => {
    auth.grant('VIEW_AUDIT_LOG');
    expect(await router.navigateByUrl('/audit')).toBeTrue();
    expect(router.url).toBe('/audit');
    expect(router.routerState.snapshot.root.firstChild?.firstChild?.routeConfig?.path).toBe('audit');
  });

  it('VIEW_FULL_ROLES_LIST alone does not grant audit-page access', async () => {
    auth.grant('VIEW_FULL_ROLES_LIST');
    expect(await router.navigateByUrl('/audit')).toBeTrue();
    expectTerminalDenial(router);
  });
});

const orderRoutes = [
  { url: '/orders/order/42', path: 'orders/order/:orderId' },
  { url: '/orders/order/42/11', path: 'orders/order/:orderId/:userId' },
];

for (const { url, path } of orderRoutes) {
  describe(`order-details route permission contract: ${url}`, () => {
    let auth: RouteSession;
    let router: Router;

    beforeEach(async () => {
      auth = new RouteSession();
      TestBed.configureTestingModule({
        providers: [provideRouter(policyRoutes([path])), { provide: AuthService, useValue: auth }],
      });
      router = TestBed.inject(Router);
      await RouterTestingHarness.create();
    });

    afterEach(() => router.dispose());

    for (const operation of ['VIEW_ORDER', 'EDIT_ORDER']) {
      it(`${operation} grants navigation to ${url}`, async () => {
        auth.grant(operation);
        expect(await router.navigateByUrl(url)).toBeTrue();
        expect(router.url).toBe(url);
        expect(router.routerState.snapshot.root.firstChild?.firstChild?.paramMap.get('orderId')).toBe('42');
      });
    }

    it(`neither VIEW_ORDER nor EDIT_ORDER permits navigation to ${url}`, async () => {
      expect(await router.navigateByUrl(url)).toBeTrue();
      expectTerminalDenial(router);
    });
  });
}

describe('order-details navigation through the full production configuration', () => {
  let auth: RouteSession;
  let router: Router;

  beforeEach(async () => {
    auth = new RouteSession();
    // A missing /forbidden route can settle at /users without hiding a details-policy failure.
    auth.grant('VIEW_FULL_USERS_LIST');
    TestBed.configureTestingModule({
      providers: [provideRouter(routingOnly(routes)), { provide: AuthService, useValue: auth }],
    });
    router = TestBed.inject(Router);
    await RouterTestingHarness.create();
  });

  afterEach(() => router.dispose());

  for (const { url } of orderRoutes) {
    for (const operation of ['VIEW_ORDER', 'EDIT_ORDER']) {
      it(`${operation} reaches ${url} without an orders-list permission`, async () => {
        auth.grant(operation);
        expect(await router.navigateByUrl(url)).toBeTrue();
        expect(router.url).withContext('an earlier list-route guard must not deny the details URL').toBe(url);
      });
    }
  }
});
