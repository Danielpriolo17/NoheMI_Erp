-- =============================================================================
-- Hito 2.5 · Toma física por conteos cíclicos ABC y ajustes desde el conteo (RF-11, CB-02)
-- =============================================================================

-- 1. Consecutivo de conteos (CC-000001)
CREATE SEQUENCE IF NOT EXISTS "conteo_numero_seq" AS bigint START 1;

-- 2. Parámetros: cada cuánto se cuenta cada clase ABC y cuentas del comprobante de ajuste
INSERT INTO "parametro_sistema" ("clave", "valor", "descripcion", "actualizado_en") VALUES
  ('conteos.frecuencia_dias', '{"A": 30, "B": 90, "C": 180}', 'Días entre conteos cíclicos según la clasificación ABC del producto', now()),
  ('contabilidad.cuentas_ajuste_inventario', '{"inventario": "143501", "faltantes": "519595", "sobrantes": "429595"}',
   'Cuentas PUC del comprobante de ajuste por toma física (valídelas con su contador)', now())
ON CONFLICT ("clave") DO NOTHING;

-- 3. Cabecera del conteo: el corte congela el saldo teórico; quién cerró la última ronda,
--    la justificación de la aprobación y el motivo de la anulación.
ALTER TABLE "conteo_ciclico" ALTER COLUMN "corte_en" SET NOT NULL;
ALTER TABLE "conteo_ciclico" ALTER COLUMN "estado" SET DEFAULT 'EN_CONTEO';
ALTER TABLE "conteo_ciclico"
  ADD COLUMN "terminado_por_id" UUID,
  ADD COLUMN "justificacion" TEXT,
  ADD COLUMN "observacion" VARCHAR(300);
ALTER TABLE "conteo_ciclico" ADD CONSTRAINT "conteo_ciclico_terminado_por_id_fkey"
  FOREIGN KEY ("terminado_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "conteo_ciclico"
  ADD CONSTRAINT "conteo_aprobacion_chk" CHECK (
    "estado" <> 'APROBADO' OR ("aprobado_por_id" IS NOT NULL AND "aprobado_en" IS NOT NULL AND char_length(coalesce("justificacion", '')) >= 10)),
  ADD CONSTRAINT "conteo_anulacion_chk" CHECK ("estado" <> 'ANULADO' OR char_length(coalesce("observacion", '')) >= 10),
  ADD CONSTRAINT "conteo_terminado_chk" CHECK ("estado" NOT IN ('PENDIENTE_APROBACION', 'APROBADO') OR "terminado_por_id" IS NOT NULL);
CREATE INDEX "conteo_ciclico_estado_idx" ON "conteo_ciclico" ("estado", "bodega_id");
CREATE INDEX "conteo_ciclico_bodega_idx" ON "conteo_ciclico" ("bodega_id", "corte_en");

-- Ciclo de vida: EN_CONTEO → EN_RECONTEO → PENDIENTE_APROBACION → APROBADO, con ANULADO
-- posible antes de aprobar. Lo que definió el corte no cambia nunca.
CREATE OR REPLACE FUNCTION nh_conteo_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" IN ('APROBADO', 'ANULADO') THEN
    RAISE EXCEPTION 'El conteo % ya fue cerrado: es inalterable', OLD."numero" USING ERRCODE = 'NH020';
  END IF;
  IF (NEW."numero", NEW."bodega_id", NEW."alcance", NEW."es_urgente", NEW."creado_por_id", NEW."corte_en", NEW."creado_en")
     IS DISTINCT FROM (OLD."numero", OLD."bodega_id", OLD."alcance", OLD."es_urgente", OLD."creado_por_id", OLD."corte_en", OLD."creado_en") THEN
    RAISE EXCEPTION 'El corte del conteo % es inalterable', OLD."numero" USING ERRCODE = 'NH020';
  END IF;
  IF NEW."estado" <> OLD."estado" AND NOT (
       (OLD."estado" = 'EN_CONTEO' AND NEW."estado" IN ('EN_RECONTEO', 'PENDIENTE_APROBACION', 'ANULADO'))
    OR (OLD."estado" = 'EN_RECONTEO' AND NEW."estado" IN ('PENDIENTE_APROBACION', 'ANULADO'))
    OR (OLD."estado" = 'PENDIENTE_APROBACION' AND NEW."estado" IN ('APROBADO', 'ANULADO'))) THEN
    RAISE EXCEPTION 'Transición inválida del conteo %: % → %', OLD."numero", OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "conteo_transicion_trg" BEFORE UPDATE ON "conteo_ciclico"
  FOR EACH ROW EXECUTE FUNCTION nh_conteo_transicion();
CREATE TRIGGER "conteo_sin_borrado_trg" BEFORE DELETE ON "conteo_ciclico"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();

-- 4. Línea del conteo: cada ronda guarda lo contado, quién y cuándo, y el teórico de ese
--    instante (saldo congelado + movimientos posteriores al corte). La operación no se detiene.
ALTER TABLE "conteo_linea"
  ADD COLUMN "conteo_1_en" TIMESTAMPTZ(3),
  ADD COLUMN "teorico_1" DECIMAL(18,4),
  ADD COLUMN "series_1" VARCHAR(80)[] NOT NULL DEFAULT '{}',
  ADD COLUMN "series_teoricas_1" VARCHAR(80)[] NOT NULL DEFAULT '{}',
  ADD COLUMN "conteo_2_en" TIMESTAMPTZ(3),
  ADD COLUMN "teorico_2" DECIMAL(18,4),
  ADD COLUMN "series_2" VARCHAR(80)[] NOT NULL DEFAULT '{}',
  ADD COLUMN "series_teoricas_2" VARCHAR(80)[] NOT NULL DEFAULT '{}',
  ADD COLUMN "series_faltantes" VARCHAR(80)[] NOT NULL DEFAULT '{}',
  ADD COLUMN "series_sobrantes" VARCHAR(80)[] NOT NULL DEFAULT '{}',
  ADD COLUMN "clase" "ClasificacionAbc",
  ADD COLUMN "tolerancia_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN "agregada" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "exacta" BOOLEAN,
  ADD COLUMN "motivo" "MotivoAjuste",
  ADD COLUMN "costo_unitario" DECIMAL(18,6);
ALTER TABLE "conteo_linea"
  ADD CONSTRAINT "conteo_linea_cantidades_chk" CHECK (
    "saldo_congelado" >= 0 AND coalesce("conteo_1", 0) >= 0 AND coalesce("conteo_2", 0) >= 0
    AND coalesce("teorico_1", 0) >= 0 AND coalesce("teorico_2", 0) >= 0 AND "tolerancia_pct" BETWEEN 0 AND 100),
  ADD CONSTRAINT "conteo_linea_ronda_1_chk" CHECK (
    ("conteo_1" IS NULL) = ("conteo_1_por_id" IS NULL) AND ("conteo_1" IS NULL) = ("conteo_1_en" IS NULL) AND ("conteo_1" IS NULL) = ("teorico_1" IS NULL)),
  ADD CONSTRAINT "conteo_linea_ronda_2_chk" CHECK (
    ("conteo_2" IS NULL) = ("conteo_2_por_id" IS NULL) AND ("conteo_2" IS NULL) = ("conteo_2_en" IS NULL) AND ("conteo_2" IS NULL) = ("teorico_2" IS NULL)
    AND ("conteo_2" IS NULL OR "requiere_reconteo")),
  ADD CONSTRAINT "conteo_linea_costo_chk" CHECK ("costo_unitario" IS NULL OR "costo_unitario" >= 0),
  ADD CONSTRAINT "conteo_linea_motivo_chk" CHECK (
    "motivo" IS NULL OR "motivo" IN ('MERMA', 'ROTURA', 'ROBO', 'ERROR_DIGITACION'));
CREATE UNIQUE INDEX "conteo_linea_producto_key" ON "conteo_linea" ("conteo_id", "producto_id");
CREATE INDEX "conteo_linea_producto_idx" ON "conteo_linea" ("producto_id");

-- Cada dato se escribe solo en su etapa: la ronda 1 en EN_CONTEO, la 2 en EN_RECONTEO, la
-- evaluación al cerrar una ronda y el motivo y el costo al aprobar. El corte nunca cambia.
CREATE OR REPLACE FUNCTION nh_conteo_linea_etapa() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_estado "EstadoConteo";
BEGIN
  SELECT "estado" INTO v_estado FROM "conteo_ciclico" WHERE "id" = coalesce(NEW."conteo_id", OLD."conteo_id");
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Las líneas de un conteo no se borran' USING ERRCODE = 'NH020';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF v_estado <> 'EN_CONTEO' THEN
      RAISE EXCEPTION 'Solo se agregan productos durante el primer conteo' USING ERRCODE = 'NH080';
    END IF;
    RETURN NEW;
  END IF;
  IF v_estado IN ('APROBADO', 'ANULADO') THEN
    RAISE EXCEPTION 'El conteo ya fue cerrado: sus líneas son inalterables' USING ERRCODE = 'NH020';
  END IF;
  IF (NEW."conteo_id", NEW."producto_id", NEW."saldo_congelado", NEW."clase", NEW."tolerancia_pct", NEW."agregada")
     IS DISTINCT FROM (OLD."conteo_id", OLD."producto_id", OLD."saldo_congelado", OLD."clase", OLD."tolerancia_pct", OLD."agregada") THEN
    RAISE EXCEPTION 'El saldo congelado al corte es inalterable' USING ERRCODE = 'NH020';
  END IF;
  IF v_estado <> 'EN_CONTEO' AND (NEW."conteo_1", NEW."conteo_1_por_id", NEW."conteo_1_en", NEW."teorico_1", NEW."series_1", NEW."series_teoricas_1")
     IS DISTINCT FROM (OLD."conteo_1", OLD."conteo_1_por_id", OLD."conteo_1_en", OLD."teorico_1", OLD."series_1", OLD."series_teoricas_1") THEN
    RAISE EXCEPTION 'El primer conteo ya se cerró' USING ERRCODE = 'NH080';
  END IF;
  IF v_estado <> 'EN_RECONTEO' AND (NEW."conteo_2", NEW."conteo_2_por_id", NEW."conteo_2_en", NEW."teorico_2", NEW."series_2", NEW."series_teoricas_2")
     IS DISTINCT FROM (OLD."conteo_2", OLD."conteo_2_por_id", OLD."conteo_2_en", OLD."teorico_2", OLD."series_2", OLD."series_teoricas_2") THEN
    RAISE EXCEPTION 'El reconteo solo se registra mientras el conteo está en reconteo' USING ERRCODE = 'NH080';
  END IF;
  IF v_estado = 'PENDIENTE_APROBACION' AND (NEW."requiere_reconteo", NEW."diferencia_final", NEW."exacta", NEW."series_faltantes", NEW."series_sobrantes")
     IS DISTINCT FROM (OLD."requiere_reconteo", OLD."diferencia_final", OLD."exacta", OLD."series_faltantes", OLD."series_sobrantes") THEN
    RAISE EXCEPTION 'Las diferencias del conteo ya fueron calculadas' USING ERRCODE = 'NH020';
  END IF;
  IF v_estado <> 'PENDIENTE_APROBACION' AND (NEW."motivo", NEW."costo_unitario") IS DISTINCT FROM (OLD."motivo", OLD."costo_unitario") THEN
    RAISE EXCEPTION 'El motivo y el costo se fijan al aprobar' USING ERRCODE = 'NH080';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "conteo_linea_etapa_trg" BEFORE INSERT OR UPDATE OR DELETE ON "conteo_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_conteo_linea_etapa();

-- 5. Un ajuste que nace de un conteo se busca por su conteo
CREATE INDEX "ajuste_inventario_conteo_idx" ON "ajuste_inventario" ("conteo_id") WHERE "conteo_id" IS NOT NULL;

-- 6. Recalcular la clasificación ABC no es una edición del maestro: como el CPP, no invalida la
--    ficha que otro usuario está editando (bloqueo optimista del Hito 2.1-A).
CREATE OR REPLACE FUNCTION nh_incrementar_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."version" <> OLD."version" THEN
    RAISE EXCEPTION 'version es administrada por la base de datos' USING ERRCODE = 'NH020';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['cpp', 'costo_ultimo', 'clasificacion_abc', 'actualizado_en'])
     = (to_jsonb(OLD) - ARRAY['cpp', 'costo_ultimo', 'clasificacion_abc', 'actualizado_en']) THEN
    RETURN NEW;
  END IF;
  NEW."version" := OLD."version" + 1;
  RETURN NEW;
END $$;

-- 7. Privilegios del rol de la aplicación
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT USAGE, SELECT ON SEQUENCE "conteo_numero_seq" TO nohemi_app;
  END IF;
END $$;