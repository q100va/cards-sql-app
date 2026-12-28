import { HttpTestingController } from '@angular/common/http/testing';
import { FormControlName } from '@angular/forms';
import { DateAdapter } from '@angular/material/core';
import { By } from '@angular/platform-browser';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { SeniorDetailsComponent } from './senior-details.component';
import { SeniorsListComponent } from '../seniors-list/seniors-list.component';
import { AuthService } from '../../services/auth.service';
import { provideComponentTesting } from '../../testing/component-test-providers';
import { provideResetLookups, resetActor, resetSenior } from '../../testing/reset.spec-fixtures';
import { updateSeniorDataSchema } from '../../../../shared/schemas/senior.schema';
import { environment } from '../../../environments/environment';

describe('SeniorDetailsComponent persisted spouse reset', () => {
  let fixture: ComponentFixture<SeniorDetailsComponent>;
  let component: SeniorDetailsComponent;
  let http: HttpTestingController;
  const baseUrl = `${environment.apiUrl}/api/seniors`;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SeniorDetailsComponent], providers: [
        ...provideComponentTesting(),
        { provide: AuthService, useValue: { currentUser$: of(resetActor) } satisfies Pick<AuthService, 'currentUser$'> },
      ],
    }).compileComponents();
    provideResetLookups();
    const owner = { ...resetSenior(), spouseId: 11, spouseFullName: 'Former Spouse' };
    fixture = TestBed.createComponent(SeniorDetailsComponent);
    component = fixture.componentInstance;
    const config = new SeniorsListComponent().seniorDialogConfig;
    fixture.componentRef.setInput('data', {
      ...config, operation: 'view-edit', controlsDisable: true, object: owner,
      addressFilterParams: { ...config.addressFilterParams, readonly: true },
      defaultAddressParams: { countryId: 143, regionId: 20, districtId: 30, localityId: 40 },
    } satisfies typeof config);
    fixture.detectChanges();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function saveComment(comment: string, birthday?: { year: number; month: number; day: number }, admission?: Date) {
    component.onEditClick();
    if (admission) component.mainForm.controls['dateOfStart'].setValue(admission);
    if (birthday) {
      const { year, month, day } = birthday;
      component.mainForm.controls['birthDate'].setValue(TestBed.inject(DateAdapter).createDate(year, month - 1, day));
    }
    component.mainForm.controls['comment'].setValue(comment);
    tick();
    expect(component.mainForm.valid).toBeTrue();
    expect(component.IsSaveDisabledSignal()).toBeFalse();
    component.onSaveClick('justSave');
    const check = http.expectOne(`${baseUrl}/check-senior-data/`);
    expect(check.request.body.birthDate).toBe(component.ownerDraft.birthDate);
    check.flush({ data: { duplicatesName: [], duplicatesContact: [] } });
    flushMicrotasks();
    const update = http.expectOne(`${baseUrl}/update-senior`);
    expect(updateSeniorDataSchema.safeParse(update.request.body).success).toBeTrue();
    return update;
  }

  it('omits unchanged historical timestamps and submits only the selected admission day', fakeAsync(() => {
    const dates = {
      dateOfStart: new Date('2026-01-14T21:10:37.456Z'),
      dateOfExit: new Date('2026-01-17T01:03:20.789Z'),
    };
    Object.assign(component.existingOwner!, dates);
    const unchanged = saveComment('preserve');
    expect(unchanged.request.body.changingData.main).toEqual({ comment: 'preserve' });
    unchanged.flush({ data: { ...resetSenior(), ...dates, comment: 'preserve' } });
    tick();
    const changed = saveComment('changed', undefined, new Date(2026, 0, 17));
    expect(changed.request.body.changingData.main).toEqual({
      comment: 'changed', dateOfStart: new Date('2026-01-17T00:00:00Z'),
    });
    changed.flush({ data: { ...resetSenior(), ...dates, dateOfStart: null, comment: 'changed' } });
    tick();
    fixture.detectChanges();
    const legacy = saveComment('unknown');
    expect(legacy.request.body.changingData.main).toEqual({ comment: 'unknown' });
    legacy.flush({ data: { ...resetSenior(), dateOfStart: null, comment: 'unknown' } });
    tick();
  }));

  it('displays the calendar day and preserves it across unrelated saves and picker edits', fakeAsync(() => {
    const input = fixture.debugElement.queryAll(By.directive(FormControlName))
      .find(el => el.injector.get(FormControlName).name === 'birthDate')!.nativeElement as HTMLInputElement;
    expect(input.value).toMatch(/^0?9\/29\/1949$/);
    const unchanged = saveComment('Comment only');
    expect(component.ownerDraft.birthDate).toBe('1949-09-29');
    expect(unchanged.request.body.changingData.main.birthDate).toBeUndefined();
    unchanged.flush({ data: { ...resetSenior(), comment: 'Comment only' } });
    tick();
    fixture.detectChanges();
    expect(input.value).toMatch(/^0?9\/29\/1949$/);

    const changed = saveComment('Picker edit', { year: 1800, month: 9, day: 29 });
    expect(changed.request.body.changingData.main.birthDate).toBe('1800-09-29');
    changed.flush({ data: { ...resetSenior(), birthDate: '1800-09-29', comment: 'Picker edit' } });
    tick();
    fixture.detectChanges();
    expect(input.value).toMatch(/^0?9\/29\/1800$/);
  }));

  it('clears a persisted null spouse and does not restore the previous ID in an unrelated save', fakeAsync(() => {
    expect(component.spouseCtrl.value).toEqual({ id: 11, name: 'Former Spouse' });
    const cleared = { ...resetSenior(), comment: 'First save', spouseId: null, spouseFullName: null };
    saveComment('First save').flush({ data: cleared });
    tick();
    fixture.detectChanges();
    expect(component.existingOwner?.spouseId).toBeNull();
    expect(component.existingOwner?.spouseFullName).toBeNull();
    expect(component.spouseCtrl.value).toBeNull();

    const next = saveComment('Unrelated follow-up');
    expect(component.spouseCtrl.value).toBeNull();
    expect(component.ownerDraft.spouseId).toBeNull();
    expect(next.request.body).toEqual({
      id: cleared.id, changingData: { main: { comment: 'Unrelated follow-up' } },
      restoringData: { names: null }, outdatingData: { names: null }, deletingData: { names: null },
    });
    next.flush({ data: { ...cleared, comment: 'Unrelated follow-up' } });
    tick();
  }));
});
