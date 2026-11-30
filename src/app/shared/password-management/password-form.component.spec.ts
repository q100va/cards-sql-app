import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { PasswordChangeService } from './password-change.service';
import { PasswordFormComponent } from './password-form.component';

describe('PasswordFormComponent', () => {
  let fixture: ComponentFixture<PasswordFormComponent>;
  let result: Subject<void>;
  let sessionChanged: Subject<void>;
  let currentUser: BehaviorSubject<{ id: number }>;
  let change: jasmine.Spy;
  let complete: jasmine.Spy;

  function input(name: string, value: string) {
    const element: HTMLInputElement = fixture.nativeElement.querySelector('#password-' + name);
    element.value = value;
    element.dispatchEvent(new Event('input'));
    return element;
  }
  function submit() {
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }
  function submitButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('button[type=submit]');
  }
  function fill(next = ' SyntheticNext123 ', confirmation = 'SyntheticNext123') {
    input('currentPassword', ' Synthetic original ');
    input('newPassword', next);
    input('confirmation', confirmation);
  }

  beforeEach(() => {
    result = new Subject();
    sessionChanged = new Subject();
    currentUser = new BehaviorSubject({ id: 1 });
    change = jasmine.createSpy().and.returnValue(result);
    complete = jasmine.createSpy().and.returnValue(true);
    TestBed.configureTestingModule({
      imports: [PasswordFormComponent],
      providers: [
        provideNoopAnimations(),
        provideTranslateService(),
        { provide: PasswordChangeService, useValue: { change } },
        { provide: AuthService, useValue: {
          sessionChanged$: sessionChanged, currentUser$: currentUser, getAuthGeneration: () => 4, completePasswordChange: complete,
        } },
      ],
    });
    fixture = TestBed.createComponent(PasswordFormComponent);
    fixture.detectChanges();
  });

  it('shows required and policy errors and rejects a different effective confirmation', () => {
    submit();
    expect(fixture.nativeElement.querySelectorAll('mat-error').length).toBe(3);
    for (const value of ['short1', 'abcdefgh', '12345678', 'A1' + 'x'.repeat(255)]) {
      fill(value, value);
      submit();
    }
    fill('SyntheticNext123', 'Different123');
    submit();
    expect(fixture.nativeElement.textContent).toContain('PASSWORD_UI.MISMATCH');
    expect(change).not.toHaveBeenCalled();
  });

  for (const allowCancel of [false, true]) {
    it(`gates submission on valid input and pending state (voluntary: ${allowCancel})`, () => {
      fixture.componentRef.setInput('allowCancel', allowCancel);
      fixture.detectChanges();
      expect(submitButton().disabled).toBeTrue();
      fill('short1', 'short1');
      fixture.detectChanges();
      expect(submitButton().disabled).toBeTrue();
      fill('SyntheticNext123', 'Different123');
      fixture.detectChanges();
      expect(submitButton().disabled).toBeTrue();
      fill();
      input('currentPassword', 'x'.repeat(257));
      fixture.detectChanges();
      expect(submitButton().disabled).toBeTrue();
      fill();
      fixture.detectChanges();
      expect(submitButton().disabled).toBeFalse();
      submitButton().click();
      fixture.detectChanges();
      expect(submitButton().disabled).toBeTrue();
      submit();
      expect(change).toHaveBeenCalledTimes(1);
    });
  }

  it('shows field-specific visibility controls and keeps Cancel exclusive to the voluntary form', () => {
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('[data-cy=cancel-password-change]')).toBeNull();
    fixture.componentRef.setInput('allowCancel', true);
    fixture.detectChanges();
    const current = input('currentPassword', ' Synthetic original ');
    const toggle = host.querySelector<HTMLButtonElement>('button[aria-controls=password-currentPassword]')!;
    expect(toggle.getAttribute('aria-label')).toContain('PASSWORD_UI.SHOW_FIELD');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(current.type).toBe('text');
    expect(host.querySelector<HTMLInputElement>('#password-newPassword')?.type).toBe('password');
    const cancelled = jasmine.createSpy();
    fixture.componentInstance.cancelled.subscribe(cancelled);
    host.querySelector<HTMLButtonElement>('[data-cy=cancel-password-change]')!.click();
    fixture.detectChanges();
    expect(current.value).toBe('');
    expect(current.type).toBe('password');
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(change).not.toHaveBeenCalled();
  });

  it('preserves exact current input, accepts normalized confirmation and clears all credentials on success', () => {
    fill();
    submit();
    submit();
    expect(change).toHaveBeenCalledOnceWith(' Synthetic original ', ' SyntheticNext123 ');
    expect(fixture.nativeElement.querySelector('#password-currentPassword').autocomplete).toBe('current-password');
    expect(fixture.nativeElement.querySelector('#password-newPassword').autocomplete).toBe('new-password');
    result.next();
    fixture.detectChanges();
    expect(complete).toHaveBeenCalledOnceWith(4);
    expect([...fixture.nativeElement.querySelectorAll('input')].every((field: HTMLInputElement) => field.value === '')).toBeTrue();
  });

  it('keeps a rejected session active and shows retry information without completing it', () => {
    for (const code of ['ERRORS.USER.CURRENT_PASSWORD_INVALID', 'ERRORS.USER.PASSWORD_UNCHANGED']) {
      result = new Subject();
      change.and.returnValue(result);
      fill();
      submit();
      result.error(new HttpErrorResponse({ status: 422, error: { code } }));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain(code);
    }
    result = new Subject();
    change.and.returnValue(result);
    submit();
    result.error(new HttpErrorResponse({ status: 429, headers: new HttpHeaders({ 'Retry-After': '20' }) }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('PASSWORD_UI.RETRY_AFTER');
    expect(complete).not.toHaveBeenCalled();
  });

  it('ignores a late result after generation invalidation and blocks replay after an ambiguous result', () => {
    fill();
    submit();
    sessionChanged.next();
    result.next();
    expect(complete).not.toHaveBeenCalled();
    result = new Subject();
    change.and.returnValue(result);
    fill();
    submit();
    result.error(new HttpErrorResponse({ status: 0 }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('PASSWORD_UI.CHANGE_UNCERTAIN');
    fill();
    submit();
    expect(submitButton().disabled).toBeTrue();
    expect(change).toHaveBeenCalledTimes(2);
  });

  it('discards a pending result when recovery identifies a different account', () => {
    fill();
    submit();
    currentUser.next({ id: 2 });
    result.next();
    expect(complete).not.toHaveBeenCalled();
    expect([...fixture.nativeElement.querySelectorAll('input')].every((field: HTMLInputElement) => field.value === '')).toBeTrue();
  });
});
