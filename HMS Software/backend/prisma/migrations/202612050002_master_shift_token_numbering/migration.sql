-- Switch token allocation from the legacy TokenShift table to the existing
-- hospital-wide Shift master. Existing token values and snapshots are kept.

ALTER TABLE "appointments"
  ADD COLUMN IF NOT EXISTS "queue_shift_id" TEXT;

ALTER TABLE "hospital_invoices"
  ADD COLUMN IF NOT EXISTS "queue_shift_id" TEXT;

ALTER TABLE "shift_queue_sequences"
  ADD COLUMN IF NOT EXISTS "shift_id" TEXT;

ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_queue_shift_id_fkey"
  FOREIGN KEY ("queue_shift_id") REFERENCES "shifts"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "hospital_invoices"
  ADD CONSTRAINT "hospital_invoices_queue_shift_id_fkey"
  FOREIGN KEY ("queue_shift_id") REFERENCES "shifts"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "shift_queue_sequences"
  ADD CONSTRAINT "shift_queue_sequences_shift_id_fkey"
  FOREIGN KEY ("shift_id") REFERENCES "shifts"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "appointments_queue_shift_id_idx"
  ON "appointments"("queue_shift_id");

CREATE INDEX IF NOT EXISTS "hospital_invoices_queue_shift_id_idx"
  ON "hospital_invoices"("queue_shift_id");

DROP INDEX IF EXISTS "hospital_invoices_encounter_type_queue_date_queue_shift_code_queue_sequence_key";

CREATE UNIQUE INDEX IF NOT EXISTS "hospital_invoices_encounter_type_queue_date_queue_shift_id_queue_sequence_key"
  ON "hospital_invoices"("encounter_type", "queue_date", "queue_shift_id", "queue_sequence");

CREATE UNIQUE INDEX IF NOT EXISTS "shift_queue_sequences_encounter_type_shift_id_business_date_key"
  ON "shift_queue_sequences"("encounter_type", "shift_id", "business_date");
