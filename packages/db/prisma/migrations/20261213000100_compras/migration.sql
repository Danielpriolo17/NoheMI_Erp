-- =============================================================================
-- Hito 2.3-A · Proveedores y órdenes de compra (RF-08, Principio Rector Antifraude)
-- =============================================================================

-- 1. Consecutivo de órdenes de compra (OC-000001)
CREATE SEQUENCE IF NOT EXISTS "orden_compra_numero_seq" AS bigint START 1;

-- 2. Condiciones comerciales coherentes del proveedor (el NIT y su DV los valida la API:
--    hay terceros históricos de pruebas sin DV)
ALTER TABLE "tercero"
  ADD CONSTRAINT "tercero_numero_chk" CHECK (length(btrim("numero_identificacion")) >= 3);
ALTER TABLE "proveedor"
  ADD CONSTRAINT "proveedor_condiciones_chk" CHECK (
    "plazo_dias" BETWEEN 0 AND 365 AND "tiempo_entrega_dias" BETWEEN 0 AND 365
    AND "descuento_pactado_pct" BETWEEN 0 AND 100 AND "pronto_pago_pct" BETWEEN 0 AND 100
    AND "pronto_pago_dias" BETWEEN 0 AND "plazo_dias"
    AND ("pronto_pago_pct" = 0) = ("pronto_pago_dias" = 0));
ALTER TABLE "proveedor_producto"
  ADD CONSTRAINT "proveedor_producto_chk" CHECK ("ultimo_costo" >= 0 AND "tiempo_entrega_dias" >= 0);

-- 3. Ciclo de vida de la OC
--    BORRADOR → APROBADA | ANULADA
--    APROBADA → RECIBIDA_PARCIAL | RECIBIDA | CERRADA | ANULADA (anular solo si nada se recibió)
--    RECIBIDA_PARCIAL → RECIBIDA | CERRADA
--    Aprobada, la OC es un compromiso con el proveedor: su encabezado ya no cambia.
-- Datos previos (pruebas de invariantes del Hito 1): fecha de aprobación faltante, y órdenes
-- sin líneas que no deben aparecer como mercancía por recibir
UPDATE "orden_compra" SET "aprobada_en" = "creado_en" WHERE "aprobada_por_id" IS NOT NULL AND "aprobada_en" IS NULL;
UPDATE "orden_compra" oc SET "estado" = 'ANULADA', "observaciones" = 'Orden de prueba sin líneas: anulada por la migración del Hito 2.3-A'
 WHERE oc."estado" <> 'ANULADA' AND NOT EXISTS (SELECT 1 FROM "orden_compra_linea" l WHERE l."orden_compra_id" = oc."id");
ALTER TABLE "orden_compra"
  ADD CONSTRAINT "oc_totales_chk" CHECK ("subtotal" >= 0 AND "impuestos" >= 0 AND "total" = "subtotal" + "impuestos"),
  ADD CONSTRAINT "oc_fecha_esperada_chk" CHECK ("fecha_esperada" IS NULL OR "fecha_esperada" >= "fecha"),
  ADD CONSTRAINT "oc_aprobacion_chk" CHECK (("aprobada_por_id" IS NULL) = ("aprobada_en" IS NULL));

CREATE OR REPLACE FUNCTION nh_orden_compra_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  permitidas text[] := ARRAY['estado', 'actualizado_en'];
  k text;
BEGIN
  IF OLD."estado" <> NEW."estado" AND NOT (
       (OLD."estado" = 'BORRADOR' AND NEW."estado" IN ('APROBADA', 'ANULADA'))
    OR (OLD."estado" = 'APROBADA' AND NEW."estado" IN ('RECIBIDA_PARCIAL', 'RECIBIDA', 'CERRADA', 'ANULADA'))
    OR (OLD."estado" = 'RECIBIDA_PARCIAL' AND NEW."estado" IN ('RECIBIDA', 'CERRADA'))) THEN
    RAISE EXCEPTION 'Transición inválida de la OC %: % → %', OLD."numero", OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
  END IF;
  IF NEW."estado" = 'APROBADA' AND OLD."estado" = 'BORRADOR' THEN
    IF NEW."aprobada_por_id" IS NULL THEN
      RAISE EXCEPTION 'La OC % se aprueba con el registro de quién la aprobó', OLD."numero" USING ERRCODE = 'NH080';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "orden_compra_linea" l WHERE l."orden_compra_id" = NEW."id") THEN
      RAISE EXCEPTION 'La OC % no tiene líneas', OLD."numero" USING ERRCODE = 'NH080';
    END IF;
    permitidas := permitidas || ARRAY['aprobada_por_id', 'aprobada_en'];
  END IF;
  IF NEW."estado" = 'ANULADA' AND OLD."estado" = 'APROBADA' AND EXISTS (
      SELECT 1 FROM "recepcion" r WHERE r."orden_compra_id" = NEW."id" AND r."estado" <> 'RECHAZADA') THEN
    RAISE EXCEPTION 'La OC % ya tiene recepciones: ciérrela en lugar de anularla', OLD."numero" USING ERRCODE = 'NH080';
  END IF;
  -- Fuera del borrador, solo cambian el estado y las observaciones de cierre o anulación
  IF OLD."estado" <> 'BORRADOR' THEN
    permitidas := permitidas || ARRAY['observaciones'];
    FOR k IN SELECT jsonb_object_keys(to_jsonb(NEW)) LOOP
      IF NOT (k = ANY (permitidas)) AND (to_jsonb(OLD) -> k) IS DISTINCT FROM (to_jsonb(NEW) -> k) THEN
        RAISE EXCEPTION 'La OC % ya fue aprobada: % es inalterable', OLD."numero", k USING ERRCODE = 'NH020';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "orden_compra_transicion_trg" BEFORE UPDATE ON "orden_compra"
  FOR EACH ROW EXECUTE FUNCTION nh_orden_compra_transicion();
CREATE TRIGGER "orden_compra_sin_borrado_trg" BEFORE DELETE ON "orden_compra"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();

-- 4. Líneas: se editan solo en borrador; aprobada, únicamente avanza lo recibido
CREATE OR REPLACE FUNCTION nh_orden_compra_linea_congelada() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  estado_oc "EstadoOrdenCompra";
  fila "orden_compra_linea";
BEGIN
  fila := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  SELECT oc."estado" INTO estado_oc FROM "orden_compra" oc WHERE oc."id" = fila."orden_compra_id";
  IF estado_oc = 'BORRADOR' THEN
    RETURN fila;
  END IF;
  IF TG_OP = 'UPDATE' AND estado_oc IN ('APROBADA', 'RECIBIDA_PARCIAL')
     AND (to_jsonb(NEW) - 'cantidad_recibida_base') = (to_jsonb(OLD) - 'cantidad_recibida_base') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'La OC está % y sus líneas son inalterables', estado_oc USING ERRCODE = 'NH020';
END $$;
CREATE TRIGGER "orden_compra_linea_congelada_trg" BEFORE INSERT OR UPDATE OR DELETE ON "orden_compra_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_orden_compra_linea_congelada();
ALTER TABLE "orden_compra_linea"
  ADD CONSTRAINT "oc_linea_producto_unica" UNIQUE ("orden_compra_id", "producto_id");

-- 5. Consultas: bandeja de OC por estado y bodega
CREATE INDEX "orden_compra_estado_idx" ON "orden_compra" ("estado", "bodega_id", "fecha");
CREATE INDEX "proveedor_producto_producto_idx" ON "proveedor_producto" ("producto_id");

-- 6. Privilegios del rol de la aplicación
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT USAGE, SELECT ON SEQUENCE "orden_compra_numero_seq" TO nohemi_app;
    GRANT DELETE ON "orden_compra_linea" TO nohemi_app;
  END IF;
END $$;