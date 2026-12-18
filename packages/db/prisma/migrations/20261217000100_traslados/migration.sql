-- =============================================================================
-- Hito 2.4 · Traslados entre bodegas y sucursales (RF-10)
-- origen → bodega virtual EN TRÁNSITO → destino (confirmación por conteo)
-- faltantes → bodega virtual INVESTIGACIÓN + cuenta a cargo del responsable del transporte
-- =============================================================================

-- 1. Consecutivo de traslados (TR-000001) y tiempo límite parametrizado
CREATE SEQUENCE IF NOT EXISTS "traslado_numero_seq" AS bigint START 1;
INSERT INTO "parametro_sistema" ("clave", "valor", "descripcion", "actualizado_en")
VALUES ('traslados.horas_confirmacion', '48'::jsonb, 'Horas para confirmar la recepción de un traslado antes de alertarlo como vencido (RF-10)', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;

-- 2. Datos del despacho: transportista y vehículo en texto libre (sin flota registrada),
--    series que viajan, nota de anulación
ALTER TABLE "traslado"
  ADD COLUMN "transportador" VARCHAR(120),
  ADD COLUMN "vehiculo_placa" VARCHAR(10),
  ADD COLUMN "observacion" VARCHAR(300),
  ADD CONSTRAINT "traslado_sod_transporte_chk" CHECK ("recibido_por_id" IS NULL OR "recibido_por_id" <> "responsable_transporte_id"),
  ADD CONSTRAINT "traslado_recepcion_chk" CHECK (("estado" IN ('RECIBIDO', 'RECIBIDO_CON_DIFERENCIA')) = ("recibido_en" IS NOT NULL AND "recibido_por_id" IS NOT NULL)),
  ADD CONSTRAINT "traslado_limite_chk" CHECK ("limite_confirmacion" > "despachado_en");
ALTER TABLE "traslado_linea"
  ADD COLUMN "series_enviadas" VARCHAR(80)[] NOT NULL DEFAULT '{}',
  ADD COLUMN "series_recibidas" VARCHAR(80)[] NOT NULL DEFAULT '{}',
  ADD CONSTRAINT "traslado_linea_recibida_chk" CHECK ("cantidad_recibida_base" IS NULL OR "cantidad_recibida_base" <= "cantidad_enviada_base"),
  ADD CONSTRAINT "traslado_linea_costo_chk" CHECK ("costo_unitario" >= 0);
CREATE UNIQUE INDEX "traslado_linea_producto_key" ON "traslado_linea" ("traslado_id", "producto_id");
CREATE INDEX "traslado_destino_idx" ON "traslado" ("bodega_destino_id", "estado");
CREATE INDEX "traslado_origen_idx" ON "traslado" ("bodega_origen_id", "estado");

-- 3. Ciclo de vida: EN_TRANSITO → RECIBIDO | RECIBIDO_CON_DIFERENCIA | ANULADO, y nada más cambia
CREATE OR REPLACE FUNCTION nh_traslado_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" <> 'EN_TRANSITO' THEN
    RAISE EXCEPTION 'El traslado % ya fue cerrado y es inalterable', OLD."numero" USING ERRCODE = 'NH020';
  END IF;
  IF NEW."estado" NOT IN ('RECIBIDO', 'RECIBIDO_CON_DIFERENCIA', 'ANULADO') THEN
    RAISE EXCEPTION 'Transición inválida del traslado %: % → %', OLD."numero", OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['estado', 'recibido_por_id', 'recibido_en', 'observacion']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['estado', 'recibido_por_id', 'recibido_en', 'observacion']) THEN
    RAISE EXCEPTION 'El despacho del traslado % es inalterable', OLD."numero" USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "traslado_transicion_trg" BEFORE UPDATE ON "traslado"
  FOR EACH ROW EXECUTE FUNCTION nh_traslado_transicion();

-- 4. Líneas: lo despachado no cambia; lo recibido se registra una sola vez, en tránsito
CREATE OR REPLACE FUNCTION nh_traslado_linea_congelada() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  estado_t "EstadoTraslado";
BEGIN
  SELECT t."estado" INTO estado_t FROM "traslado" t WHERE t."id" = NEW."traslado_id";
  IF estado_t <> 'EN_TRANSITO' OR OLD."cantidad_recibida_base" IS NOT NULL
     OR (to_jsonb(NEW) - ARRAY['cantidad_recibida_base', 'series_recibidas']) IS DISTINCT FROM
        (to_jsonb(OLD) - ARRAY['cantidad_recibida_base', 'series_recibidas']) THEN
    RAISE EXCEPTION 'Las líneas del traslado son inalterables' USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "traslado_linea_congelada_trg" BEFORE UPDATE ON "traslado_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_traslado_linea_congelada();

-- 5. Cuenta de investigación: valor coherente y una sola resolución, con quién la tomó
ALTER TABLE "cuenta_investigacion"
  ADD COLUMN "series" VARCHAR(80)[] NOT NULL DEFAULT '{}',
  ADD COLUMN "resuelta_por_id" UUID,
  ADD COLUMN "resuelta_en" TIMESTAMPTZ(3),
  ADD CONSTRAINT "cuenta_investigacion_resuelta_por_id_fkey" FOREIGN KEY ("resuelta_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cuenta_investigacion_valores_chk" CHECK ("cantidad_base" > 0 AND "valor" >= 0),
  ADD CONSTRAINT "cuenta_investigacion_resolucion_chk" CHECK (
    ("estado" = 'PENDIENTE') = ("resuelta_por_id" IS NULL)
    AND ("resuelta_por_id" IS NULL) = ("resuelta_en" IS NULL)
    AND ("estado" = 'PENDIENTE' OR length(btrim(coalesce("resolucion", ''))) >= 10)),
  -- Quien transportó no resuelve su propio faltante
  ADD CONSTRAINT "cuenta_investigacion_sod_chk" CHECK ("resuelta_por_id" IS NULL OR "resuelta_por_id" <> "responsable_id");
CREATE OR REPLACE FUNCTION nh_cuenta_investigacion_resolucion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'La cuenta de investigación ya fue resuelta' USING ERRCODE = 'NH020';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['estado', 'resolucion', 'resuelta_por_id', 'resuelta_en']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['estado', 'resolucion', 'resuelta_por_id', 'resuelta_en']) THEN
    RAISE EXCEPTION 'El faltante registrado es inalterable' USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "cuenta_investigacion_resolucion_trg" BEFORE UPDATE ON "cuenta_investigacion"
  FOR EACH ROW EXECUTE FUNCTION nh_cuenta_investigacion_resolucion();
CREATE TRIGGER "cuenta_investigacion_sin_borrado_trg" BEFORE DELETE ON "cuenta_investigacion"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();
CREATE INDEX "cuenta_investigacion_estado_idx" ON "cuenta_investigacion" ("estado", "responsable_id");
CREATE INDEX "cuenta_investigacion_traslado_idx" ON "cuenta_investigacion" ("traslado_id");

-- 6. Una bodega virtual de cada tipo por sucursal (la API las crea al primer traslado)
CREATE UNIQUE INDEX "bodega_virtual_por_sucursal_key" ON "bodega" ("sucursal_id", "tipo") WHERE "tipo" IN ('TRANSITO', 'INVESTIGACION');
ALTER TABLE "bodega"
  ADD CONSTRAINT "bodega_virtual_chk" CHECK ("tipo" NOT IN ('TRANSITO', 'INVESTIGACION') OR ("es_virtual" AND NOT "permite_facturacion" AND NOT "permite_despacho" AND NOT "permite_recepcion"));

-- 7. Privilegios del rol de la aplicación
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT USAGE, SELECT ON SEQUENCE "traslado_numero_seq" TO nohemi_app;
  END IF;
END $$;