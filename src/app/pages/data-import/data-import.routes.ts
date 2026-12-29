import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import type { Routes } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { canImportHomes, canImportSeniors, canImportUsers, canImportVolunteers, canPreviewBirthdays } from '../../guards/import-permissions';
import { permissionGuard } from '../../guards/route-perms.guard';
import { AuthService } from '../../services/auth.service';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet, MatButtonModule, TranslatePipe],
  template: `
    <h1>{{ 'DATA_IMPORT.TITLE' | translate }}</h1>
    <nav [attr.aria-label]="'DATA_IMPORT.ENTITIES' | translate">
      @if (showUsers()) {
        <a mat-button routerLink="users" routerLinkActive="active" ariaCurrentWhenActive="page">
          {{ 'DATA_IMPORT.USERS' | translate }}
        </a>
      }
      @if (showHomes()) {
        <a mat-button routerLink="homes" routerLinkActive="active" ariaCurrentWhenActive="page">
          {{ 'DATA_IMPORT.HOMES' | translate }}
        </a>
      }
      @if (showSeniors()) {
        <a mat-button routerLink="seniors" routerLinkActive="active" ariaCurrentWhenActive="page">
          {{ 'DATA_IMPORT.SENIORS' | translate }}
        </a>
      }
      @if (showVolunteers()) {
        <a mat-button routerLink="volunteers" routerLinkActive="active" ariaCurrentWhenActive="page">
          {{ 'DATA_IMPORT.VOLUNTEERS' | translate }}
        </a>
      }
      @if (showBirthdays()) {
        <a mat-button routerLink="birthdays" routerLinkActive="active" ariaCurrentWhenActive="page">
          {{ 'DATA_IMPORT.BIRTHDAYS.TITLE' | translate }}
        </a>
      }
    </nav>
    <router-outlet />
  `,
  styles: [`
    :host { display: block; max-inline-size: 70rem; margin-inline: auto; padding: clamp(.75rem, 2vw, 1.5rem); }
    h1 { margin: 0 0 .5rem; }
    nav { border-block-end: 1px solid var(--mat-sys-outline-variant, #ccc); margin-block-end: 1rem; }
    nav .active { border-block-end: 2px solid currentColor; border-radius: 0; }
  `],
})
class DataImportCenterComponent {
  private readonly auth = inject(AuthService);
  private readonly user = toSignal(this.auth.currentUser$, { initialValue: null });
  protected readonly showUsers = computed(() => canImportUsers(this.auth));
  protected readonly showHomes = computed(() => canImportHomes(this.auth, this.user()));
  protected readonly showSeniors = computed(() => canImportSeniors(this.auth, this.user()));
  protected readonly showVolunteers = computed(() => canImportVolunteers(this.auth, this.user()));
  protected readonly showBirthdays = computed(() => canPreviewBirthdays(this.auth, this.user()));
}

const catalogueImportPage = () => import('./catalogue-import.component').then(module => module.CatalogueImportComponent);

export const dataImportRoutes: Routes = [{
  path: '', component: DataImportCenterComponent,
  children: [
    { path: '', pathMatch: 'full', redirectTo: () => {
      const auth = inject(AuthService);
      if (canImportUsers(auth)) return 'users';
      const user = auth.getCurrentUserSnapshot();
      if (canImportHomes(auth, user)) return 'homes';
      if (canImportSeniors(auth, user)) return 'seniors';
      return canImportVolunteers(auth, user) ? 'volunteers' : 'birthdays';
    } },
    { path: 'users', canMatch: [permissionGuard(canImportUsers)],
      loadComponent: () => import('./users-import.component').then(module => module.UsersImportComponent) },
    { path: 'homes', canMatch: [permissionGuard(auth => canImportHomes(auth, auth.getCurrentUserSnapshot()))],
      data: { importEntity: 'homes' }, loadComponent: catalogueImportPage },
    { path: 'seniors', canMatch: [permissionGuard(auth => canImportSeniors(auth, auth.getCurrentUserSnapshot()))],
      data: { importEntity: 'seniors' }, loadComponent: catalogueImportPage },
    { path: 'volunteers', canMatch: [permissionGuard(auth => canImportVolunteers(auth, auth.getCurrentUserSnapshot()))],
      data: { importEntity: 'volunteers' }, loadComponent: catalogueImportPage },
    { path: 'birthdays', canMatch: [permissionGuard(auth => canPreviewBirthdays(auth, auth.getCurrentUserSnapshot()))],
      loadComponent: () => import('./birthdays-import.component').then(module => module.BirthdaysImportComponent) },
  ],
}];
