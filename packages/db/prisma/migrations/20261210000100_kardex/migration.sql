-- =============================================================================
-- Hito 2.2-A · Kardex valorizado, ajustes de inventario y trazabilidad de series
-- (RF-06, RF-09, RF-11, CB-02, CB-04)
-- =============================================================================

-- 1. Motivo de la carga de saldos iniciales al arrancar el sistema
ALTER TYPE "MotivoAjuste" ADD VALUE IF NOT EXISTS 'INVENTARIO_INICIAL';

-- 2. Consecutivo de ajustes (AJ-000001): sin huecos por reintentos de la API
CREATE SEQUENCE IF NOT EXISTS "ajuste_numero_seq" AS bigint START 1;

-- 3. Una línea de ajuste lleva los números de serie que entran o salen. El costo puede
--    quedar por asignar en la propuesta (quien cuenta no ve costos): lo fija quien aprueba.
ALTER TABLE "ajuste_linea" ADD COLUMN "series" VARCHAR(80)[] NOT NULL DEFAULT '{}';
ALTER TABLE "ajuste_linea" ALTER COLUMN "costo_unitario" DROP NOT NULL;
ALTER TABLE "ajuste_linea"
  ADD CONSTRAINT "ajuste_linea_cantidad_chk" CHECK ("cantidad_base" <> 0),
  ADD CONSTRAINT "ajuste_linea_costo_chk" CHECK ("costo_unitario" IS NULL OR "costo_unitario" >= 0);
-- Aprobado = todas sus líneas valorizadas
CREATE OR REPLACE FUNCTION nh_ajuste_valorizado() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."estado" = 'APROBADO' AND OLD."estado" = 'PENDIENTE' AND EXISTS (
      SELECT 1 FROM "ajuste_linea" l WHERE l."ajuste_id" = NEW."id" AND l."costo_unitario" IS NULL) THEN
    RAISE EXCEPTION 'El ajuste % tiene líneas sin costo: no se puede aprobar', NEW."numero" USING ERRCODE = 'NH080';
  END IF;
  RETURN NEW;
END $$;
-- Una vez decidido el ajuste, sus líneas ya no cambian (el costo se fija al aprobar)
CREATE OR REPLACE FUNCTION nh_ajuste_linea_congelada() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ajuste_inventario" a WHERE a."id" = OLD."ajuste_id" AND a."estado" <> 'PENDIENTE') THEN
    RAISE EXCEPTION 'El ajuste ya fue decidido: sus líneas son inalterables' USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "ajuste_linea_congelada_trg" BEFORE UPDATE ON "ajuste_linea"
  FOR EACH ROW EXECUTE FUNCTION nh_ajuste_linea_congelada();

-- Ciclo de vida del ajuste: PENDIENTE → APROBADO | RECHAZADO | ANULADO, sin vuelta atrás
CREATE OR REPLACE FUNCTION nh_ajuste_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" <> NEW."estado" AND OLD."estado" <> 'PENDIENTE' THEN
    RAISE EXCEPTION 'Transición inválida del ajuste %: % → %', OLD."numero", OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
  END IF;
  IF NEW."estado" = 'APROBADO' AND NEW."aprobado_en" IS NULL THEN
    RAISE EXCEPTION 'Un ajuste aprobado registra fecha de aprobación' USING ERRCODE = 'NH080';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "ajuste_transicion_trg" BEFORE UPDATE ON "ajuste_inventario"
  FOR EACH ROW EXECUTE FUNCTION nh_ajuste_transicion();
CREATE TRIGGER "ajuste_valorizado_trg" BEFORE UPDATE ON "ajuste_inventario"
  FOR EACH ROW EXECUTE FUNCTION nh_ajuste_valorizado();

-- 4. Bitácora inalterable de cada número de serie (certificado de trazabilidad RF-09)
CREATE TABLE "serie_movimiento" (
  "id"               BIGSERIAL NOT NULL,
  "serie_id"         UUID NOT NULL,
  "estado_anterior"  "EstadoSerie",
  "estado_nuevo"     "EstadoSerie" NOT NULL,
  "bodega_id"        UUID,
  "documento_tipo"   "TipoDocumento" NOT NULL,
  "documento_id"     UUID NOT NULL,
  "documento_numero" VARCHAR(40) NOT NULL,
  "usuario_id"       UUID NOT NULL,
  "creado_en"        TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "serie_movimiento_pkey" PRIMARY KEY ("id")
);
-- Llaves foráneas con la convención de Prisma (sin deriva frente a schema.prisma)
ALTER TABLE "serie_movimiento" ADD CONSTRAINT "serie_movimiento_serie_id_fkey" FOREIGN KEY ("serie_id") REFERENCES "serie"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "serie_movimiento" ADD CONSTRAINT "serie_movimiento_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "bodega"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "serie_movimiento" ADD CONSTRAINT "serie_movimiento_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "serie_movimiento_serie_idx" ON "serie_movimiento" ("serie_id", "id");
CREATE INDEX "serie_movimiento_documento_idx" ON "serie_movimiento" ("documento_tipo", "documento_id");
CREATE TRIGGER "serie_movimiento_sin_borrado_trg" BEFORE DELETE ON "serie_movimiento"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();
CREATE TRIGGER "serie_movimiento_solo_insercion_trg" BEFORE UPDATE ON "serie_movimiento"
  FOR EACH ROW EXECUTE FUNCTION nh_solo_insercion();

-- 5. El Kardex actualiza el CPP y el último costo del producto en cada movimiento: eso no es
--    una edición del maestro y no debe invalidar la ficha que otro usuario está editando
--    (bloqueo optimista del Hito 2.1-A).
CREATE OR REPLACE FUNCTION nh_incrementar_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."version" <> OLD."version" THEN
    RAISE EXCEPTION 'version es administrada por la base de datos' USING ERRCODE = 'NH020';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['cpp', 'costo_ultimo', 'actualizado_en']) = (to_jsonb(OLD) - ARRAY['cpp', 'costo_ultimo', 'actualizado_en']) THEN
    RETURN NEW;
  END IF;
  NEW."version" := OLD."version" + 1;
  RETURN NEW;
END $$;

-- 6. Consulta del Kardex por producto, bodega y fecha
CREATE INDEX "kardex_producto_fecha_idx" ON "kardex_movimiento" ("producto_id", "bodega_id", "fecha_contable", "id");

-- 7. Privilegios del rol de la aplicación sobre lo nuevo
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT SELECT, INSERT ON "serie_movimiento" TO nohemi_app;
    GRANT USAGE, SELECT ON SEQUENCE "serie_movimiento_id_seq", "ajuste_numero_seq" TO nohemi_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_bi') THEN
    GRANT SELECT ON "serie_movimiento" TO nohemi_bi;
  END IF;
END $$;