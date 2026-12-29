import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { BehaviorSubject } from 'rxjs';
import { birthdayOperations } from '../../../../shared/schemas/birthdays-import.schema';
import { environment } from '../../../environments/environment';
import { canPreviewBirthdays } from '../../guards/import-permissions';
import { AuthService } from '../../services/auth.service';
import { isPrivateImportRequest } from '../../utils/http-diagnostics';
import { BirthdaysImportComponent } from './birthdays-import.component';

describe('Historical birthday preview', () => {
  const actor = { id: 1, userName: 'admin', firstName: 'Test', lastName: 'Actor', roleId: 1,
    roleName: 'Administrator', mustChangePassword: false };
  const currentUser$ = new BehaviorSubject(actor);
  const auth = { currentUser$, has: (name: string) => birthdayOperations.includes(name) } as unknown as AuthService;
  beforeEach(() => {
    currentUser$.next(actor);
    TestBed.configureTestingModule({
      imports: [BirthdaysImportComponent, NoopAnimationsModule],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideTranslateService(), { provide: AuthService, useValue: auth }],
    });
  });

  it('requires two files and sends one private preview, shows keyed issues and clears on actor change', async () => {
    const fixture = TestBed.createComponent(BirthdaysImportComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const button = root.querySelector<HTMLButtonElement>('[data-cy="birthdays-preview"]')!;
    const inputs = root.querySelectorAll<HTMLInputElement>('input[type=file]');
    expect(inputs.length).toBe(2);
    inputs.forEach((input, i) => {
      expect(button.disabled).toBeTrue();
      const files = new DataTransfer();
      files.items.add(new File(['{"number":' + i + '}'], 'example.json'));
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    });
    expect(button.disabled).toBeFalse();
    button.click();
    fixture.detectChanges();
    expect(button.disabled).toBeTrue();
    const req = http.expectOne(r => r.url === environment.apiUrl + '/api/birthdays/import/preview');
    expect(req.request.method).toBe('POST');
    expect(isPrivateImportRequest(req.request)).toBeTrue();
    expect(JSON.parse(await req.request.body.text())).toEqual({ recipientsFile: { number: 0 }, ordersFile: { number: 1 } });
    req.flush({ data: { ready: false, classification: 'conflict', databaseChecked: false,
      counts: { recipients: 1, orders: 1, links: 1, eligiblePluses: 0, existingRecipients: 0, existingOrders: 0,
        sources: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 1 } },
      pagination: { offset: 0, limit: 25, total: 1 }, issues: [{ code: 'plus', recipientKey: 'r1', stored: 1, calculated: 0 }] } });
    fixture.detectChanges();
    expect(root.querySelector('[role=status]')?.textContent).toContain('BLOCKED');
    expect(root.querySelector('li')?.textContent).toContain('r1');
    expect(root.querySelectorAll('.receipt dd').length).toBe(8);
    currentUser$.next({ ...actor, id: 2 });
    fixture.detectChanges();
    expect(root.querySelector('li')).toBeNull();
    expect(button.disabled).toBeTrue();
    http.verify();
  });

  it('requires a current Administrator with every grant', () => {
    expect(canPreviewBirthdays(auth, actor)).toBeTrue();
    expect(canPreviewBirthdays(auth, { ...actor, roleName: 'Other' })).toBeFalse();
    expect(canPreviewBirthdays(auth, { ...actor, mustChangePassword: true })).toBeFalse();
    for (const denied of birthdayOperations) {
      expect(canPreviewBirthdays({ has: name => name !== denied } as AuthService, actor)).toBeFalse();
    }
  });
});
