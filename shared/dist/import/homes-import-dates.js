import { z } from 'zod';
const mongoDateShape = z.strictObject({
    $date: z.union([
        z.string(),
        z.strictObject({ $numberLong: z.string().max(20).regex(/^-?(?:0|[1-9]\d*)$/) }),
    ]),
});
const isoTimestamp = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
function parseMongoDate(source) {
    const parsed = mongoDateShape.safeParse(source);
    if (!parsed.success)
        return null;
    const value = parsed.data.$date;
    let instant;
    if (typeof value === 'string') {
        const match = isoTimestamp.exec(value);
        if (!match || value !== match[0] || match[1].startsWith('0000') || match[2] === '-00:00')
            return null;
        const calendarDay = new Date(match[1] + 'T00:00:00.000Z');
        if (!Number.isFinite(+calendarDay) || calendarDay.toISOString().slice(0, 10) !== match[1])
            return null;
        instant = new Date(value);
    }
    else {
        const milliseconds = Number(value.$numberLong);
        if (!Number.isSafeInteger(milliseconds))
            return null;
        instant = new Date(milliseconds);
    }
    const year = instant.getUTCFullYear();
    return year >= 1 && year <= 9999 ? +instant : null;
}
export const mongoHomeDateSchema = mongoDateShape.refine(value => parseMongoDate(value) !== null, {
    error: 'HOMES_IMPORT.INVALID_DATE',
});
export function normalizeHomeUpdateDates(history, lastUpdate) {
    const entries = (history ?? []).map((value, index) => ({
        field: 'datesOfUpdates.' + index,
        value,
    }));
    if (lastUpdate != null)
        entries.push({ field: 'dateLastUpdate', value: lastUpdate });
    const usable = new Set();
    const invalidFields = [];
    const sentinelFields = [];
    for (const { field, value } of entries) {
        const date = parseMongoDate(value);
        if (date === null)
            invalidFields.push(field);
        else if (date === 0)
            sentinelFields.push(field);
        else
            usable.add(date);
    }
    const dates = [...usable].sort((a, b) => a - b).map(value => new Date(value));
    return { dates, invalidFields, sentinelFields };
}
export function homeRestrictionDate(latestUpdate) {
    const date = new Date(0);
    date.setUTCFullYear(latestUpdate.getUTCFullYear(), 11, 31);
    return date;
}
