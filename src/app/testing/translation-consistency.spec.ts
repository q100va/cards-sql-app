import { TestBed } from '@angular/core/testing';
import { provideTranslateService, TranslateService, TranslateStore } from '@ngx-translate/core';
import {
  ADDRESS_CATEGORIES, GENDER_FILTERS, ORDER_RECIPIENT_STATUSES,
  ORDER_SOURCES, ORDER_STATUSES, ORDER_STATUS,
} from '../../../shared/constants/orders';
import { MONTHS, OCCASION_TYPES, STATUSES, YEARS } from '../../../shared/constants/occasions';
import { REPORT_TYPES } from '../../../shared/constants/reports';
import { USERS_IMPORT_ISSUE, USERS_IMPORT_PREVIEW_ISSUE } from '../../../shared/schemas/users-import.schema';
import { loadPublicTranslations } from './public-translations.spec-fixtures';

const languages = ['en', 'ru'] as const;

function leaves(value: unknown, path = ''): [string, unknown][] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [[path, value]];
  return Object.entries(value).flatMap(([key, child]) => leaves(child, path ? `${path}.${key}` : key));
}

function interpolationNames(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return [...new Set(Array.from(value.matchAll(/\{\{\s*(\w+)\s*\}\}/g), (match) => match[1]))].sort();
}

describe('public translations', () => {
  let translate: TranslateService;
  let store: TranslateStore;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideTranslateService() });
    translate = await loadPublicTranslations();
    store = TestBed.inject(TranslateStore);
  });

  it('provides the same nonempty keys and interpolation parameters in English and Russian', () => {
    const [english, russian] = languages.map((language) =>
      new Map(leaves(store.getTranslations(language))));
    expect([...english.keys()].sort()).toEqual([...russian.keys()].sort());
    for (const dictionary of [english, russian]) {
      const emptyKeys = [...dictionary].filter(([, value]) => typeof value !== 'string' || !value.trim())
        .map(([key]) => key);
      expect(emptyKeys).toEqual([]);
    }
    const differentParameters = [...english.keys()].filter((key) =>
      interpolationNames(english.get(key)).join() !== interpolationNames(russian.get(key)).join());
    expect(differentParameters).toEqual([]);
  });

  it('translates every supported order and recipient status, source, and order filter value', () => {
    const pendingKey = ORDER_STATUSES[ORDER_STATUS.PENDING].key;
    expect(pendingKey).toBe('ORDER.CARD.STATUS.PENDING');
    expect(translate.instant(pendingKey)).toBe('Pending');
    translate.use('ru');
    expect(translate.instant(pendingKey)).toBe('Ожидает подтверждения');

    const keys = [
      ...Object.values(ORDER_STATUSES).map(({ key }) => key),
      ...Object.values(ORDER_RECIPIENT_STATUSES).map(({ key }) => key),
      ...Object.values(ORDER_SOURCES).map(({ key }) => key),
      ...ADDRESS_CATEGORIES.map(({ optionKey }) => optionKey),
      ...GENDER_FILTERS.map(({ optionKey }) => optionKey),
    ];
    expectKeysInBothDictionaries(keys);
  });

  it('covers dynamic occasion dates, months and statuses, reports, and import preview issue keys', () => {
    const occasionKeys = OCCASION_TYPES.flatMap(({ nameKey, dateKey }) => [
      nameKey,
      ...(dateKey?.endsWith('.') ? YEARS.map((year) => `${dateKey}${year}`) : dateKey ? [dateKey] : []),
    ]);
    const keys = [
      ...occasionKeys,
      ...MONTHS.flatMap(({ nameKey, optionKey }) => [nameKey, optionKey, optionKey.replace('OCCASION.MONTH.', 'REPORTS.MONTHS.').replace('.OPT', '')]),
      ...STATUSES.map(({ nameKey }) => nameKey),
      ...Object.values(REPORT_TYPES).map(({ key }) => key),
      ...['FIRST', 'SECOND', 'THIRD', 'FOURTH'].map((quarter) => `REPORTS.QUARTERS.${quarter}`),
      ...[...Object.values(USERS_IMPORT_ISSUE), ...Object.values(USERS_IMPORT_PREVIEW_ISSUE)]
        .map((code) => `DATA_IMPORT.ISSUE.${code.replaceAll('.', '_')}`),
    ];
    expectKeysInBothDictionaries(keys);
  });

  function expectKeysInBothDictionaries(keys: string[]) {
    for (const language of languages) {
      const dictionary = new Map(leaves(store.getTranslations(language)));
      expect(keys.filter((key) => !dictionary.has(key))).withContext(language).toEqual([]);
    }
  }
});
