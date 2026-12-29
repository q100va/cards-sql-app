-- After 009e3, before starting the updated API. Use psql -1 -v ON_ERROR_STOP=1.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Source keys map directly to generated IDs. Ordinary catalogue rows keep NULL keys.
ALTER TABLE recipients
  ADD COLUMN IF NOT EXISTS "recipientKey" varchar(80),
  ADD COLUMN IF NOT EXISTS "birthdayHistory" jsonb;
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS "orderKey" varchar(80),
  ADD COLUMN IF NOT EXISTS "birthdayHistory" jsonb;
ALTER TABLE "order-recipients" ADD COLUMN IF NOT EXISTS "birthdayHistory" jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS uq_birthday_recipient_key ON recipients ("occasionId", "recipientKey");
CREATE UNIQUE INDEX IF NOT EXISTS uq_birthday_order_key ON orders ("occasionId", "orderKey");

ALTER TABLE import_receipts
  ADD COLUMN IF NOT EXISTS "birthdaysEnvironment" char(64) CHECK ("birthdaysEnvironment" ~ '^[a-f0-9]{64}$'),
  ADD COLUMN IF NOT EXISTS "birthdaysCounts" jsonb CHECK (jsonb_typeof("birthdaysCounts") = 'object');
CREATE UNIQUE INDEX IF NOT EXISTS uq_import_receipts_birthdays_source
  ON import_receipts ("requestDigest") WHERE "entityType" = 'birthdays';
