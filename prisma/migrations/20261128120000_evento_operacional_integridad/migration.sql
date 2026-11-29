BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "submotivo_evento"
  ADD CONSTRAINT "submotivo_evento_id_motivo_id_key" UNIQUE ("id", "motivo_id");

ALTER TABLE "evento_operacional"
  ADD COLUMN "observacion" TEXT,
  ADD CONSTRAINT "evento_operacional_ocurrencias_positivas" CHECK ("ocurrencias" >= 1),
  ADD CONSTRAINT "evento_operacional_submotivo_requiere_motivo" CHECK ("submotivo_id" IS NULL OR "motivo_id" IS NOT NULL),
  ADD CONSTRAINT "evento_operacional_submotivo_id_motivo_id_fkey"
    FOREIGN KEY ("submotivo_id", "motivo_id")
    REFERENCES "submotivo_evento" ("id", "motivo_id")
    MATCH SIMPLE ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "evento_operacional"
  DROP CONSTRAINT "evento_operacional_submotivo_id_fkey";

COMMIT;
