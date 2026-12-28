import { Injectable } from '@angular/core';
import { formatDate } from '@angular/common';
import { TranslateService } from '@ngx-translate/core';
import { DEFAULT_LANGUAGE } from '../utils/language-preference';
import { seniorCalendarDay } from '../../../shared/schemas/senior.schema';

export function seniorPickerValue(instant: Date | null): Date | null {
  return instant ? new Date(seniorCalendarDay(instant) + 'T00:00:00') : null;
}

// Material supplies local calendar fields (Date or Moment). Keep the original
// object for an unchanged day so the partial update omits its timestamp entirely.
export function seniorPickerTimestamp(
  value: Date | { toDate(): Date } | null, original: Date | null = null,
): Date | null {
  if (!value) return null;
  const local = value instanceof Date ? value : value.toDate?.();
  if (!local || Number.isNaN(local.getTime())) return null;
  const day = new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()));
  return original && seniorCalendarDay(original) === seniorCalendarDay(day) ? original : day;
}

@Injectable({ providedIn: 'root' })
export class DateUtilsService {
  constructor(private translateService: TranslateService) {}

  transformDate(date: Date | string | null, timezone?: string): string {
    if(date === null) return '';
    const language = this.translateService.getCurrentLang() || DEFAULT_LANGUAGE;
    const locale = language === 'en' ? 'en-US' : 'ru-RU';
    const format = locale === 'en-US' ? 'MM/dd/yyyy' : 'dd.MM.yyyy';
    return formatDate(date, format, locale, timezone);
  }

  transformBirthDate(date: string | null): string {
    if (!date) return '';
    const [year, month, day] = date.split('-');
    const language = this.translateService.getCurrentLang() || DEFAULT_LANGUAGE;
    return language === 'en' ? `${month}/${day}/${year}` : `${day}.${month}.${year}`;
  }

  transformUserStartDate(date: Date | string): string {
    return this.transformDate(date, '+0300');
  }

  transformSeniorDate(date: Date | string | null): string {
    return this.transformBirthDate(date ? seniorCalendarDay(date) : null);
  }
}
