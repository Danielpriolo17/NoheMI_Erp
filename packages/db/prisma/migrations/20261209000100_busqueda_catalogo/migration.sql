-- =============================================================================
-- Hito 2.1 · Búsqueda de catálogo (RF-05, RNF-01)
-- El texto de búsqueda incluye ahora la ruta completa de la categoría (Eléctricos ›
-- Cables › Encauchetados) y los valores de los atributos técnicos (calibre,
-- diámetro, amperaje…), además de SKU, nombre, referencia y marca.
-- =============================================================================

CREATE OR REPLACE FUNCTION nh_producto_texto_busqueda() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  marca text;
  categoria text;
  atributos text;
BEGIN
  SELECT m."nombre" INTO marca FROM "marca" m WHERE m."id" = NEW."marca_id";
  WITH RECURSIVE ruta AS (
    SELECT c."nombre", c."padre_id", 1 AS nivel FROM "categoria" c WHERE c."id" = NEW."categoria_id"
    UNION ALL
    SELECT c."nombre", c."padre_id", r.nivel + 1 FROM "categoria" c JOIN ruta r ON c."id" = r."padre_id" WHERE r.nivel < 10
  )
  SELECT string_agg(ruta."nombre", ' ') INTO categoria FROM ruta;
  SELECT string_agg(a.value, ' ') INTO atributos FROM jsonb_each_text(NEW."atributos") a;
  NEW."texto_busqueda" := nh_normalizar_busqueda(concat_ws(' ',
    NEW."sku", NEW."nombre", NEW."referencia_fabricante", marca, categoria, atributos));
  RETURN NEW;
END $$;

DROP TRIGGER "producto_texto_busqueda_trg" ON "producto";
CREATE TRIGGER "producto_texto_busqueda_trg"
  BEFORE INSERT OR UPDATE OF "sku", "nombre", "referencia_fabricante", "marca_id", "categoria_id", "atributos"
  ON "producto" FOR EACH ROW EXECUTE FUNCTION nh_producto_texto_busqueda();

-- Renombrar una marca, o renombrar o mover una categoría, refresca el texto de
-- búsqueda de los productos afectados (en el caso de la categoría, de todo su subárbol)
CREATE OR REPLACE FUNCTION nh_refrescar_busqueda_por_marca() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "producto" SET "marca_id" = "marca_id" WHERE "marca_id" = NEW."id";
  RETURN NULL;
END $$;
CREATE TRIGGER "marca_refrescar_busqueda_trg" AFTER UPDATE OF "nombre" ON "marca"
  FOR EACH ROW WHEN (OLD."nombre" IS DISTINCT FROM NEW."nombre")
  EXECUTE FUNCTION nh_refrescar_busqueda_por_marca();

CREATE OR REPLACE FUNCTION nh_refrescar_busqueda_por_categoria() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  WITH RECURSIVE subarbol AS (
    SELECT NEW."id" AS id, 1 AS nivel
    UNION ALL
    SELECT c."id", s.nivel + 1 FROM "categoria" c JOIN subarbol s ON c."padre_id" = s.id WHERE s.nivel < 10
  )
  UPDATE "producto" SET "categoria_id" = "categoria_id" WHERE "categoria_id" IN (SELECT id FROM subarbol);
  RETURN NULL;
END $$;
CREATE TRIGGER "categoria_refrescar_busqueda_trg" AFTER UPDATE OF "nombre", "padre_id" ON "categoria"
  FOR EACH ROW WHEN (OLD."nombre" IS DISTINCT FROM NEW."nombre" OR OLD."padre_id" IS DISTINCT FROM NEW."padre_id")
  EXECUTE FUNCTION nh_refrescar_busqueda_por_categoria();

-- Recalcula los productos existentes con la nueva definición
UPDATE "producto" SET "atributos" = "atributos";