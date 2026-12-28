-- =============================================================================
-- Hito 3.2 · Cotizaciones comerciales y conversión a preventa (RF-13)
-- =============================================================================

-- 1. Numeración: COT-000001 y tickets de preventa PV00000001
CREATE SEQUENCE IF NOT EXISTS "cotizacion_numero_seq" AS bigint START 1;
CREATE SEQUENCE IF NOT EXISTS "preventa_ticket_seq" AS bigint START 1;

-- 2. Encabezado: lista aplicada, vigencia, emisión, autorización de descuentos, envío y anulación
ALTER TABLE "cotizacion"
  ADD COLUMN "lista_precio_id" UUID NOT NULL REFERENCES "lista_precio"("id"),
  ADD COLUMN "vigencia_dias" SMALLINT NOT NULL DEFAULT 15,
  ADD COLUMN "observaciones" VARCHAR(500),
  ADD COLUMN "emitida_en" TIMESTAMPTZ(3),
  ADD COLUMN "aprobacion_id" UUID REFERENCES "aprobacion_supervisor"("id"),
  ADD COLUMN "enviada_en" TIMESTAMPTZ(3),
  ADD COLUMN "anulada_en" TIMESTAMPTZ(3),
  ADD COLUMN "anulada_por_id" UUID REFERENCES "usuario"("id"),
  ADD COLUMN "motivo_anulacion" VARCHAR(250);
ALTER TABLE "cotizacion"
  ADD CONSTRAINT "cotizacion_vigencia_chk" CHECK ("vigencia_dias" BETWEEN 1 AND 90),
  ADD CONSTRAINT "cotizacion_totales_chk" CHECK (
    "valor_flete" >= 0 AND "subtotal" >= 0 AND "impuestos" >= 0 AND "total" = "subtotal" + "impuestos" + "valor_flete"
  ),
  ADD CONSTRAINT "cotizacion_emision_chk" CHECK (("estado" = 'BORRADOR') = ("emitida_en" IS NULL) OR "estado" = 'ANULADA'),
  ADD CONSTRAINT "cotizacion_reserva_chk" CHECK ("reserva_hasta" IS NULL OR "emitida_en" IS NOT NULL),
  ADD CONSTRAINT "cotizacion_anulacion_chk" CHECK (
    ("estado" = 'ANULADA') = ("anulada_en" IS NOT NULL AND "anulada_por_id" IS NOT NULL AND "motivo_anulacion" IS NOT NULL)
  ),
  ADD CONSTRAINT "cotizacion_condiciones_chk" CHECK ("condiciones" IS NULL OR length("condiciones") <= 1000);
CREATE INDEX "cotizacion_estado_idx" ON "cotizacion" ("estado", "sucursal_id", "creado_en" DESC);
CREATE INDEX "cotizacion_cliente_idx" ON "cotizacion" ("cliente_id", "creado_en" DESC);
CREATE INDEX "cotizacion_emitida_idx" ON "cotizacion" ("emitida_en") WHERE "emitida_en" IS NOT NULL;
CREATE INDEX "cotizacion_reserva_idx" ON "cotizacion" ("reserva_hasta") WHERE "reserva_hasta" IS NOT NULL;

-- 3. Líneas: liquidación completa (lista, descuentos, IVA y totales), reserva y lo convertido
ALTER TABLE "cotizacion_linea"
  ADD COLUMN "orden" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN "precio_lista" DECIMAL(18, 6) NOT NULL DEFAULT 0,
  ADD COLUMN "descuento_volumen_pct" DECIMAL(5, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "iva_pct" DECIMAL(5, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "subtotal" DECIMAL(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "iva" DECIMAL(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "total" DECIMAL(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "cantidad_reservada_base" DECIMAL(18, 4) NOT NULL DEFAULT 0;
COMMENT ON COLUMN "cotizacion_linea"."precio_unitario" IS 'Precio final por unidad de la presentación, sin IVA, con descuentos aplicados';
COMMENT ON COLUMN "cotizacion_linea"."descuento_pct" IS 'Descuento manual (%)';
ALTER TABLE "cotizacion_linea"
  ADD CONSTRAINT "cotizacion_linea_cantidades_chk" CHECK (
    "cantidad" > 0 AND "cantidad_base" > 0
    AND "cantidad_convertida_base" BETWEEN 0 AND "cantidad_base"
    AND "cantidad_reservada_base" BETWEEN 0 AND "cantidad_base" - "cantidad_convertida_base"
  ),
  ADD CONSTRAINT "cotizacion_linea_valores_chk" CHECK (
    "precio_lista" >= 0 AND "precio_unitario" >= 0
    AND "descuento_pct" BETWEEN 0 AND 100 AND "descuento_volumen_pct" BETWEEN 0 AND 100 AND "iva_pct" >= 0
    AND "subtotal" >= 0 AND "iva" >= 0 AND "total" = "subtotal" + "iva"
  ),
  ADD CONSTRAINT "cotizacion_linea_presentacion_unica" UNIQUE ("cotizacion_id", "producto_unidad_id");

-- 4. Ciclo de vida
--    BORRADOR → EMITIDA | ANULADA
--    EMITIDA → CONVERTIDA_PARCIAL | CONVERTIDA | ANULADA
--    CONVERTIDA_PARCIAL → CONVERTIDA | ANULADA (anula lo pendiente; lo convertido sigue su curso)
--    Emitida, la cotización es un documento entregado al cliente: su contenido no cambia.
CREATE OR REPLACE FUNCTION nh_cotizacion_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  permitidas text[] := ARRAY['estado', 'actualizado_en', 'reserva_hasta', 'enviada_en'];
  k text;
BEGIN
  IF OLD."estado" <> NEW."estado" AND NOT (
       (OLD."estado" = 'BORRADOR' AND NEW."estado" IN ('EMITIDA', 'ANULADA'))
    OR (OLD."estado" = 'EMITIDA' AND NEW."estado" IN ('CONVERTIDA_PARCIAL', 'CONVERTIDA', 'ANULADA'))
    OR (OLD."estado" = 'CONVERTIDA_PARCIAL' AND NEW."estado" IN ('CONVERTIDA', 'ANULADA'))) THEN
    RAISE EXCEPTION 'Transición inválida de la cotización %: % → %', OLD."numero", OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
  END IF;
  IF OLD."estado" = 'BORRADOR' AND NEW."estado" = 'EMITIDA' AND NOT EXISTS (
      SELECT 1 FROM "cotizacion_linea" l WHERE l."cotizacion_id" = NEW."id") THEN
    RAISE EXCEPTION 'La cotización % no tiene líneas', OLD."numero" USING ERRCODE = 'NH080';
  END IF;
  IF OLD."estado" <> 'BORRADOR' THEN
    IF NEW."estado" = 'ANULADA' THEN
      permitidas := permitidas || ARRAY['anulada_en', 'anulada_por_id', 'motivo_anulacion'];
    END IF;
    FOR k IN SELECT jsonb_object_keys(to_jsonb(NEW)) LOOP
      IF NOT (k = ANY (permitidas)) AND (to_jsonb(OLD) -> k) IS DISTINCT FROM (to_jsonb(NEW) -> k) THEN
        RAISE EXCEPTION 'La cotización % ya fue emitida: % es inalterable', OLD."numero", k USING ERRCODE = 'NH020';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "cotizacion_transicion_trg" BEFORE UPDATE ON "cotizacion"
  FOR EACH ROW EXECUTE FUNCTION nh_cotizacion_transicion();
CREATE TRIGGER "cotizacion_sin_borrado_trg" BEFORE DELETE ON "cotizacion"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();

-- 5. Líneas: se editan solo en borrador; emitida, únicamente avanzan lo convertido y lo reservado
CREATE OR REPLACE FUNCTION nh_cotizacion_linea_congelada() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  estado_cot "EstadoCotizacion";
  fila "cotizacion_linea";
BEGIN
  fila := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  SELECT c."estado" INTO estado_cot FROM "cotizacion" c WHERE c."id" = fila."cotizacion_id";
  IF estado_cot = 'BORRADOR' THEN
    RETURN fila;
  END IF;
  IF TG_OP = 'UPDATE' AND estado_cot IN ('EMITIDA', 'CONVERTIDA_PARCIAL', 'CONVERTIDA', 'ANULADA')
     AND (to_jsonb(NEW) - 'cantidad_convertida_base' - 'cantidad_reservada_base')
       = (to_jsonb(OLD) - 'cantidad_convertida_base' - 'cantidad_reservada_base')
     AND NEW."cantidad_convertida_base" >= OLD."cantidad_convertida_base" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'La cotización está % y sus líneas son inalterables', estado_cot USING ERRCODE = 'NH020';
END $$;
CREATE TRIGGER "cotizacion_linea_congelada_trg" BEFORE INSERT OR UPDATE OR DELETE ON "cotizacion_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_cotizacion_linea_congelada();

-- 6. Preventa: pertenece a una sede (la cobra cualquier caja de esa sede) y la terminal es opcional:
--    una cotización se convierte desde cualquier equipo
ALTER TABLE "preventa"
  ADD COLUMN "sucursal_id" UUID NOT NULL REFERENCES "sucursal"("id"),
  ALTER COLUMN "terminal_id" DROP NOT NULL;
ALTER TABLE "preventa"
  ADD CONSTRAINT "preventa_total_chk" CHECK ("total_estimado" >= 0);
ALTER TABLE "preventa_linea"
  ADD CONSTRAINT "preventa_linea_valores_chk" CHECK ("cantidad" > 0 AND "cantidad_base" > 0 AND "precio_unitario" >= 0 AND "descuento_pct" BETWEEN 0 AND 100);
CREATE INDEX "preventa_sucursal_estado_idx" ON "preventa" ("sucursal_id", "estado", "creado_en" DESC);
CREATE INDEX "preventa_cotizacion_idx" ON "preventa" ("cotizacion_id") WHERE "cotizacion_id" IS NOT NULL;
CREATE TRIGGER "preventa_sin_borrado_trg" BEFORE DELETE ON "preventa"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();

-- 7. Parámetros
INSERT INTO "parametro_sistema" ("clave", "valor", "descripcion", "actualizado_en") VALUES
  ('ventas.vigencia_cotizacion_dias', '15', 'Días de vigencia sugeridos para una cotización', now()),
  ('ventas.reserva_cotizacion_horas_max', '48', 'Horas máximas de reserva de inventario al emitir una cotización (0 = sin reservas)', now()),
  ('ventas.vigencia_preventa_horas', '12', 'Horas que un ticket de preventa espera cobro en caja', now())
ON CONFLICT ("clave") DO NOTHING;

-- 8. Privilegios del rol de la aplicación
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT USAGE, SELECT ON SEQUENCE "cotizacion_numero_seq" TO nohemi_app;
    GRANT USAGE, SELECT ON SEQUENCE "preventa_ticket_seq" TO nohemi_app;
    GRANT DELETE ON "cotizacion_linea" TO nohemi_app;
  END IF;
END $$;