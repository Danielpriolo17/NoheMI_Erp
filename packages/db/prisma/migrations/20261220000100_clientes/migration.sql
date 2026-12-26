-- =============================================================================
-- Hito 3.1-B · Clientes, obras, personas autorizadas y cupos de crédito (RF-12)
-- =============================================================================

-- 1. Cliente: quién lo creó (el vendedor edita solo sus clientes) y bloqueo de crédito
--    con motivo, fecha y responsable.
ALTER TABLE "cliente"
  ADD COLUMN "creado_por_id" UUID,
  ADD COLUMN "bloqueo_motivo" VARCHAR(250),
  ADD COLUMN "bloqueado_en" TIMESTAMPTZ(3),
  ADD COLUMN "bloqueado_por_id" UUID;
UPDATE "cliente" c SET "creado_por_id" = t."creado_por_id" FROM "tercero" t WHERE t."id" = c."tercero_id";
ALTER TABLE "cliente" ALTER COLUMN "creado_por_id" SET NOT NULL;
ALTER TABLE "cliente"
  ADD CONSTRAINT "cliente_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cliente_bloqueado_por_id_fkey" FOREIGN KEY ("bloqueado_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  -- El bloqueo siempre lleva motivo, fecha y responsable; sin bloqueo no quedan rastros sueltos
  ADD CONSTRAINT "cliente_bloqueo_chk" CHECK (
    ("bloqueado_mora" AND "bloqueo_motivo" IS NOT NULL AND "bloqueado_en" IS NOT NULL AND "bloqueado_por_id" IS NOT NULL)
    OR (NOT "bloqueado_mora" AND "bloqueo_motivo" IS NULL AND "bloqueado_en" IS NULL AND "bloqueado_por_id" IS NULL)
  ),
  ADD CONSTRAINT "cliente_credito_limites_chk" CHECK ("plazo_dias" <= 365 AND "dias_gracia" <= 180),
  -- Con cupo hay plazo, y sin cupo el cliente es de contado
  ADD CONSTRAINT "cliente_credito_coherente_chk" CHECK (("cupo_credito" > 0) = ("plazo_dias" > 0));
CREATE INDEX "cliente_vendedor_id_idx" ON "cliente" ("vendedor_id");
CREATE INDEX "cliente_lista_precio_id_idx" ON "cliente" ("lista_precio_id");

-- 2. Obras y direcciones de entrega: ciudad, contacto en la obra e indicaciones para el conductor
ALTER TABLE "cliente_direccion"
  ADD COLUMN "ciudad" VARCHAR(80),
  ADD COLUMN "contacto" VARCHAR(120),
  ADD COLUMN "telefono" VARCHAR(40),
  ADD COLUMN "indicaciones" VARCHAR(250),
  ADD COLUMN "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT now();
ALTER TABLE "cliente_direccion"
  ADD CONSTRAINT "cliente_direccion_textos_chk" CHECK (length(btrim("nombre_obra")) >= 3 AND length(btrim("direccion")) >= 5),
  ADD CONSTRAINT "cliente_direccion_coordenadas_chk" CHECK (
    ("latitud" IS NULL AND "longitud" IS NULL)
    OR ("latitud" BETWEEN -90 AND 90 AND "longitud" BETWEEN -180 AND 180)
  );
CREATE INDEX "cliente_direccion_cliente_id_idx" ON "cliente_direccion" ("cliente_id");
-- Dos obras activas del mismo cliente no se llaman igual
CREATE UNIQUE INDEX "cliente_direccion_obra_key" ON "cliente_direccion" ("cliente_id", lower(btrim("nombre_obra"))) WHERE "estado" = 'ACTIVO';

-- 3. Personas autorizadas para retirar material (RF-15): cargo o relación con el cliente
ALTER TABLE "persona_autorizada"
  ADD COLUMN "cargo" VARCHAR(80),
  ADD COLUMN "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT now();
ALTER TABLE "persona_autorizada"
  ADD CONSTRAINT "persona_autorizada_textos_chk" CHECK (length(btrim("nombre")) >= 3 AND "numero_identificacion" ~ '^[A-Z0-9-]{3,20}$');

-- 4. Búsqueda de clientes por nombre sin tildes ni mayúsculas
CREATE INDEX "tercero_busqueda_trgm_idx" ON "tercero" USING gin (nh_normalizar_busqueda("razon_social") gin_trgm_ops);

-- 5. Las pruebas de la base de datos dejaban clientes «Cliente Mostrador» activos: se inactivan
UPDATE "cliente" c SET "estado" = 'INACTIVO'
FROM "tercero" t
WHERE t."id" = c."tercero_id" AND t."razon_social" = 'Cliente Mostrador' AND t."tipo_identificacion" = 'CC'
  AND t."numero_identificacion" ~ '^[0-9A-F]{8}$' AND c."estado" = 'ACTIVO';

-- 6. Los usuarios que crean las pruebas e2e de la API («Prueba CAJERO», «Prueba VENDEDOR»…)
--    quedaban activos y aparecían como vendedores asignables: se inactivan (no se borran).
UPDATE "usuario" SET "estado" = 'INACTIVO'
WHERE "estado" = 'ACTIVO'
  AND ("nombre_completo" LIKE 'Prueba %' OR "nombre_completo" = 'Usuario con clave temporal')
  AND "username" ~ '^[a-z0-9]{2,6}_[0-9a-f]{8}$';