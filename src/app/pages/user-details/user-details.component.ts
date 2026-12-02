import { Component, inject } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatGridListModule } from '@angular/material/grid-list';
import { MatInputModule } from '@angular/material/input';
import { MatTabsModule } from '@angular/material/tabs';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatButtonModule } from '@angular/material/button';
import { TranslateModule } from '@ngx-translate/core';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { AddressFilterComponent } from '../../shared/address-filter/address-filter.component';
import { OutdatedItemMenuComponent } from '../../shared/dialogs/details-dialogs/details-dialog/outdated-item-menu/outdated-item-menu.component';
import { AdvancedDetailsComponent } from '../../shared/dialogs/details-dialogs/advanced-details/advanced-details.component';
import { AutocompleteRowComponent } from '../../shared/dialogs/autocomplete-row/autocomplete-row.component';
import { MatDatepickerModule } from '@angular/material/datepicker';
import {
  OutdatedFullName,
  OutdatedUserName,
} from '../../interfaces/advanced-model';
import { ContactUrlPipe } from '../../utils/contact-url.pipe';
import { Router } from '@angular/router';
import { MatDialogRef } from '@angular/material/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { UserMainService, UserService } from '../../services/user.service';
import { of } from 'rxjs';
import { ADMINISTRATOR_ROLE_NAME } from '../../../../shared/constants/administration';
import { RoleShort } from '../../../../shared/schemas/role.schema';
@Component({
  selector: 'app-user-details',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatGridListModule,
    MatInputModule,
    MatTabsModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatIconModule,
    MatMenuModule,
    MatButtonModule,
    AddressFilterComponent,
    OutdatedItemMenuComponent,
    TranslateModule,
    ContactUrlPipe,
    MatAutocompleteModule,
    AutocompleteRowComponent,
    MatDatepickerModule,
  ],
  templateUrl:
    '../../shared/dialogs/details-dialogs/advanced-details/owner-details.component.html',
  styleUrl:
    '../../shared/dialogs/details-dialogs/advanced-details/owner-details.component.css',
})
export class UserDetailsComponent extends AdvancedDetailsComponent<'user'> {
  private readonly profileRouter = inject(Router);
  private readonly ownerDialog = inject(MatDialogRef, { optional: true });
  private resetDialogOpen = false;
  override userService = inject(UserService) as UserMainService;
  override ngOnInit(): void {
    super.ngOnInit();
    this.mainProps = [
      'firstName',
      'patronymic',
      'lastName',
      'userName',
      'roleId',
      'comment',
      'isRestricted',
      'causeOfRestriction',
      'dateOfRestriction',
    ];
    this.hasOutdatedNames.set(this.outdatedDataDraft.names.length > 0);
    this.hasOutdatedUserNames.set(this.outdatedDataDraft.userNames.length > 0);
  }

  override setEmptyOutdatedDataDraft() {
    this.outdatedDataDraft = {
      addresses: [],
      names: [],
      userNames: [],
      contacts: {},
    };
  }
  override setRestoringDataDraft() {
    this.restoringDataDraft = {
      addresses: null,
      names: null,
      userNames: null,
      contacts: null,
    };
  }
  override setDeletingDataDraft() {
    this.deletingDataDraft = {
      addresses: null,
      names: null,
      userNames: null,
      contacts: null,
    };
  }
  override setChangingData() {
    this.changingData = {
      main: null,
      contacts: null,
      address: null,
    };
  }
  override setOutdatingData() {
    this.outdatingData = {
      address: null,
      names: null,
      userName: null,
      contacts: null,
    };
  }
  override canSelectRole(role: RoleShort): boolean {
    const owner = this.existingOwner;
    return this.data().operation === 'create' || role.id === owner?.roleId ||
      (owner?.id !== this.auth.getCurrentUserSnapshot()?.id && role.name !== ADMINISTRATOR_ROLE_NAME &&
        !this.roles.find(item => item.id === owner?.roleId)?.passwordResetProtected);
  }

  override get canChangeRestriction(): boolean {
    const roleId = this.mainForm.controls['roleId']?.value;
    if (this.existingOwner?.roleName === ADMINISTRATOR_ROLE_NAME ||
        this.roles.some(role => role.id === roleId && role.name === ADMINISTRATOR_ROLE_NAME)) return false;
    return this.auth.has(this.existingOwner?.isRestricted ? 'UNBLOCK_USER' : 'BLOCK_USER');
  }

  override get passwordAction(): string | null {
    const owner = this.existingOwner;
    const user = this.auth.getCurrentUserSnapshot();

    if (!owner || !user || user.mustChangePassword) return null;
    if (owner.id === user.id) return 'PASSWORD_UI.PROFILE';

    const role = this.roles.find((r) => r.id === owner.roleId);

    return this.data().operation === 'view-edit' &&
      this.isEditModeSignal() &&
      this.auth.has('CHANGE_USER_PASSWORD') && owner.roleName !== ADMINISTRATOR_ROLE_NAME &&
      role?.passwordResetProtected === false
      ? 'PASSWORD_UI.RESET'
      : null;
  }

  override async onChangePasswordClick() {
    const owner = this.existingOwner;
    const action = this.passwordAction;
    if (!owner || !action || this.resetDialogOpen) return;
    if (action === 'PASSWORD_UI.PROFILE') {
      this.ownerDialog?.close();
      void this.profileRouter.navigate(['/my-profile']);
      return;
    }
    this.resetDialogOpen = true;
    const generation = this.auth.getAuthGeneration();
    let destroyed = false;
    const stopWatchingLoad = this.destroyRef.onDestroy(() => {
      destroyed = true;
    });
    try {
      const { ResetPasswordDialogComponent } =
        await import('./reset-password-dialog/reset-password-dialog.component');
      if (
        destroyed ||
        generation !== this.auth.getAuthGeneration() ||
        this.existingOwner?.id !== owner.id ||
        this.passwordAction !== action
      ) {
        this.resetDialogOpen = false;
        return;
      }
      const dialog = this.dialog.open(ResetPasswordDialogComponent, {
        width: '32rem',
        maxWidth: 'calc(100vw - 2rem)',
        autoFocus: 'dialog',
        data: { userId: owner.id, userName: owner.userName },
      });
      const closeOnDestroy = this.destroyRef.onDestroy(() => dialog.close());
      dialog
        .afterClosed()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          closeOnDestroy();
          this.resetDialogOpen = false;
        });
    } catch {
      this.resetDialogOpen = false;
      if (!destroyed) this.msgWrapper.error('ERRORS.UNKNOWN');
    } finally {
      if (!destroyed) stopWatchingLoad();
    }
  }

  override checkUserName(intent = this.saveIntent) {
    if (!this.isCurrentSaveIntent(intent)) return;
    const userDraft = this.ownerDraft;
    this.userService
      .checkUserName(userDraft.userName ?? '', this.ownerDraft.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (!this.isCurrentSaveIntent(intent)) return;
          if (!res.data) this.checkDuplicates(intent);
          else this.emitShowSpinner(false);
        },
        error: (err) => {
          if (!this.isCurrentSaveIntent(intent)) return;
          this.emitShowSpinner(false);
          this.msgWrapper.handle(err, {
            source: 'CreateUserDialog',
            stage: 'checkUserName',
            kind: 'user',
            object: this.ownerDraft,
          });
          return of(null);
        },
      });
  }

  override onRestoreOutdatedUserName(data: OutdatedUserName) {
    if ((this.restoringDataDraft['userNames'] ?? []).length > 0) {
      const restoredValue = this.existingOwner!.outdatedData['userNames'].find(
        (item: OutdatedUserName) =>
          item.id === this.restoringDataDraft['userNames']![0],
      );
      if (restoredValue)
        this.outdatedDataDraft['userNames'].push(restoredValue);
      this.restoringDataDraft['userNames'] = [];
    }
    this.restoringDataDraft['userNames'] = [data.id];
    this.mainForm.controls['userName'].setValue(data.userName);
    this.deleteFromOutdatedDataDraft('userNames', data.id);

    this.onChangeValidation();
  }

  override getRowSpanForUserNames(): number {
    return this.outdatedDataDraft.userNames.length;
  }

  override get outdatedNames(): OutdatedFullName[] {
    const data = this.outdatedDataDraft;
    const list = data?.names;
    return Array.isArray(list) ? list : [];
  }

  override get outdatedUserNames(): OutdatedUserName[] {
    const data = this.outdatedDataDraft;
    const list = data?.userNames;
    return Array.isArray(list) ? list : [];
  }

  override hasRole(): boolean {
    return true;
  }
  override setHasOutdatedUserNames() {
    this.hasOutdatedUserNames.set(this.outdatedDataDraft.userNames.length > 0);
  }
  override setHasOutdatedNames() {
    this.hasOutdatedNames.set(this.outdatedDataDraft.names.length > 0);
  }
}
