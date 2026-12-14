import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import type { Routes } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { canImportHomes, canImportUsers } from '../../guards/import-permissions';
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
}

export const dataImportRoutes: Routes = [{
  path: '', component: DataImportCenterComponent,
  children: [
    { path: '', pathMatch: 'full', redirectTo: () => canImportUsers(inject(AuthService)) ? 'users' : 'homes' },
    { path: 'users', canMatch: [permissionGuard(canImportUsers)],
      loadComponent: () => import('./users-import.component').then(module => module.UsersImportComponent) },
    { path: 'homes', canMatch: [permissionGuard(auth => canImportHomes(auth, auth.getCurrentUserSnapshot()))],
      loadComponent: () => import('./homes-import.component').then(module => module.HomesImportComponent) },
  ],
}];
