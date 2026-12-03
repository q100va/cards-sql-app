import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import type { Routes } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet, MatButtonModule, TranslatePipe],
  template: `
    <h1>{{ 'DATA_IMPORT.TITLE' | translate }}</h1>
    <nav [attr.aria-label]="'DATA_IMPORT.ENTITIES' | translate">
      <a mat-button routerLink="users" routerLinkActive="active" ariaCurrentWhenActive="page">
        {{ 'DATA_IMPORT.USERS' | translate }}
      </a>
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
class DataImportCenterComponent {}

export const dataImportRoutes: Routes = [{
  path: '', component: DataImportCenterComponent,
  children: [
    { path: '', pathMatch: 'full', redirectTo: 'users' },
    { path: 'users', loadComponent: () => import('./users-import.component').then(module => module.UsersImportComponent) },
  ],
}];
