-- CreateTable
CREATE TABLE "bitacora_diaria" (
    "id" UUID NOT NULL,
    "piscicultura_id" UUID NOT NULL,
    "fecha" DATE NOT NULL,
    "cabana" TEXT,
    "tarde" TEXT,
    "noche" TEXT,
    "contenido" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bitacora_diaria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bitacora_diaria_fecha_idx" ON "bitacora_diaria"("fecha");

-- CreateIndex
CREATE UNIQUE INDEX "bitacora_diaria_piscicultura_id_fecha_key" ON "bitacora_diaria"("piscicultura_id", "fecha");

-- AddForeignKey
ALTER TABLE "bitacora_diaria" ADD CONSTRAINT "bitacora_diaria_piscicultura_id_fkey" FOREIGN KEY ("piscicultura_id") REFERENCES "piscicultura"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
