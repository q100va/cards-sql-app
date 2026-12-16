-- Apply with psql --single-transaction --set=ON_ERROR_STOP=1 after 009b4 and 009d1.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE import_receipts
  ADD COLUMN IF NOT EXISTS "seniorsEnvironment" char(64) CHECK ("seniorsEnvironment" ~ '^[a-f0-9]{64}$'),
  ADD COLUMN IF NOT EXISTS "seniorsCounts" jsonb CHECK (jsonb_typeof("seniorsCounts") = 'object');

CREATE UNIQUE INDEX IF NOT EXISTS uq_import_receipts_seniors_source
  ON import_receipts ("requestDigest") WHERE "entityType" = 'seniors';
