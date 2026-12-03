-- Apply with psql --single-transaction --set=ON_ERROR_STOP=1.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS import_receipts (
  id uuid PRIMARY KEY,
  "entityType" varchar(32) NOT NULL,
  "actorUserId" integer NOT NULL,
  "idempotencyKeyDigest" char(64) NOT NULL,
  "requestDigest" char(64) NOT NULL,
  "completedAt" timestamptz NOT NULL,
  "policyVersion" integer NOT NULL,
  "recordCount" integer NOT NULL,
  "correlationId" uuid NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_import_receipts_entity_actor_key
  ON import_receipts ("entityType", "actorUserId", "idempotencyKeyDigest");
