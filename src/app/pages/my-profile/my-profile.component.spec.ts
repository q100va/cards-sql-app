import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { PasswordChangeService } from '../../shared/password-management/password-change.service';
import { MyProfileComponent } from './my-profile.component';

function createProfile() {
  TestBed.configureTestingModule({
    imports: [MyProfileComponent],
    providers: [
      provideNoopAnimations(),
      provideTranslateService(),
      { provide: AuthService, useValue: {
        sessionChanged$: of(),
        getAuthGeneration: () => 1,
        currentUser$: of({ userName: 'synthetic-profile', firstName: 'First', lastName: 'Last', roleName: 'Reader' }),
      } },
      { provide: PasswordChangeService, useValue: {
        change: () => throwError(() => new HttpErrorResponse({
          status: 422, error: { code: 'ERRORS.USER.CURRENT_PASSWORD_INVALID' },
        })),
      } },
    ],
  });
  const fixture = TestBed.createComponent(MyProfileComponent);
  fixture.detectChanges();
  return fixture;
}

it('clears rejected credentials on Cancel, restores DOM focus and reopens cleanly', async () => {
  const fixture = createProfile();
  const host: HTMLElement = fixture.nativeElement;
  const open = () => host.querySelector<HTMLButtonElement>('[data-cy=profile-change-password]')!;
  expect([...host.querySelectorAll('dd')].map(node => node.textContent?.trim())).toEqual(['synthetic-profile', 'First Last', 'Reader']);
  open().click();
  fixture.detectChanges();
  const inputs = () => [...host.querySelectorAll<HTMLInputElement>('[data-cy=password-change-form] input')];
  for (const field of inputs()) {
    field.value = 'Synthetic123';
    field.dispatchEvent(new Event('input'));
  }
  fixture.detectChanges();
  host.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
  host.querySelector<HTMLButtonElement>('button[aria-controls=password-currentPassword]')!.click();
  fixture.detectChanges();
  expect(host.querySelector('[role=alert]')?.textContent).toContain('CURRENT_PASSWORD_INVALID');
  const previousInputs = inputs();
  host.querySelector<HTMLElement>('[data-cy=cancel-password-change]')!.click();
  fixture.detectChanges();
  await fixture.whenStable();
  expect(host.querySelector('[data-cy=password-change-form]')).toBeNull();
  expect(document.activeElement).toBe(open());
  expect(previousInputs.every(field => field.value === '')).toBeTrue();
  open().click();
  fixture.detectChanges();
  expect(inputs().length).toBe(3);
  expect(inputs().every(field => field.value === '' && field.type === 'password')).toBeTrue();
  expect(host.querySelector('mat-error, [role=alert]')).toBeNull();
});

it('cancels focus restoration when the profile is destroyed before rendering', async () => {
  const fixture = createProfile();
  const host: HTMLElement = fixture.nativeElement;
  host.querySelector<HTMLButtonElement>('[data-cy=profile-change-password]')!.click();
  fixture.detectChanges();
  host.querySelector<HTMLButtonElement>('[data-cy=cancel-password-change]')!.click();
  const focus = spyOn(HTMLElement.prototype, 'focus').and.callThrough();
  fixture.destroy();
  await fixture.whenStable();
  expect(focus).not.toHaveBeenCalled();
});
