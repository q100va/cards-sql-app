import { isDeepStrictEqual } from 'node:util';
import { correctDistrictName } from '../controllers/correct-toponym-name.js';

export function prepareDistrictReferenceRemediation(findings, reviewedIds) {
  if (findings.length !== reviewedIds.length || new Set(reviewedIds).size !== reviewedIds.length) {
    throw Error('DISTRICT_FINDINGS_MISMATCH');
  }
  const rows = new Map(findings.map(row => [row.id, row]));
  return [...reviewedIds].sort((a, b) => a - b).map(id => {
    const row = rows.get(id);
    if (!row?.name.startsWith('а ') || !row.candidateName || row.conflicts.length || !Number.isSafeInteger(row.regionId) ||
        typeof row.isRestricted !== 'boolean' || typeof row.postName !== 'string' || typeof row.shortPostName !== 'string') {
      throw Error('DISTRICT_FINDINGS_MISMATCH');
    }
    const city = row.candidateName.replace(/ городской округ город$/u, '');
    const { name, shortName } = correctDistrictName(`Городской округ города ${city}`);
    if (row.name !== `а ${name}` || row.candidateName !== name || row.shortName !== `г.о. города ${city}`) {
      throw Error('DISTRICT_FINDINGS_MISMATCH');
    }
    return { id, regionId: row.regionId, isRestricted: row.isRestricted, postName: row.postName, shortPostName: row.shortPostName,
      before: { name: row.name, shortName: row.shortName }, after: { name, shortName } };
  });
}

export function districtReferenceRemediationSql(districts, { rollback = false, database = 'neondb' } = {}) {
  if (!/^[a-z][a-z0-9_]*$/u.test(database)) throw Error('DISTRICT_DATABASE_INVALID');
  const [before, after] = rollback ? ['after', 'before'] : ['before', 'after'];
  const changes = districts.map(({ before: old, after: replacement, ...invariants }) => ({
    ...invariants, fromName: (rollback ? replacement : old).name, fromShortName: (rollback ? replacement : old).shortName,
    toName: (rollback ? old : replacement).name, toShortName: (rollback ? old : replacement).shortName,
  }));
  const payload = JSON.stringify(changes, null, 2);
  if (!changes.length || payload.includes('$district_plan$')) throw Error('DISTRICT_SQL_INPUT_INVALID');
  const normalize = expression => `lower(regexp_replace(btrim(replace(replace(${expression}, 'ё', 'е'), 'Ё', 'Е')), '[[:space:]]+', ' ', 'g'))`;
  function conflict(existing, proposed) {
    return `${normalize(existing)} = ${normalize(proposed)}`;
  }
  const matches = (name, shortName) =>
    `ROW(d.id, d."regionId", d."isRestricted", d."postName", d."shortPostName", d.name, d."shortName")
       IS DISTINCT FROM ROW(p.id, p."regionId", p."isRestricted", p."postName", p."shortPostName", p."${name}", p."${shortName}")`;
  return `-- ${rollback ? 'Restore' : 'Correct'} ${districts.length} district rows. Review the result and explicitly COMMIT or ROLLBACK in this session.
-- Expected state: ${before}. Resulting state: ${after}.
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';
SET LOCAL idle_in_transaction_session_timeout = '5min';
DO $check_database$
BEGIN
  IF current_database() <> '${database}' THEN
    RAISE EXCEPTION 'DISTRICT_TARGET_DATABASE_MISMATCH';
  END IF;
END;
$check_database$;
LOCK TABLE public.districts IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE geography_district_remediation ON COMMIT DROP AS
SELECT * FROM jsonb_to_recordset($district_plan$${payload}$district_plan$::jsonb) AS item(
  id integer, "regionId" integer, "isRestricted" boolean, "postName" text, "shortPostName" text,
  "fromName" text, "fromShortName" text, "toName" text, "toShortName" text
);
DO $remediate_districts$
DECLARE updated_count integer;
BEGIN
  IF (SELECT count(DISTINCT id) FROM pg_temp.geography_district_remediation) <> ${districts.length} OR EXISTS (
    SELECT 1 FROM pg_temp.geography_district_remediation p LEFT JOIN public.districts d USING (id)
     WHERE ${matches('fromName', 'fromShortName')}
  ) THEN
    RAISE EXCEPTION 'DISTRICT_OLD_VALUES_MISMATCH';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_temp.geography_district_remediation p JOIN public.districts d ON d."regionId" = p."regionId" AND d.id <> p.id
     WHERE ${conflict('d.name', 'p."toName"')} OR ${conflict('d."shortName"', 'p."toShortName"')}
  ) OR EXISTS (
    SELECT 1 FROM pg_temp.geography_district_remediation p JOIN pg_temp.geography_district_remediation q
      ON q."regionId" = p."regionId" AND q.id > p.id
     WHERE ${conflict('q."toName"', 'p."toName"')} OR ${conflict('q."toShortName"', 'p."toShortName"')}
  ) THEN
    RAISE EXCEPTION 'DISTRICT_TARGET_NAME_CONFLICT';
  END IF;
  UPDATE public.districts d SET name = p."toName", "shortName" = p."toShortName"
  FROM pg_temp.geography_district_remediation p WHERE d.id = p.id;
  GET DIAGNOSTICS updated_count = ROW_COUNT;
  IF updated_count <> ${districts.length} OR EXISTS (
    SELECT 1 FROM pg_temp.geography_district_remediation p LEFT JOIN public.districts d USING (id)
     WHERE ${matches('toName', 'toShortName')}
  ) THEN
    RAISE EXCEPTION 'DISTRICT_VERIFICATION_FAILED';
  END IF;
END;
$remediate_districts$;
SELECT d.id, d."regionId", d.name, d."shortName", d."postName", d."shortPostName", d."isRestricted"
FROM public.districts d JOIN pg_temp.geography_district_remediation p USING (id) ORDER BY d.id;
`;
}

export async function verifyDistrictReferenceRemediation(client, plan) {
  const { rows } = await client.query('SELECT id, "regionId", "isRestricted", "postName", "shortPostName", name, "shortName" ' +
    'FROM public.districts WHERE id = ANY($1::int[]) ORDER BY id', [plan.map(row => row.id)]);
  const expected = plan.map(({ before, after, ...invariants }) => ({ ...invariants, ...after }));
  if (!isDeepStrictEqual(rows, expected)) {
    throw Object.assign(Error('FINAL_DISTRICT_REFERENCE_MISMATCH'), { code: 'FINAL_DISTRICT_REFERENCE_MISMATCH' });
  }
}

export function districtReferenceDependenciesSql(plan) {
  const values = plan.map(row => `(${row.id}, '${row.before.name.replaceAll("'", "''")}', '${row.before.shortName.replaceAll("'", "''")}')`).join(',\n  ');
  return `-- Read-only before/after inventory. Run in its own session outside the remediation transaction.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
SELECT current_database(), current_setting('transaction_read_only'), current_setting('transaction_isolation');
SELECT conrelid::regclass AS referencing_table, conname, pg_get_constraintdef(oid) AS definition
FROM pg_catalog.pg_constraint WHERE contype = 'f' AND confrelid = 'public.districts'::regclass ORDER BY 1, 2;
SELECT tgname, tgenabled, pg_get_triggerdef(oid) AS definition FROM pg_catalog.pg_trigger
WHERE tgrelid = 'public.districts'::regclass AND NOT tgisinternal ORDER BY tgname;
WITH target(id, old_name, old_short_name) AS (VALUES
  ${values}
)
SELECT t.id, d."regionId", d.name, d."shortName", d."postName", d."shortPostName", d."isRestricted",
  (SELECT count(*) FROM public.localities l WHERE l."districtId" = t.id) AS localities,
  (SELECT count(*) FROM public."home-addresses" a WHERE a."districtId" = t.id) AS home_addresses,
  (SELECT count(*) FROM public."partner-addresses" a WHERE a."districtId" = t.id) AS partner_addresses,
  (SELECT count(*) FROM public."user-addresses" a WHERE a."districtId" = t.id) AS user_addresses,
  (SELECT count(*) FROM public."volunteer-addresses" a WHERE a."districtId" = t.id) AS volunteer_addresses,
  (SELECT md5(coalesce(jsonb_agg(jsonb_build_array(a.id, a."fullPostalAddress") ORDER BY a.id)::text, '[]'))
   FROM public."home-addresses" a WHERE a."districtId" = t.id) AS stored_home_postal_fingerprint,
  (SELECT count(*) FROM public."home-searches" s WHERE EXISTS (
     SELECT 1 FROM public."home-addresses" a WHERE a."districtId" = t.id AND a."homeId" = s."homeId"
   ) AND (strpos(lower(s.content), lower(t.old_name)) > 0 OR strpos(lower(s.content), lower(t.old_short_name)) > 0)) AS home_search_old_tokens,
  (SELECT count(*) FROM public."partner-searches" s WHERE EXISTS (
     SELECT 1 FROM public."partner-addresses" a WHERE a."districtId" = t.id AND a."partnerId" = s."partnerId"
   ) AND (strpos(lower(s.content), lower(t.old_name)) > 0 OR strpos(lower(s.content), lower(t.old_short_name)) > 0)) AS partner_search_old_tokens
FROM target t JOIN public.districts d USING (id) ORDER BY t.id;
ROLLBACK;
`;
}
