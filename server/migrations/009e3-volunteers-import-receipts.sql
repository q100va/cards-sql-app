-- Apply after 009d3 with psql --single-transaction --set=ON_ERROR_STOP=1.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE import_receipts
  ADD COLUMN IF NOT EXISTS "volunteersEnvironment" char(64) CHECK ("volunteersEnvironment" ~ '^[a-f0-9]{64}$'),
  ADD COLUMN IF NOT EXISTS "volunteersCounts" jsonb CHECK (jsonb_typeof("volunteersCounts") = 'object'),
  ADD COLUMN IF NOT EXISTS "volunteersMappings" jsonb CHECK (
    jsonb_typeof("volunteersMappings") = 'object'
    AND "volunteersMappings" ?& ARRAY['volunteers', 'institutes']
    AND jsonb_typeof("volunteersMappings"->'volunteers') = 'array'
    AND jsonb_typeof("volunteersMappings"->'institutes') = 'array'
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_import_receipts_volunteers_source
  ON import_receipts ("requestDigest") WHERE "entityType" = 'volunteers';
