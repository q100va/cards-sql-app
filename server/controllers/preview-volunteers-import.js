import { inspectHomesImportJson } from '../../shared/dist/import/homes-import-json.js';
import { defaultVolunteersImportLimits, preparedVolunteerSchema, volunteersImportPayloadSchema }
  from '../../shared/dist/schemas/volunteers-import.schema.js';
import { volunteersImportIssuePageSize, volunteersImportMaxJsonDepth }
  from '../../shared/dist/schemas/volunteers-import-preview.schema.js';
import sequelize from '../database.js';
import { confirmationContext, issueConfirmation } from '../import/confirmation.js';
import { reviewVolunteersImport } from '../import/review-volunteers-import.js';
import { volunteersImportAccess } from '../import/volunteers-access.js';

const messages = {
  'VOLUNTEERS_IMPORT.FEDERAL_CITY_REGION_ONLY': ['The locality denotes the federal city already selected as the region. The region will be retained.', 'Населённый пункт обозначает уже выбранный регион — город федерального значения. Будет сохранён регион.'],
  'IMPORT.INVALID_JSON': ['The upload is not valid JSON.', 'Файл содержит некорректный JSON.'],
  'IMPORT.INVALID_ROOT': ['The upload must contain a nonempty array of prepared volunteers.', 'Файл должен содержать непустой массив подготовленных записей волонтёров.'],
  'IMPORT.NESTING_LIMIT': ['The JSON exceeds the nesting limit.', 'Превышена допустимая глубина вложенности JSON.'],
  'IMPORT.DUPLICATE_KEY': ['A JSON field is repeated.', 'В JSON повторяется поле.'],
  'IMPORT.RECORD_LIMIT': ['The upload contains more than 5,000 records.', 'В файле более 5 000 записей.'],
  'IMPORT.INVALID_ROW': ['A value does not match the prepared volunteer format.', 'Значение не соответствует формату подготовленной записи волонтёра.'],
  'VOLUNTEERS_IMPORT.NORMALIZATION_REQUIRED': ['Format this value before uploading it.', 'Приведите значение к нужному формату перед загрузкой.'],
  'VOLUNTEERS_IMPORT.INCONSISTENT_RESTRICTION': ['The restriction fields do not match the restriction status.', 'Поля ограничения не соответствуют статусу волонтёра.'],
  'VOLUNTEERS_IMPORT.RESTRICTION_BEFORE_START': ['The restriction date precedes the start date.', 'Дата ограничения раньше даты начала.'],
  'VOLUNTEERS_IMPORT.MISSING_RETAINED_ROW': ['The merged row list must include the retained source row.', 'Укажите сохранённую строку в списке объединённых строк.'],
  'VOLUNTEERS_IMPORT.DUPLICATE_SOURCE_ROW': ['A source row number is repeated.', 'Номер строки источника повторяется.'],
  'VOLUNTEERS_IMPORT.OVERLAPPING_SOURCE_ROWS': ['A source row belongs to more than one prepared record.', 'Строка источника относится к нескольким подготовленным записям.'],
  'VOLUNTEERS_IMPORT.DUPLICATE_CONTACT': ['A contact is repeated in the upload.', 'Контакт повторяется в файле.'],
  'VOLUNTEERS_IMPORT.DUPLICATE_INSTITUTE': ['An institute is repeated for this volunteer.', 'Организация повторяется у этого волонтёра.'],
  'VOLUNTEERS_IMPORT.DUPLICATE_USERNAME': ['A username is repeated within this relation.', 'Имя пользователя повторяется в списке для этой связи.'],
  'VOLUNTEERS_IMPORT.COORDINATOR_REQUIRED': ['At least one coordinator is required.', 'Укажите хотя бы одного координатора.'],
  'VOLUNTEERS_IMPORT.USER_NOT_FOUND': ['No user matches the username.', 'Пользователь с таким именем не найден.'],
  'VOLUNTEERS_IMPORT.USER_AMBIGUOUS': ['More than one user matches the username.', 'Найдено несколько пользователей с таким именем.'],
  'VOLUNTEERS_IMPORT.USER_RESTRICTED': ['The matched user is restricted. The link is retained in the plan.', 'У найденного пользователя есть ограничения. Связь сохранена в плане импорта.'],
  'VOLUNTEERS_IMPORT.GEOGRAPHY_PARENT_REQUIRED': ['Supply the parent reference for this part of the address.', 'Укажите вышестоящее географическое название для этой части адреса.'],
  'VOLUNTEERS_IMPORT.GEOGRAPHY_NOT_FOUND': ['No reference matches this address level in the supplied hierarchy.', 'В указанной иерархии географическое название не найдено.'],
  'VOLUNTEERS_IMPORT.GEOGRAPHY_AMBIGUOUS': ['Several references match this address level.', 'Найдено несколько подходящих географических названий.'],
  'VOLUNTEERS_IMPORT.GEOGRAPHY_COUNTRY_MISMATCH': ['The country name and ID refer to different entries.', 'Название и идентификатор страны относятся к разным записям.'],
  'VOLUNTEERS_IMPORT.GEOGRAPHY_RESTRICTED': ['The matched geographic reference is restricted.', 'Для найденного географического названия установлено ограничение.'],
  'VOLUNTEERS_IMPORT.MANUAL_GEOGRAPHY': ['This record still has geography for manual review.', 'В записи остались географические сведения для ручной проверки.'],
  'VOLUNTEERS_IMPORT.CONTACT_CONFLICT': ['This contact already exists in the volunteer catalogue.', 'Такой контакт уже есть в каталоге волонтёров.'],
  'VOLUNTEERS_IMPORT.DUPLICATE_NAME': ['This name matches another record. Review the possible duplicate.', 'Имя совпадает с другой записью. Проверьте возможный дубль.'],
};
const fields = new Set(Object.keys(preparedVolunteerSchema.shape));
const problem = (code, details = {}) => ({ code, severity: 'error', ...details });

function parseSource(source) {
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    return { totalRecords: null, issues: [problem('IMPORT.INVALID_JSON')] };
  }
  const totalRecords = Array.isArray(input) ? input.length : null;
  const malformed = inspectHomesImportJson(text, volunteersImportMaxJsonDepth);
  if (malformed) return { totalRecords, issues: [problem(malformed)] };
  if (!totalRecords) return { totalRecords, issues: [problem('IMPORT.INVALID_ROOT')] };
  if (totalRecords > defaultVolunteersImportLimits.maxRecords) return { totalRecords, issues: [problem('IMPORT.RECORD_LIMIT')] };

  const result = volunteersImportPayloadSchema.safeParse(input);
  if (result.success) return { totalRecords, volunteers: result.data, issues: [] };
  const issues = result.error.issues.map(({ path, message }) => {
    const [index, field, position] = path;
    const sourceRow = input[index]?.sourceRow;
    return problem(Object.hasOwn(messages, message) ? message : 'IMPORT.INVALID_ROW', {
      ...(Number.isInteger(index) && { row: index + 1 }),
      ...(Number.isSafeInteger(sourceRow) && sourceRow > 0 && { sourceRow }),
      ...(fields.has(field) && { field }),
      ...(Number.isInteger(position) && { item: position + 1 }),
    });
  });
  return { totalRecords, issues };
}

export async function planVolunteersImport(source, binding, administratorRoleId, transaction, reviewTime = Date.now()) {
  const parsed = parseSource(source);
  const review = parsed.volunteers ?
    await reviewVolunteersImport(parsed.volunteers, binding, administratorRoleId, transaction, reviewTime) : null;
  return { parsed, review };
}

export function previewVolunteersImport(source, actor, binding, issueOffset, language) {
  return volunteersImportAccess.read(actor, async (administratorRoleId, transaction) => {
    volunteersImportAccess.assertEnabled();
    const { parsed, review } = await planVolunteersImport(source, binding, administratorRoleId, transaction);
    const issues = review?.issues ?? parsed.issues;
    issues.sort((left, right) =>
      Number(left.severity !== 'error') - Number(right.severity !== 'error') || (left.row ?? 0) - (right.row ?? 0));
    const blockingIssues = issues.filter(issue => issue.severity === 'error').length;
    const eligibleForConfirmation = Boolean(review?.reviewedState);
    volunteersImportAccess.assertEnabled();
    const confirmation = eligibleForConfirmation && issueConfirmation(confirmationContext(sequelize.config, 'volunteers'), binding,
      review.reviewedState);
    return {
      sourceValid: Boolean(parsed.volunteers),
      databaseValidation: review ? blockingIssues ? 'failed' : 'passed' : 'not_checked',
      counts: {
        totalRecords: parsed.totalRecords, addresses: 0, resolvedAddresses: 0, contacts: 0, outdatedNames: 0, institutes: 0,
        coordinations: 0, resolvedCoordinations: 0, subscriptions: 0, resolvedSubscriptions: 0, manualGeographies: 0, ...review?.counts,
        eligibleRecords: eligibleForConfirmation ? parsed.totalRecords : 0, blockingIssues, warnings: issues.length - blockingIssues,
      },
      issues: issues.slice(issueOffset, issueOffset + volunteersImportIssuePageSize).map(issue => ({
        ...issue, message: messages[issue.code][language?.toLowerCase() === 'ru' ? 1 : 0],
      })),
      pagination: { issues: { offset: issueOffset, limit: volunteersImportIssuePageSize, total: issues.length } },
      eligibleForConfirmation,
      ...(confirmation && { confirmation }),
    };
  });
}
