-- Apply with psql --single-transaction --set=ON_ERROR_STOP=1.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $migration$
DECLARE
  target regclass := to_regclass('users');
  verify_only boolean := current_setting('cards.verify_credential_state', true) IS NOT DISTINCT FROM 'on';
  expected record;
  actual record;
BEGIN
  IF target IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = target AND relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'Credential migration requires the existing users table';
  END IF;

  IF verify_only THEN
    LOCK TABLE users IN ACCESS SHARE MODE;
  ELSE
    LOCK TABLE users IN ACCESS EXCLUSIVE MODE;
  END IF;

  IF (
    SELECT count(*) FROM pg_attribute
    WHERE attrelid = target AND attnum > 0 AND NOT attisdropped
      AND ((attname = 'id' AND atttypid = 'integer'::regtype)
        OR (attname = 'password' AND atttypid = 'character varying'::regtype))
  ) <> 2 THEN
    RAISE EXCEPTION 'Credential migration target lacks the expected user identity and password columns';
  END IF;

  FOR expected IN
    SELECT * FROM (VALUES
      ('mustChangePassword', 'boolean'::regtype, 'false'),
      ('credentialVersion', 'integer'::regtype, '0')
    ) AS fields(name, data_type, default_sql)
  LOOP
    SELECT a.atttypid, a.attnotnull, a.attidentity, a.attgenerated,
           pg_get_expr(d.adbin, d.adrelid) AS default_sql
    INTO actual
    FROM pg_attribute a
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = target AND a.attname = expected.name AND a.attnum > 0 AND NOT a.attisdropped;

    IF NOT FOUND THEN
      IF verify_only THEN
        RAISE EXCEPTION 'Apply 009a2-user-credential-state.sql before deploying this backend';
      END IF;
      EXECUTE format('ALTER TABLE %s ADD COLUMN %I %s NOT NULL DEFAULT %s',
        target, expected.name, expected.data_type, expected.default_sql);
    ELSIF actual.atttypid <> expected.data_type OR NOT actual.attnotnull
       OR actual.attidentity <> '' OR actual.attgenerated <> ''
       OR actual.default_sql IS DISTINCT FROM expected.default_sql THEN
      RAISE EXCEPTION 'Incompatible users column definition: %', expected.name;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = target AND conname = 'users_credential_version_nonnegative'
  ) THEN
    IF verify_only THEN
      RAISE EXCEPTION 'Apply 009a2-user-credential-state.sql to install the credential version constraint';
    END IF;
    ALTER TABLE users ADD CONSTRAINT users_credential_version_nonnegative CHECK ("credentialVersion" >= 0);
  ELSIF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = target AND conname = 'users_credential_version_nonnegative'
      AND contype = 'c' AND convalidated AND NOT connoinherit
      AND pg_get_expr(conbin, conrelid) = '("credentialVersion" >= 0)'
  ) THEN
    RAISE EXCEPTION 'Incompatible users credential version constraint';
  END IF;
END
$migration$;
