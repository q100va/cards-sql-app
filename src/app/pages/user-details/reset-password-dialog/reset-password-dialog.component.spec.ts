import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTranslateService } from '@ngx-translate/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { AuthService } from '../../../services/auth.service';
import { UserService } from '../../../services/user.service';
import { ResetPasswordDialogComponent } from './reset-password-dialog.component';

describe('ResetPasswordDialogComponent', () => {
  const temporary = 'SyntheticTemporaryPwd123';
  let fixture: ComponentFixture<ResetPasswordDialogComponent>;
  let result: Subject<string>;
  let closed: Subject<void>;
  let generationChanged: Subject<void>;
  let reset: jasmine.Spy;
  let close: jasmine.Spy;
  let allowed: boolean;
  let target: { userId: number; userName: string };
  const node = (selector: string): HTMLElement => fixture.nativeElement.querySelector(selector);
  const click = (selector: string) => { node(selector).click(); fixture.detectChanges(); };
  const confirm = '[data-cy=confirm-password-reset]';
  const secret = '[data-cy=temporary-password]';

  beforeEach(() => {
    result = new Subject();
    closed = new Subject();
    generationChanged = new Subject();
    reset = jasmine.createSpy().and.returnValue(result);
    close = jasmine.createSpy().and.callFake(() => closed.next());
    allowed = true;
    target = { userId: 2, userName: 'synthetic-target' };
    const actor = { id: 1, mustChangePassword: false };
    TestBed.configureTestingModule({
      imports: [ResetPasswordDialogComponent],
      providers: [
        provideTranslateService(),
        { provide: MAT_DIALOG_DATA, useValue: target },
        { provide: MatDialogRef, useValue: { close, beforeClosed: () => closed } },
        { provide: UserService, useValue: { resetPassword: reset } },
        { provide: AuthService, useValue: {
          sessionChanged$: generationChanged, currentUser$: new BehaviorSubject(actor),
          getCurrentUserSnapshot: () => actor, getAuthGeneration: () => 1, has: () => allowed,
        } },
      ],
    });
    fixture = TestBed.createComponent(ResetPasswordDialogComponent);
    fixture.detectChanges();
  });

  it('requires confirmation, prevents duplicates, masks the credential and copies only on explicit request', async () => {
    expect(node('[data-cy=reset-password-dialog]').textContent).toContain('PASSWORD_UI.RESET_WARNING');
    expect(reset).not.toHaveBeenCalled();
    const write = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    const store = spyOn(Storage.prototype, 'setItem');
    click(confirm);
    click(confirm);
    expect(reset).toHaveBeenCalledOnceWith(2);
    result.next(temporary);
    fixture.detectChanges();
    expect(node(secret).textContent).not.toContain(temporary);
    expect(write).not.toHaveBeenCalled();
    click('[data-cy=reveal-temporary-password]');
    expect(node(secret).textContent).toContain(temporary);
    click('[data-cy=copy-temporary-password]');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(write).toHaveBeenCalledOnceWith(temporary);
    expect(node('[role=status]').textContent).toContain('PASSWORD_UI.COPIED');
    generationChanged.next();
    fixture.detectChanges();
    expect(close).toHaveBeenCalled();
    expect(node(secret)).toBeNull();
    expect(store).not.toHaveBeenCalled();
  });

  it('cancels before confirmation without issuing a reset', () => {
    click('mat-dialog-actions button');
    expect(reset).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it('discards responses after closing a pending dialog', () => {
    click(confirm);
    click('mat-dialog-actions button');
    result.next(temporary);
    fixture.detectChanges();
    expect(close).toHaveBeenCalled();
    expect(node(secret)).toBeNull();
  });

  it('releases the pending subscription on destruction', () => {
    click(confirm);
    expect(result.observed).toBeTrue();
    fixture.destroy();
    expect(result.observed).toBeFalse();
    result.next(temporary);
  });

  it('shows a localized copy failure while retaining the masked value', async () => {
    spyOn(navigator.clipboard, 'writeText').and.rejectWith(new Error('Clipboard denied'));
    click(confirm);
    result.next(temporary);
    fixture.detectChanges();
    click('[data-cy=copy-temporary-password]');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(node('[role=status]').textContent).toContain('PASSWORD_UI.COPY_FAILED');
    expect(node(secret).textContent).not.toContain(temporary);
  });

  it('blocks self-reset and missing permission and handles the server protected-target decision', () => {
    target.userId = 1;
    click(confirm);
    expect(node('[role=alert]').textContent).toContain('ERRORS.USER.PASSWORD_RESET_SELF');
    target.userId = 2;
    allowed = false;
    click(confirm);
    expect(node('[role=alert]').textContent).toContain('ERRORS.FORBIDDEN');
    expect(reset).not.toHaveBeenCalled();
    allowed = true;
    click(confirm);
    result.error(new HttpErrorResponse({ status: 403, error: { code: 'ERRORS.USER.PASSWORD_RESET_PROTECTED' } }));
    fixture.detectChanges();
    expect(node('[role=alert]').textContent).toContain('ERRORS.USER.PASSWORD_RESET_PROTECTED');
    expect(node(secret)).toBeNull();
  });
});
