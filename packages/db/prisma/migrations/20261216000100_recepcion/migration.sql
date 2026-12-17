-- =============================================================================
-- Hito 2.3-B · Recepción ciega, acta de discrepancias y causación en CxP (RF-08, CB-07)
-- =============================================================================

-- 1. Consecutivo de recepciones (RC-000001)
CREATE SEQUENCE IF NOT EXISTS "recepcion_numero_seq" AS bigint START 1;

-- 2. Recepción: gastos no negativos y una sola recepción abierta por OC
--    (lo pendiente de la OC se calcula sin contar dos veces la misma mercancía)
-- La nota de quien decide (motivo del rechazo u observación de la aprobación)
ALTER TABLE "recepcion" ADD COLUMN "observacion" VARCHAR(300);
ALTER TABLE "recepcion"
  ADD CONSTRAINT "recepcion_gastos_chk" CHECK ("valor_flete" >= 0 AND "valor_seguro" >= 0),
  ADD CONSTRAINT "recepcion_aprobacion_chk" CHECK (("estado" = 'APROBADA') = ("aprobada_en" IS NOT NULL));
CREATE UNIQUE INDEX "recepcion_abierta_por_oc_key" ON "recepcion" ("orden_compra_id")
  WHERE "estado" IN ('EN_CONTEO', 'PENDIENTE_APROBACION');
CREATE INDEX "recepcion_estado_idx" ON "recepcion" ("estado", "bodega_id", "creado_en");

-- 3. Ciclo de vida de la recepción
--    EN_CONTEO → PENDIENTE_APROBACION | APROBADA (sin diferencias ni gastos) | RECHAZADA
--    PENDIENTE_APROBACION → APROBADA | RECHAZADA
--    Si hubo acta, la aprobación lleva el gerente que la decidió.
CREATE OR REPLACE FUNCTION nh_recepcion_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" <> NEW."estado" AND NOT (
       (OLD."estado" = 'EN_CONTEO' AND NEW."estado" IN ('PENDIENTE_APROBACION', 'APROBADA', 'RECHAZADA'))
    OR (OLD."estado" = 'PENDIENTE_APROBACION' AND NEW."estado" IN ('APROBADA', 'RECHAZADA'))) THEN
    RAISE EXCEPTION 'Transición inválida de la recepción %: % → %', OLD."numero", OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
  END IF;
  IF OLD."estado" IN ('APROBADA', 'RECHAZADA') AND to_jsonb(OLD) IS DISTINCT FROM to_jsonb(NEW) THEN
    RAISE EXCEPTION 'La recepción % ya fue decidida y es inalterable', OLD."numero" USING ERRCODE = 'NH020';
  END IF;
  IF NEW."estado" = 'APROBADA' AND NEW."aprobada_por_id" IS NULL
     AND EXISTS (SELECT 1 FROM "acta_discrepancia" a WHERE a."recepcion_id" = NEW."id") THEN
    RAISE EXCEPTION 'La recepción % tiene acta de discrepancias: la aprueba un gerente', OLD."numero" USING ERRCODE = 'NH080';
  END IF;
  -- El conteo del bodeguero no se reescribe
  IF OLD."recibido_por_id" <> NEW."recibido_por_id" OR OLD."orden_compra_id" <> NEW."orden_compra_id" OR OLD."bodega_id" <> NEW."bodega_id" THEN
    RAISE EXCEPTION 'La recepción % no cambia de OC, bodega ni receptor', OLD."numero" USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "recepcion_transicion_trg" BEFORE UPDATE ON "recepcion"
  FOR EACH ROW EXECUTE FUNCTION nh_recepcion_transicion();

-- 4. Líneas: series escaneadas (se registran en inventario al aprobar), una línea por producto,
--    cantidades inalterables; el costo se fija al aprobar
ALTER TABLE "recepcion_linea"
  ADD COLUMN "series_escaneadas" VARCHAR(80)[] NOT NULL DEFAULT '{}',
  ADD COLUMN "observacion" VARCHAR(200),
  ADD CONSTRAINT "recepcion_linea_costo_chk" CHECK ("costo_unitario_base" >= 0);
CREATE UNIQUE INDEX "recepcion_linea_producto_key" ON "recepcion_linea" ("recepcion_id", "producto_id");
CREATE OR REPLACE FUNCTION nh_recepcion_linea_congelada() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  estado_r "EstadoRecepcion";
BEGIN
  SELECT r."estado" INTO estado_r FROM "recepcion" r WHERE r."id" = NEW."recepcion_id";
  IF TG_OP = 'INSERT' THEN
    IF estado_r <> 'EN_CONTEO' THEN
      RAISE EXCEPTION 'La recepción ya cerró su conteo' USING ERRCODE = 'NH020';
    END IF;
    RETURN NEW;
  END IF;
  IF estado_r NOT IN ('EN_CONTEO', 'PENDIENTE_APROBACION')
     OR (to_jsonb(NEW) - 'costo_unitario_base') IS DISTINCT FROM (to_jsonb(OLD) - 'costo_unitario_base') THEN
    RAISE EXCEPTION 'Las cantidades contadas en recepción son inalterables' USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "recepcion_linea_congelada_trg" BEFORE INSERT OR UPDATE ON "recepcion_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_recepcion_linea_congelada();

-- 5. Acta de discrepancias: se decide una sola vez y con quien la decidió
ALTER TABLE "acta_discrepancia"
  ADD CONSTRAINT "acta_cantidad_chk" CHECK ("cantidad_base" > 0),
  ADD CONSTRAINT "acta_decision_chk" CHECK (("estado" = 'PENDIENTE') = ("aprobada_por_id" IS NULL) AND ("aprobada_por_id" IS NULL) = ("aprobada_en" IS NULL));
CREATE OR REPLACE FUNCTION nh_acta_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'El acta de discrepancia ya fue decidida' USING ERRCODE = 'NH020';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['estado', 'aprobada_por_id', 'aprobada_en', 'observacion']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['estado', 'aprobada_por_id', 'aprobada_en', 'observacion']) THEN
    RAISE EXCEPTION 'La discrepancia registrada es inalterable' USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "acta_transicion_trg" BEFORE UPDATE ON "acta_discrepancia"
  FOR EACH ROW EXECUTE FUNCTION nh_acta_transicion();
CREATE INDEX "acta_discrepancia_recepcion_idx" ON "acta_discrepancia" ("recepcion_id");

-- 6. Cuenta por pagar coherente
ALTER TABLE "factura_proveedor"
  ADD CONSTRAINT "cxp_valores_chk" CHECK (
    "subtotal" >= 0 AND "impuestos" >= 0 AND "retenciones" >= 0
    AND "total" = "subtotal" + "impuestos" - "retenciones"
    AND "fecha_vencimiento" >= "fecha_emision"
    AND "pronto_pago_pct" BETWEEN 0 AND 100
    AND ("pronto_pago_hasta" IS NULL OR "pronto_pago_hasta" BETWEEN "fecha_emision" AND "fecha_vencimiento"));
CREATE INDEX "factura_proveedor_recepcion_idx" ON "factura_proveedor" ("recepcion_id");

-- 7. Privilegios del rol de la aplicación
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT USAGE, SELECT ON SEQUENCE "recepcion_numero_seq" TO nohemi_app;
  END IF;
END $$;