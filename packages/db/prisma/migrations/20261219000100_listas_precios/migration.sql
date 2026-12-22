-- =============================================================================
-- Hito 3.1-A · Listas de precios, descuentos por volumen y piso de margen mínimo (RF-12)
-- =============================================================================

-- 1. Lista de precios: una es la predeterminada (público de mostrador y respaldo cuando la
--    lista del cliente no tiene precio para un producto).
ALTER TABLE "lista_precio"
  ADD COLUMN "es_predeterminada" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "descripcion" VARCHAR(200),
  ADD COLUMN "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  ADD COLUMN "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT now();
ALTER TABLE "lista_precio"
  ADD CONSTRAINT "lista_precio_predeterminada_chk" CHECK (NOT "es_predeterminada" OR "estado" = 'ACTIVO'),
  ADD CONSTRAINT "lista_precio_codigo_chk" CHECK ("codigo" ~ '^[A-Z0-9_-]{2,20}$');
CREATE UNIQUE INDEX "lista_precio_predeterminada_key" ON "lista_precio" ("es_predeterminada") WHERE "es_predeterminada";

-- Las pruebas de la base de datos dejaban listas «Mostrador» sin precios: se inactivan
UPDATE "lista_precio" lp SET "estado" = 'INACTIVO'
WHERE lp."nombre" = 'Mostrador' AND lp."codigo" ~ '^LP[0-9A-F]{8}$'
  AND NOT EXISTS (SELECT 1 FROM "lista_precio_item" i WHERE i."lista_precio_id" = lp."id");

INSERT INTO "lista_precio" ("id", "codigo", "nombre", "segmento", "es_predeterminada", "descripcion") VALUES
  (gen_random_uuid(), 'MOSTRADOR', 'Mostrador', 'MOSTRADOR', true, 'Público general y respaldo de las demás listas'),
  (gen_random_uuid(), 'MAYORISTA', 'Mayorista', 'MAYORISTA', false, 'Ferreterías y revendedores'),
  (gen_random_uuid(), 'CONTRATISTA', 'Contratistas y maestros de obra', 'CONTRATISTA', false, 'Constructoras, contratistas y maestros de obra')
ON CONFLICT ("codigo") DO NOTHING;
UPDATE "lista_precio" SET "es_predeterminada" = true
WHERE "codigo" = 'MOSTRADOR' AND NOT EXISTS (SELECT 1 FROM "lista_precio" WHERE "es_predeterminada");

-- 2. Precio por presentación de venta, sin IVA: quién lo fijó y desde cuándo
ALTER TABLE "lista_precio_item" ADD COLUMN "actualizado_por_id" UUID;
ALTER TABLE "lista_precio_item" ADD CONSTRAINT "lista_precio_item_actualizado_por_id_fkey"
  FOREIGN KEY ("actualizado_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "lista_precio_item" ADD CONSTRAINT "lista_precio_item_precio_chk" CHECK ("precio" > 0);
CREATE INDEX "lista_precio_item_producto_unidad_idx" ON "lista_precio_item" ("producto_unidad_id");

-- 3. Historial de precios: cada cambio queda registrado y no se modifica ni se borra
CREATE TABLE "precio_historial" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "lista_precio_id" UUID NOT NULL,
  "producto_unidad_id" UUID NOT NULL,
  "precio_anterior" DECIMAL(18,6),
  "precio_nuevo" DECIMAL(18,6),
  "origen" VARCHAR(40) NOT NULL,
  "usuario_id" UUID NOT NULL,
  "en" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT "precio_historial_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "precio_historial_cambio_chk" CHECK ("precio_anterior" IS DISTINCT FROM "precio_nuevo"),
  CONSTRAINT "precio_historial_origen_chk" CHECK ("origen" IN ('MANUAL', 'AJUSTE_PORCENTAJE', 'COPIA_LISTA', 'POR_MARGEN'))
);
ALTER TABLE "precio_historial"
  ADD CONSTRAINT "precio_historial_lista_precio_id_fkey" FOREIGN KEY ("lista_precio_id") REFERENCES "lista_precio"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "precio_historial_producto_unidad_id_fkey" FOREIGN KEY ("producto_unidad_id") REFERENCES "producto_unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "precio_historial_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "precio_historial_item_idx" ON "precio_historial" ("lista_precio_id", "producto_unidad_id", "en" DESC);
CREATE TRIGGER "precio_historial_solo_insercion_trg" BEFORE UPDATE ON "precio_historial"
  FOR EACH ROW EXECUTE FUNCTION nh_solo_insercion();
CREATE TRIGGER "precio_historial_sin_borrado_trg" BEFORE DELETE ON "precio_historial"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();

-- 4. Descuento por volumen: por producto, por categoría (incluye subcategorías) o para toda la
--    lista; desde una cantidad mínima en unidad base.
ALTER TABLE "escala_descuento" ADD COLUMN "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT now();
ALTER TABLE "escala_descuento"
  ADD CONSTRAINT "escala_descuento_valores_chk" CHECK ("cantidad_minima_base" > 0 AND "descuento_pct" > 0 AND "descuento_pct" <= 90),
  ADD CONSTRAINT "escala_descuento_alcance_chk" CHECK ("producto_id" IS NULL OR "categoria_id" IS NULL);
CREATE UNIQUE INDEX "escala_descuento_tramo_key" ON "escala_descuento" (
  "lista_precio_id",
  coalesce("producto_id", '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce("categoria_id", '00000000-0000-0000-0000-000000000000'::uuid),
  "cantidad_minima_base");

-- 5. Descuento manual que el vendedor o el cajero aplican sin autorización de supervisor
INSERT INTO "parametro_sistema" ("clave", "valor", "descripcion", "actualizado_en") VALUES
  ('ventas.descuento_libre_pct', '5', 'Descuento manual máximo sin autorización de supervisor (%)', now())
ON CONFLICT ("clave") DO NOTHING;

-- 6. Las pruebas de la base de datos dejaban productos, categorías y sedes activas que
--    aparecían en el catálogo y ahora en las listas de precios: se inactivan.
UPDATE "producto" p SET "estado" = 'INACTIVO'
FROM "categoria" c
WHERE c."id" = p."categoria_id" AND c."nombre" = 'Cat' AND c."codigo" ~ '^C[0-9A-F]{8}$'
  AND p."sku" ~ '^SKU-[0-9A-F]{8}$' AND p."estado" = 'ACTIVO';
UPDATE "categoria" SET "estado" = 'INACTIVO' WHERE "nombre" = 'Cat' AND "codigo" ~ '^C[0-9A-F]{8}$' AND "estado" = 'ACTIVO';
UPDATE "terminal" SET "estado" = 'INACTIVO' WHERE "nombre" = 'Caja 1' AND "codigo" ~ '^T[0-9A-F]{8}$' AND "estado" = 'ACTIVO';
UPDATE "bodega" SET "estado" = 'INACTIVO' WHERE "nombre" = 'Mostrador' AND "codigo" ~ '^B[0-9A-F]{8}$' AND "estado" = 'ACTIVO';
UPDATE "sucursal" SET "estado" = 'INACTIVO' WHERE "nombre" = 'Sede' AND "codigo" ~ '^S[0-9A-F]{8}$' AND "estado" = 'ACTIVO';

-- 7. Privilegios: el historial solo se inserta; un precio o un descuento se pueden retirar
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT SELECT, INSERT ON "precio_historial" TO nohemi_app;
    GRANT DELETE ON "lista_precio_item", "escala_descuento" TO nohemi_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_bi') THEN
    GRANT SELECT ON "precio_historial" TO nohemi_bi;
  END IF;
END $$;