-- =============================================================================
-- Hito 3.4 · Custodia, vales de retiro parcial, alistamiento y portería (RF-15, CB-02, CB-07)
-- =============================================================================

-- 1. Vale de retiro parcial: numerado, con firma digital (trazo) o física y documento verificado
CREATE SEQUENCE IF NOT EXISTS "vale_retiro_seq" START 1;
ALTER TABLE "vale_retiro"
  ADD COLUMN "firma_trazo" TEXT,
  ADD COLUMN "firma_fisica" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "identificacion_verificada" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "observaciones" VARCHAR(250),
  ADD CONSTRAINT "vale_retiro_firma_chk" CHECK (
    "firma_url" IS NOT NULL OR "firma_fisica" OR ("firma_trazo" IS NOT NULL AND length("firma_trazo") BETWEEN 10 AND 60000));
CREATE INDEX "vale_retiro_factura_idx" ON "vale_retiro" ("factura_id");
CREATE TRIGGER "vale_retiro_solo_insercion_trg" BEFORE UPDATE ON "vale_retiro"
  FOR EACH ROW EXECUTE FUNCTION nh_solo_insercion();

-- 2. Orden de alistamiento: la de un vale lo referencia; ciclo de vida protegido
ALTER TABLE "orden_alistamiento"
  ADD COLUMN "vale_retiro_id" UUID UNIQUE REFERENCES "vale_retiro"("id"),
  ADD COLUMN "observaciones" VARCHAR(250),
  ADD CONSTRAINT "orden_alistamiento_tiempos_chk" CHECK (
    ("estado" IN ('PENDIENTE', 'ANULADA') OR "iniciado_en" IS NOT NULL)
    AND (("estado" IN ('ALISTADA', 'CON_FALTANTE')) = ("finalizado_en" IS NOT NULL)));
CREATE INDEX "orden_alistamiento_factura_idx" ON "orden_alistamiento" ("factura_id");

CREATE OR REPLACE FUNCTION nh_orden_alistamiento_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" IN ('ALISTADA', 'CON_FALTANTE', 'ANULADA') THEN
    RAISE EXCEPTION 'La orden de alistamiento % está % y es inalterable', OLD."numero", OLD."estado" USING ERRCODE = 'NH020';
  END IF;
  IF NEW."estado" IS DISTINCT FROM OLD."estado" AND NOT (
       (OLD."estado" = 'PENDIENTE' AND NEW."estado" IN ('EN_ALISTAMIENTO', 'ANULADA'))
    OR (OLD."estado" = 'EN_ALISTAMIENTO' AND NEW."estado" IN ('ALISTADA', 'CON_FALTANTE', 'ANULADA'))) THEN
    RAISE EXCEPTION 'Transición de alistamiento inválida: % → %', OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
  END IF;
  IF (NEW."numero", NEW."factura_id", NEW."bodega_id", NEW."vale_retiro_id", NEW."creado_en")
     IS DISTINCT FROM (OLD."numero", OLD."factura_id", OLD."bodega_id", OLD."vale_retiro_id", OLD."creado_en") THEN
    RAISE EXCEPTION 'Los datos de origen de la orden % son inmutables', OLD."numero" USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "orden_alistamiento_transicion_trg" BEFORE UPDATE ON "orden_alistamiento"
  FOR EACH ROW EXECUTE FUNCTION nh_orden_alistamiento_transicion();
CREATE TRIGGER "orden_alistamiento_sin_borrado_trg" BEFORE DELETE ON "orden_alistamiento"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();

ALTER TABLE "orden_alistamiento_linea"
  ADD CONSTRAINT "orden_alistamiento_linea_cantidades_chk" CHECK (
    "cantidad_base" > 0 AND "cantidad_alistada_base" >= 0 AND "faltante_reportado_base" >= 0
    AND "cantidad_alistada_base" + "faltante_reportado_base" <= "cantidad_base");
CREATE TRIGGER "orden_alistamiento_linea_columnas_mutables_trg" BEFORE UPDATE ON "orden_alistamiento_linea" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('cantidad_alistada_base', 'faltante_reportado_base', 'ubicacion_id');
CREATE TRIGGER "orden_alistamiento_linea_sin_borrado_trg" BEFORE DELETE ON "orden_alistamiento_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();

-- RF-15: nunca se compromete más de lo facturado pendiente. Lo comprometido es lo que está en
-- órdenes de alistamiento abiertas y en órdenes de salida aún no despachadas.
CREATE OR REPLACE FUNCTION nh_custodia_comprometida(linea uuid) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT COALESCE((
    SELECT sum(l."cantidad_base") FROM "orden_alistamiento_linea" l
    JOIN "orden_alistamiento" o ON o."id" = l."orden_id"
    WHERE l."factura_linea_id" = linea AND o."estado" IN ('PENDIENTE', 'EN_ALISTAMIENTO')), 0)
  -- Alistado que espera la planilla de despacho (domicilio): sigue comprometido hasta que salga
  + COALESCE((
    SELECT sum(l."cantidad_alistada_base") FROM "orden_alistamiento_linea" l
    JOIN "orden_alistamiento" o ON o."id" = l."orden_id"
    WHERE l."factura_linea_id" = linea AND o."estado" IN ('ALISTADA', 'CON_FALTANTE')
      AND NOT EXISTS (SELECT 1 FROM "orden_salida" s WHERE s."orden_alistamiento_id" = o."id")), 0)
  + COALESCE((
    SELECT sum(sl."cantidad_base") FROM "orden_salida_linea" sl
    JOIN "orden_salida" s ON s."id" = sl."orden_salida_id"
    WHERE sl."factura_linea_id" = linea AND s."estado" IN ('PENDIENTE_ALISTAMIENTO', 'EN_ALISTAMIENTO', 'CARGADO', 'EN_RUTA')), 0)
$$;

CREATE OR REPLACE FUNCTION nh_alistamiento_no_excede() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  c record;
BEGIN
  -- Bloquea el saldo en custodia de la línea: dos vales simultáneos no se pasan del pendiente
  SELECT * INTO c FROM "custodia_saldo" WHERE "factura_linea_id" = NEW."factura_linea_id" FOR UPDATE;
  IF c IS NULL THEN
    RAISE EXCEPTION 'La línea de factura no tiene mercancía en custodia' USING ERRCODE = 'NH080';
  END IF;
  IF c."cantidad_entregada" + c."cantidad_cancelada" + nh_custodia_comprometida(NEW."factura_linea_id") + NEW."cantidad_base" > c."cantidad_facturada" THEN
    RAISE EXCEPTION 'Se intenta entregar más de lo facturado pendiente' USING ERRCODE = 'NH090';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "orden_alistamiento_linea_no_excede_trg" BEFORE INSERT ON "orden_alistamiento_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_alistamiento_no_excede();

-- 3. Orden de salida: numerada OS-000001, una por orden de alistamiento; un retiro solo se
--    entrega pasando por portería
CREATE SEQUENCE IF NOT EXISTS "orden_salida_seq" START 1;
CREATE UNIQUE INDEX "orden_salida_alistamiento_key" ON "orden_salida" ("orden_alistamiento_id") WHERE "orden_alistamiento_id" IS NOT NULL;
CREATE INDEX "orden_salida_factura_idx" ON "orden_salida" ("factura_id");
ALTER TABLE "orden_salida"
  ADD CONSTRAINT "orden_salida_retiro_porteria_chk" CHECK ("tipo" = 'DOMICILIO' OR "estado" <> 'ENTREGADO' OR "porteria_escaneado_en" IS NOT NULL);
ALTER TABLE "orden_salida_linea"
  ADD CONSTRAINT "orden_salida_linea_cantidades_chk" CHECK (
    "cantidad_base" > 0 AND ("cantidad_entregada_base" IS NULL OR "cantidad_entregada_base" BETWEEN 0 AND "cantidad_base"));
CREATE TRIGGER "orden_salida_linea_columnas_mutables_trg" BEFORE UPDATE ON "orden_salida_linea" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('cantidad_entregada_base');
CREATE TRIGGER "orden_salida_linea_sin_borrado_trg" BEFORE DELETE ON "orden_salida_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();

-- 4. Política de almacenamiento: alerta de saldos en custodia antiguos
INSERT INTO "parametro_sistema" ("clave", "valor", "descripcion", "actualizado_en") VALUES
  ('custodia.dias_alerta', '60', 'Días en custodia a partir de los cuales el saldo pendiente se alerta (RF-15)', now())
ON CONFLICT ("clave") DO NOTHING;

-- 5. Privilegios del rol de la aplicación
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT USAGE, SELECT ON SEQUENCE "vale_retiro_seq", "orden_salida_seq" TO nohemi_app;
  END IF;
END $$;