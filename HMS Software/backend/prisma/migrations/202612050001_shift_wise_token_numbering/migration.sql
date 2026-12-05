-- Shift-wise token numbering is additive. Existing queue values remain untouched.

ALTER TABLE "appointments"
  ADD COLUMN IF NOT EXISTS "queue_shift_code" TEXT,
  ADD COLUMN IF NOT EXISTS "queue_shift_name" TEXT;

ALTER TABLE "hospital_invoices"
  ADD COLUMN IF NOT EXISTS "queue_shift_code" TEXT,
  ADD COLUMN IF NOT EXISTS "queue_shift_name" TEXT;

CREATE TABLE IF NOT EXISTS "token_shifts" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "start_time" TEXT NOT NULL,
  "end_time" TEXT NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "token_shifts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "token_shifts_code_key"
  ON "token_shifts"("code");

CREATE TABLE IF NOT EXISTS "shift_queue_sequences" (
  "id" TEXT NOT NULL,
  "encounter_type" "EncounterType" NOT NULL,
  "shift_code" TEXT NOT NULL,
  "business_date" DATE NOT NULL,
  "last_sequence" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "shift_queue_sequences_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "shift_queue_sequences_encounter_type_shift_code_business_date_key"
  ON "shift_queue_sequences"("encounter_type", "shift_code", "business_date");

-- The old key did not include a shift. It must be replaced so the same
-- encounter type/sequence can exist in separate shifts on one business date.
DROP INDEX IF EXISTS "hospital_invoices_encounter_type_queue_date_queue_sequence_key";

CREATE INDEX IF NOT EXISTS "hospital_invoices_queue_date_queue_shift_code_encounter_type_idx"
  ON "hospital_invoices"("queue_date", "queue_shift_code", "encounter_type");

CREATE UNIQUE INDEX IF NOT EXISTS "hospital_invoices_encounter_type_queue_date_queue_shift_code_queue_sequence_key"
  ON "hospital_invoices"("encounter_type", "queue_date", "queue_shift_code", "queue_sequence");

-- Local development defaults. Existing configured rows are preserved.
INSERT INTO "token_shifts" ("id", "code", "name", "start_time", "end_time", "is_active", "created_at", "updated_at")
VALUES
  ('token-shift-morning', 'MORNING', 'Morning', '08:00', '16:00', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('token-shift-evening', 'EVENING', 'Evening', '16:00', '00:00', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('token-shift-night', 'NIGHT', 'Night', '00:00', '08:00', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
