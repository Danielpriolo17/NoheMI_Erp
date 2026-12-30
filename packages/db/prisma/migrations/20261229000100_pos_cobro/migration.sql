-- =============================================================================
-- Hito 3.3-B · Cobro en el POS (RF-14), pagos mixtos y confirmación de tesorería (RF-18)
-- =============================================================================

-- 1. Factura: autorizaciones que la respaldan y cuadre de totales
ALTER TABLE "factura"
  ADD COLUMN "aprobacion_descuento_id" UUID UNIQUE REFERENCES "aprobacion_supervisor"("id"),
  ADD COLUMN "aprobacion_credito_id" UUID UNIQUE REFERENCES "aprobacion_supervisor"("id"),
  ADD COLUMN "observaciones" VARCHAR(250),
  ADD CONSTRAINT "factura_totales_chk" CHECK ("total" = "subtotal" + "impuestos" + "valor_flete" - "retenciones"),
  ADD CONSTRAINT "factura_domicilio_chk" CHECK ("modalidad_entrega" <> 'DOMICILIO' OR "direccion_id" IS NOT NULL);
CREATE INDEX "factura_sucursal_emision_idx" ON "factura" ("sucursal_id", "fecha_emision" DESC);

ALTER TABLE "factura_linea"
  ADD COLUMN "descuento_volumen_pct" DECIMAL(5, 2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT "factura_linea_total_chk" CHECK ("total" = "subtotal" + "valor_impuesto" AND "descuento_volumen_pct" BETWEEN 0 AND 100);

-- 2. Pagos: la tesorería confirma o rechaza transferencias y cheques; nunca el mismo cajero
ALTER TABLE "pago"
  ADD COLUMN "confirmado_en" TIMESTAMPTZ(3),
  ADD COLUMN "motivo_rechazo" VARCHAR(250),
  ADD CONSTRAINT "pago_confirmacion_chk" CHECK (
    ("estado_confirmacion" IN ('CONFIRMADO', 'RECHAZADO')) = ("confirmado_por_id" IS NOT NULL AND "confirmado_en" IS NOT NULL)
    AND ("estado_confirmacion" <> 'RECHAZADO' OR "motivo_rechazo" IS NOT NULL));
CREATE INDEX "pago_confirmacion_pendiente_idx" ON "pago" ("creado_en") WHERE "estado_confirmacion" = 'PENDIENTE';

DROP TRIGGER "pago_columnas_mutables_trg" ON "pago";
CREATE TRIGGER "pago_columnas_mutables_trg" BEFORE UPDATE ON "pago" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('estado_confirmacion', 'confirmado_por_id', 'confirmado_en', 'motivo_rechazo');

CREATE OR REPLACE FUNCTION nh_pago_confirmacion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  cajero uuid;
BEGIN
  IF NEW."estado_confirmacion" IS NOT DISTINCT FROM OLD."estado_confirmacion" THEN
    IF (NEW."confirmado_por_id", NEW."confirmado_en", NEW."motivo_rechazo") IS DISTINCT FROM (OLD."confirmado_por_id", OLD."confirmado_en", OLD."motivo_rechazo") THEN
      RAISE EXCEPTION 'La confirmación del pago % ya está registrada', OLD."id" USING ERRCODE = 'NH020';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."estado_confirmacion" <> 'PENDIENTE' OR NEW."estado_confirmacion" NOT IN ('CONFIRMADO', 'RECHAZADO') THEN
    RAISE EXCEPTION 'Transición de confirmación inválida: % → %', OLD."estado_confirmacion", NEW."estado_confirmacion" USING ERRCODE = 'NH080';
  END IF;
  SELECT t."cajero_id" INTO cajero FROM "turno_caja" t WHERE t."id" = OLD."turno_caja_id";
  IF cajero IS NOT NULL AND cajero = NEW."confirmado_por_id" THEN
    RAISE EXCEPTION 'El cajero que recibió el pago no puede confirmarlo' USING ERRCODE = 'NH010';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "pago_confirmacion_trg" BEFORE UPDATE ON "pago"
  FOR EACH ROW EXECUTE FUNCTION nh_pago_confirmacion();

-- 3. Órdenes de alistamiento numeradas AL-000001
CREATE SEQUENCE IF NOT EXISTS "orden_alistamiento_seq" START 1;

-- 4. Privilegios del rol de la aplicación
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT USAGE, SELECT ON SEQUENCE "orden_alistamiento_seq" TO nohemi_app;
  END IF;
END $$;