import type { Routes } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from './services/auth.service';
import { ForbiddenComponent } from './pages/forbidden/forbidden.component';
import { AuthLayoutComponent } from './shared/auth-layout/auth-layout.component';
import { SignInComponent } from './pages/sign-in/sign-in.component';
import { BaseLayoutComponent } from './shared/base-layout/base-layout.component';
import { authGuard, mandatoryPasswordGuard } from './guards/auth.guard';
import { RolesListComponent } from './pages/roles-list/roles-list.component';
import { UsersListComponent } from './pages/users-list/users-list.component';
import { PartnersListComponent } from './pages/partners-list/partners-list.component';
import { CountriesListComponent } from './pages/toponyms-lists/countries-list/countries-list.component';
import { RegionsListComponent } from './pages/toponyms-lists/regions-list/regions-list.component';
import { DistrictsListComponent } from './pages/toponyms-lists/districts-list/districts-list.component';
import { LocalitiesListComponent } from './pages/toponyms-lists/localities-list/localities-list.component';
import { AuditTableComponent } from './pages/audit-table/audit-table.component';
import { waitBusinessAuthReady } from './guards/auth-ready.guard';
import { permissionGuard, requireAnyOp, requireOp } from './guards/route-perms.guard';
import { canImportHomes, canImportUsers } from './guards/import-permissions';
import { VolunteersListComponent } from './pages/volunteers-list/volunteers-list.component';
import { HomesListComponent } from './pages/homes-list/homes-list.component';
import { SeniorsListComponent } from './pages/seniors-list/seniors-list.component';
import { OccasionsListComponent } from './pages/occasions-list/occasions-list.component';
import { RecipientsListComponent } from './pages/recipients-list/recipients-list.component';
import { SeniorsBulkUpdateComponent } from './pages/seniors-bulk-update/seniors-bulk-update.component';
import { OrdersListComponent } from './pages/orders-list/orders-list.component';
import { OrderDetailsComponent } from './pages/order-details/order-details.component';
import { OrderCardComponent } from './pages/order-card/order-card.component';
import { ReportsComponent } from './pages/reports/reports.component';
import { StatisticComponent } from './pages/statistic/statistic.component';

export const routes: Routes = [
  // Permission denial must have an unguarded terminal destination.
  { path: 'forbidden', component: ForbiddenComponent },
  {
    path: 'session',
    component: AuthLayoutComponent,
    children: [
      { path: 'sign-in', component: SignInComponent },
      {
        path: 'password-change',
        canActivate: [mandatoryPasswordGuard],
        loadComponent: () => import('./pages/mandatory-password/mandatory-password.component')
          .then(module => module.MandatoryPasswordComponent),
      },
    ],
  },

  {
    path: '',
    component: BaseLayoutComponent,
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    canMatch: [waitBusinessAuthReady],
    children: [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: () => {
          const auth = inject(AuthService);
          return auth.has('VIEW_FULL_USERS_LIST') || auth.has('VIEW_LIMITED_USERS_LIST') ? 'users' : 'my-profile';
        },
      },
      {
        path: 'my-profile',
        loadComponent: () => import('./pages/my-profile/my-profile.component').then(module => module.MyProfileComponent),
      },
      {
        path: 'users',
        canMatch: [requireAnyOp('VIEW_FULL_USERS_LIST', 'VIEW_LIMITED_USERS_LIST')],
        component: UsersListComponent,
      },
      {
        path: 'partners',
        canMatch: [requireAnyOp('VIEW_FULL_PARTNERS_LIST', 'VIEW_LIMITED_PARTNERS_LIST')],
        component: PartnersListComponent,
      },
      {
        path: 'homes',
        canMatch: [requireAnyOp('VIEW_FULL_HOMES_LIST', 'VIEW_LIMITED_HOMES_LIST')],
        component: HomesListComponent,
      },
      {
        path: 'seniors',
        canMatch: [requireAnyOp('VIEW_FULL_SENIORS_LIST', 'VIEW_LIMITED_SENIORS_LIST')],
        component: SeniorsListComponent,
      },
      {
        path: 'seniors-bulk-upload',
        canMatch: [requireAnyOp('UPLOAD_LIST_OF_SENIORS')],
        component: SeniorsBulkUpdateComponent,
      },
      {
        path: 'volunteers',
        canMatch: [requireAnyOp('VIEW_FULL_VOLUNTEERS_LIST', 'VIEW_LIMITED_VOLUNTEERS_LIST')],
        component: VolunteersListComponent,
      },
      {
        path: 'roles',
        canMatch: [requireAnyOp('VIEW_LIMITED_ROLES_LIST', 'ALL_OPS_ROLES')],
        component: RolesListComponent,
      },
      {
        path: 'data-import',
        canMatch: [permissionGuard(auth => canImportUsers(auth) || canImportHomes(auth, auth.getCurrentUserSnapshot()))],
        loadChildren: () => import('./pages/data-import/data-import.routes').then(module => module.dataImportRoutes),
      },
      {
        path: 'occasions',
        canMatch: [requireAnyOp('VIEW_LIMITED_OCCASIONS_LIST', 'ALL_OPS_OCCASIONS')],
        component: OccasionsListComponent,
      },
      {
        path: 'recipients/:occasionId',
        canMatch: [requireAnyOp('VIEW_LIMITED_RECIPIENTS_LIST', 'VIEW_FULL_RECIPIENTS_LIST')],
        component: RecipientsListComponent,
      },
      // Match order pages fully so list guards cannot gate a different order URL.
      {
        path: 'orders',
        pathMatch: 'full',
        canMatch: [requireAnyOp('VIEW_FULL_ORDERS_LIST')],
        component: OrdersListComponent,
      },
      {
        path: 'orders/:userId',
        pathMatch: 'full',
        canMatch: [requireAnyOp('VIEW_LIMITED_ORDERS_LIST', 'VIEW_FULL_ORDERS_LIST')],
        component: OrdersListComponent,
      },
      {
        path: 'orders/new-order/:typeId',
        pathMatch: 'full',
        canMatch: [requireAnyOp('ADD_NEW_ORDER')],
        component: OrderCardComponent,
      },
      {
        path: 'orders/order/:orderId',
        pathMatch: 'full',
        canMatch: [requireAnyOp('VIEW_ORDER', 'EDIT_ORDER')],
        component: OrderDetailsComponent,
      },
      {
        path: 'orders/order/:orderId/:userId',
        pathMatch: 'full',
        canMatch: [requireAnyOp('VIEW_ORDER', 'EDIT_ORDER')],
        component: OrderDetailsComponent,
      },
      {
        path: 'reports',
        canMatch: [requireAnyOp('VIEW_FULL_REPORTS', 'VIEW_LIMITED_REPORTS')],
        component: ReportsComponent,
      },
      {
        path: 'statistic',
        canMatch: [requireAnyOp('VIEW_CURRENT_STATISTIC')],
        component: StatisticComponent,
      },
      {
        path: 'countries',
        canMatch: [requireAnyOp('VIEW_FULL_TOPONYMS_LIST', 'VIEW_LIMITED_TOPONYMS_LIST')],
        component: CountriesListComponent,
      },
      {
        path: 'regions',
        canMatch: [requireAnyOp('VIEW_FULL_TOPONYMS_LIST', 'VIEW_LIMITED_TOPONYMS_LIST')],
        component: RegionsListComponent,
      },
      {
        path: 'districts',
        canMatch: [requireAnyOp('VIEW_FULL_TOPONYMS_LIST', 'VIEW_LIMITED_TOPONYMS_LIST')],
        component: DistrictsListComponent,
      },
      {
        path: 'localities',
        canMatch: [requireAnyOp('VIEW_FULL_TOPONYMS_LIST', 'VIEW_LIMITED_TOPONYMS_LIST')],
        component: LocalitiesListComponent,
      },
      {
        path: 'audit',
        canMatch: [requireOp('VIEW_AUDIT_LOG')],
        component: AuditTableComponent,
      },
    ],
  },

  { path: '**', redirectTo: '' },
];
