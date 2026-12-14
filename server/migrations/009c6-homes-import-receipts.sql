-- Apply with psql --single-transaction --set=ON_ERROR_STOP=1 after 009b4.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE import_receipts
  ADD COLUMN IF NOT EXISTS "homesEnvironment" char(64) CHECK ("homesEnvironment" ~ '^[a-f0-9]{64}$'),
  ADD COLUMN IF NOT EXISTS "homesCounts" jsonb CHECK (jsonb_typeof("homesCounts") = 'object');

CREATE UNIQUE INDEX IF NOT EXISTS uq_import_receipts_homes_source
  ON import_receipts ("requestDigest") WHERE "entityType" = 'homes';
