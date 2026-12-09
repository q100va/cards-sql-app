import { Injectable } from '@angular/core';
import { formatDate } from '@angular/common';
import { TranslateService } from '@ngx-translate/core';
import { DEFAULT_LANGUAGE } from '../utils/language-preference';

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

  transformUserStartDate(date: Date | string): string {
    return this.transformDate(date, '+0300');
  }
}
