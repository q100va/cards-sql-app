-- Apply with psql --single-transaction --set=ON_ERROR_STOP=1 after the seniors table exists.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS senior_import_mappings (
  "legacyObjectId" varchar(24) PRIMARY KEY,
  "seniorId" integer NOT NULL REFERENCES seniors(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Apply the database check even when Sequelize has already created the table.
DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'senior_import_mappings'::regclass AND conname = 'ck_senior_import_mappings_object_id'
  ) THEN
    ALTER TABLE senior_import_mappings ADD CONSTRAINT ck_senior_import_mappings_object_id
      CHECK ("legacyObjectId" COLLATE "C" ~ '^[0-9a-f]{24}$');
  END IF;
END;
$migration$;

CREATE INDEX IF NOT EXISTS idx_senior_import_mappings_senior_id ON senior_import_mappings ("seniorId");
