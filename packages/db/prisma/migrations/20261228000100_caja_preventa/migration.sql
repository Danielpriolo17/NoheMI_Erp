-- =============================================================================
-- Hito 3.3-A · Apertura de turno de caja (RF-18) y preventa de mostrador (RF-14)
-- =============================================================================

-- 1. Turno de caja: la base inicial la entrega un supervisor que se identifica en la caja
--    (autorización «caja:entregar_base» consumida). Quién entrega ≠ cajero ya lo exige la BD.
ALTER TABLE "turno_caja"
  ADD COLUMN "aprobacion_base_id" UUID UNIQUE REFERENCES "aprobacion_supervisor"("id"),
  ADD COLUMN "observaciones" VARCHAR(250);

CREATE OR REPLACE FUNCTION nh_turno_caja_apertura() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  t record;
  apr record;
BEGIN
  SELECT "tipo"::text AS tipo, "estado"::text AS estado, "sucursal_id" INTO t FROM "terminal" WHERE "id" = NEW."terminal_id";
  IF t IS NULL OR t.tipo <> 'POS' OR t.estado <> 'ACTIVO' THEN
    RAISE EXCEPTION 'Solo una terminal POS activa abre turno de caja' USING ERRCODE = 'NH080';
  END IF;
  IF t.sucursal_id <> NEW."sucursal_id" THEN
    RAISE EXCEPTION 'El turno debe pertenecer a la sede de la terminal' USING ERRCODE = 'NH080';
  END IF;
  IF NEW."aprobacion_base_id" IS NOT NULL THEN
    SELECT * INTO apr FROM "aprobacion_supervisor" WHERE "id" = NEW."aprobacion_base_id";
    IF apr IS NULL OR apr."codigo_accion" <> 'caja:entregar_base' OR apr."estado" <> 'CONSUMIDA'
       OR apr."aprobador_id" <> NEW."base_entregada_por_id" OR apr."solicitante_id" <> NEW."cajero_id" THEN
      RAISE EXCEPTION 'La entrega de base no tiene una autorización de supervisor válida' USING ERRCODE = 'NH010';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "turno_caja_apertura_trg" BEFORE INSERT ON "turno_caja"
  FOR EACH ROW EXECUTE FUNCTION nh_turno_caja_apertura();

-- Los datos de apertura (incluida la autorización de la base) son inmutables
CREATE OR REPLACE FUNCTION nh_turno_caja_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" = 'CERRADO' THEN
    RAISE EXCEPTION 'Turno de caja % cerrado: inmodificable', OLD."id" USING ERRCODE = 'NH020';
  END IF;
  IF NEW."estado" IS DISTINCT FROM OLD."estado" AND NOT (
       (OLD."estado" = 'ABIERTO' AND NEW."estado" = 'EN_ARQUEO')
    OR (OLD."estado" = 'EN_ARQUEO' AND NEW."estado" = 'CERRADO')) THEN
    RAISE EXCEPTION 'Transición de turno inválida: % → %', OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
  END IF;
  IF NEW."estado" = 'CERRADO' AND NOT EXISTS (SELECT 1 FROM "arqueo_caja" a WHERE a."turno_caja_id" = NEW."id") THEN
    RAISE EXCEPTION 'No se puede cerrar el turno sin arqueo ciego confirmado' USING ERRCODE = 'NH080';
  END IF;
  IF (NEW."base_inicial", NEW."terminal_id", NEW."cajero_id", NEW."abierto_en", NEW."base_entregada_por_id", NEW."aprobacion_base_id", NEW."observaciones")
     IS DISTINCT FROM (OLD."base_inicial", OLD."terminal_id", OLD."cajero_id", OLD."abierto_en", OLD."base_entregada_por_id", OLD."aprobacion_base_id", OLD."observaciones") THEN
    RAISE EXCEPTION 'Datos de apertura del turno son inmutables' USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;

-- 2. Preventa: totales, autorización de descuentos y ciclo de vida
ALTER TABLE "preventa"
  ADD COLUMN "subtotal" DECIMAL(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "impuestos" DECIMAL(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "observaciones" VARCHAR(250),
  ADD COLUMN "aprobacion_id" UUID REFERENCES "aprobacion_supervisor"("id"),
  ADD COLUMN "cobrada_en" TIMESTAMPTZ(3),
  ADD COLUMN "anulada_en" TIMESTAMPTZ(3),
  ADD COLUMN "anulada_por_id" UUID REFERENCES "usuario"("id"),
  ADD COLUMN "motivo_anulacion" VARCHAR(250);

ALTER TABLE "preventa_linea"
  ADD COLUMN "orden" SMALLINT,
  ADD COLUMN "precio_lista" DECIMAL(18, 6),
  ADD COLUMN "descuento_volumen_pct" DECIMAL(5, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "iva_pct" DECIMAL(7, 4) NOT NULL DEFAULT 0,
  ADD COLUMN "subtotal" DECIMAL(18, 2),
  ADD COLUMN "iva" DECIMAL(18, 2),
  ADD COLUMN "total" DECIMAL(18, 2);

-- Preventas existentes (convertidas de cotizaciones): se completan con la línea cotizada
UPDATE "preventa_linea" pl SET
  "orden" = x."orden",
  "precio_lista" = COALESCE(x."precio_lista", pl."precio_unitario"),
  "descuento_volumen_pct" = COALESCE(x."descuento_volumen_pct", 0),
  "iva_pct" = COALESCE(x."iva_pct", 0)
FROM (
  SELECT l."id", row_number() OVER (PARTITION BY l."preventa_id" ORDER BY l."id")::smallint AS "orden",
         cl."precio_lista", cl."descuento_volumen_pct", cl."iva_pct"
  FROM "preventa_linea" l
  JOIN "preventa" p ON p."id" = l."preventa_id"
  LEFT JOIN "cotizacion_linea" cl ON cl."cotizacion_id" = p."cotizacion_id" AND cl."producto_unidad_id" = l."producto_unidad_id"
) x
WHERE x."id" = pl."id";
UPDATE "preventa_linea" SET "subtotal" = round("precio_unitario" * "cantidad", 2);
UPDATE "preventa_linea" SET "iva" = round("subtotal" * "iva_pct" / 100, 2);
UPDATE "preventa_linea" SET "total" = "subtotal" + "iva";
UPDATE "preventa" p SET
  "subtotal" = COALESCE(s."subtotal", 0),
  "impuestos" = COALESCE(s."iva", 0),
  "total_estimado" = COALESCE(s."subtotal", 0) + COALESCE(s."iva", 0)
FROM (SELECT "preventa_id", sum("subtotal") AS "subtotal", sum("iva") AS "iva" FROM "preventa_linea" GROUP BY 1) s
WHERE s."preventa_id" = p."id";
-- Las vencidas antes de esta migración quedan como tales
UPDATE "preventa" SET "estado" = 'VENCIDA' WHERE "estado" = 'ABIERTA' AND "expira_en" <= now();

ALTER TABLE "preventa_linea"
  ALTER COLUMN "orden" SET NOT NULL,
  ALTER COLUMN "precio_lista" SET NOT NULL,
  ALTER COLUMN "subtotal" SET NOT NULL,
  ALTER COLUMN "iva" SET NOT NULL,
  ALTER COLUMN "total" SET NOT NULL,
  ADD CONSTRAINT "preventa_linea_importes_chk" CHECK (
    "orden" > 0 AND "precio_lista" >= 0 AND "descuento_volumen_pct" BETWEEN 0 AND 100 AND "iva_pct" >= 0
    AND "subtotal" >= 0 AND "iva" >= 0 AND "total" = "subtotal" + "iva");
CREATE UNIQUE INDEX "preventa_linea_orden_key" ON "preventa_linea" ("preventa_id", "orden");
CREATE UNIQUE INDEX "preventa_linea_presentacion_key" ON "preventa_linea" ("preventa_id", "producto_unidad_id");
CREATE INDEX "preventa_linea_preventa_idx" ON "preventa_linea" ("preventa_id");

ALTER TABLE "preventa"
  ADD CONSTRAINT "preventa_totales_chk" CHECK ("subtotal" >= 0 AND "impuestos" >= 0 AND "total_estimado" = "subtotal" + "impuestos"),
  ADD CONSTRAINT "preventa_cobro_chk" CHECK (("estado" = 'COBRADA') = ("cobrada_en" IS NOT NULL)),
  ADD CONSTRAINT "preventa_anulacion_chk" CHECK (
    ("estado" = 'ANULADA') = ("anulada_en" IS NOT NULL AND "anulada_por_id" IS NOT NULL AND "motivo_anulacion" IS NOT NULL));
CREATE INDEX "preventa_vendedor_idx" ON "preventa" ("vendedor_id", "creado_en" DESC);
CREATE INDEX "preventa_abierta_expira_idx" ON "preventa" ("expira_en") WHERE "estado" = 'ABIERTA';

-- ABIERTA → COBRADA | ANULADA | VENCIDA; los demás estados son definitivos y nada más cambia
CREATE OR REPLACE FUNCTION nh_preventa_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" <> 'ABIERTA' THEN
    RAISE EXCEPTION 'La preventa % está % y es inalterable', OLD."codigo_ticket", OLD."estado" USING ERRCODE = 'NH020';
  END IF;
  IF NEW."estado" NOT IN ('ABIERTA', 'COBRADA', 'ANULADA', 'VENCIDA') THEN
    RAISE EXCEPTION 'Transición de preventa inválida: % → %', OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
  END IF;
  IF (to_jsonb(NEW) - 'estado' - 'cobrada_en' - 'anulada_en' - 'anulada_por_id' - 'motivo_anulacion')
     IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'cobrada_en' - 'anulada_en' - 'anulada_por_id' - 'motivo_anulacion') THEN
    RAISE EXCEPTION 'Solo cambia el estado de la preventa %', OLD."codigo_ticket" USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "preventa_transicion_trg" BEFORE UPDATE ON "preventa"
  FOR EACH ROW EXECUTE FUNCTION nh_preventa_transicion();

-- Las líneas se escriben una sola vez, con la preventa abierta
CREATE OR REPLACE FUNCTION nh_preventa_linea_insercion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "preventa" WHERE "id" = NEW."preventa_id" AND "estado" = 'ABIERTA') THEN
    RAISE EXCEPTION 'Solo se agregan líneas a una preventa abierta' USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "preventa_linea_insercion_trg" BEFORE INSERT ON "preventa_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_preventa_linea_insercion();
CREATE TRIGGER "preventa_linea_solo_insercion_trg" BEFORE UPDATE ON "preventa_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_solo_insercion();
CREATE TRIGGER "preventa_linea_sin_borrado_trg" BEFORE DELETE ON "preventa_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();

-- 3. Parámetros
INSERT INTO "parametro_sistema" ("clave", "valor", "descripcion", "actualizado_en") VALUES
  ('caja.base_inicial_sugerida', '200000', 'Base de efectivo sugerida al abrir un turno de caja', now()),
  ('caja.base_inicial_maxima', '2000000', 'Base de efectivo máxima que se entrega al abrir un turno', now())
ON CONFLICT ("clave") DO NOTHING;