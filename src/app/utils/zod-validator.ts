import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { ZodType } from 'zod';

export function zodValidator<T>(schema: ZodType<T>): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = control.value;
    const result = schema.safeParse(value);
    if (!result.success) {
      const message = result.error.issues[0]?.message;
      const key = message && /^[A-Z_]+(?:\.[A-Z0-9_]+)+$/.test(message)
        ? message
        : 'FORM_VALIDATION.INVALID_VALUE';
      return { zodError: key };
    }
    return null;
  };
}
