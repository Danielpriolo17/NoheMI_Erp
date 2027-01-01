-- =============================================================================
-- Hito 3.5-A · Rutas de reparto, capacidad de carga, cargue y salida por portería (RF-16, CB-07)
-- =============================================================================

-- 1. Zonas de reparto: se inactivan, nunca se borran; tarifa de flete no negativa
ALTER TABLE "zona"
  ADD COLUMN "estado" "EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
  ADD CONSTRAINT "zona_tarifa_chk" CHECK ("tarifa_flete_base" >= 0),
  ADD CONSTRAINT "zona_codigo_chk" CHECK ("codigo" ~ '^[A-Z0-9-]{2,20}$');
CREATE INDEX "zona_sucursal_idx" ON "zona" ("sucursal_id");

-- 2. Vehículos: placa colombiana, capacidad positiva y transportador obligatorio si es tercerizado
ALTER TABLE "vehiculo"
  ADD COLUMN "descripcion" VARCHAR(80),
  ADD COLUMN "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  ADD CONSTRAINT "vehiculo_placa_chk" CHECK ("placa" ~ '^[A-Z]{3}[0-9]{2}[0-9A-Z]$'),
  ADD CONSTRAINT "vehiculo_capacidad_chk" CHECK ("capacidad_kg" > 0 AND "capacidad_m3" > 0),
  ADD CONSTRAINT "vehiculo_transportador_chk" CHECK ("tipo" = 'PROPIO' OR "transportador_id" IS NOT NULL);

-- 3. Ruta (planilla de reparto): sede, cargue, salida y anulación con su responsable
CREATE SEQUENCE IF NOT EXISTS "ruta_seq" START 1;
ALTER TABLE "ruta"
  ADD COLUMN "sucursal_id" UUID NOT NULL REFERENCES "sucursal"("id"),
  ADD COLUMN "observaciones" VARCHAR(250),
  ADD COLUMN "cargue_en" TIMESTAMPTZ(3),
  ADD COLUMN "cargue_por_id" UUID REFERENCES "usuario"("id"),
  ADD COLUMN "salio_en" TIMESTAMPTZ(3),
  ADD COLUMN "finalizada_en" TIMESTAMPTZ(3),
  ADD COLUMN "anulada_en" TIMESTAMPTZ(3),
  ADD COLUMN "anulada_por_id" UUID REFERENCES "usuario"("id"),
  ADD COLUMN "anulada_motivo" VARCHAR(250),
  ADD COLUMN "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  ADD CONSTRAINT "ruta_totales_chk" CHECK ("peso_total_kg" >= 0 AND "volumen_total_m3" >= 0),
  ADD CONSTRAINT "ruta_cargue_chk" CHECK (
    ("estado" IN ('PLANEADA', 'ANULADA')) OR ("cargue_en" IS NOT NULL AND "cargue_por_id" IS NOT NULL)),
  ADD CONSTRAINT "ruta_salida_chk" CHECK ("estado" NOT IN ('EN_RUTA', 'FINALIZADA') OR "salio_en" IS NOT NULL),
  ADD CONSTRAINT "ruta_finalizada_chk" CHECK (("estado" = 'FINALIZADA') = ("finalizada_en" IS NOT NULL)),
  ADD CONSTRAINT "ruta_anulacion_chk" CHECK (
    ("estado" = 'ANULADA') = ("anulada_en" IS NOT NULL AND "anulada_por_id" IS NOT NULL AND length(trim("anulada_motivo")) >= 5));
CREATE INDEX "ruta_sucursal_estado_idx" ON "ruta" ("sucursal_id", "estado");
-- Un vehículo y un conductor no pueden estar cargando o en ruta en dos planillas a la vez
CREATE UNIQUE INDEX "ruta_vehiculo_activo_key" ON "ruta" ("vehiculo_id") WHERE "estado" IN ('EN_CARGUE', 'EN_RUTA');
CREATE UNIQUE INDEX "ruta_conductor_activo_key" ON "ruta" ("conductor_id") WHERE "estado" IN ('EN_CARGUE', 'EN_RUTA');

-- 3.1 Nace planeada y vacía; el vehículo y el conductor deben estar activos
CREATE OR REPLACE FUNCTION nh_ruta_insercion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."estado" <> 'PLANEADA' OR NEW."peso_total_kg" <> 0 OR NEW."volumen_total_m3" <> 0 THEN
    RAISE EXCEPTION 'Una ruta nace planeada y sin entregas' USING ERRCODE = 'NH080';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "vehiculo" v WHERE v."id" = NEW."vehiculo_id" AND v."estado" = 'ACTIVO') THEN
    RAISE EXCEPTION 'El vehículo no está activo' USING ERRCODE = 'NH080';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "usuario" u WHERE u."id" = NEW."conductor_id" AND u."estado" = 'ACTIVO') THEN
    RAISE EXCEPTION 'El conductor no está activo' USING ERRCODE = 'NH080';
  END IF;
  IF NEW."zona_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "zona" z WHERE z."id" = NEW."zona_id" AND z."sucursal_id" = NEW."sucursal_id") THEN
    RAISE EXCEPTION 'La zona no pertenece a la sede de la ruta' USING ERRCODE = 'NH080';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "ruta_insercion_trg" BEFORE INSERT ON "ruta"
  FOR EACH ROW EXECUTE FUNCTION nh_ruta_insercion();

-- 3.2 Ciclo de vida: PLANEADA → EN_CARGUE → EN_RUTA → FINALIZADA (o ANULADA antes de salir).
--     Vehículo, conductor, fecha y zona solo cambian mientras está planeada; la carga nunca
--     supera la capacidad del vehículo (toneladas y m³).
CREATE OR REPLACE FUNCTION nh_ruta_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  cap_kg NUMERIC;
  cap_m3 NUMERIC;
  entregas INT;
  sin_porteria INT;
BEGIN
  IF NEW."numero" IS DISTINCT FROM OLD."numero" OR NEW."sucursal_id" IS DISTINCT FROM OLD."sucursal_id"
     OR NEW."creada_por_id" IS DISTINCT FROM OLD."creada_por_id" OR NEW."creado_en" IS DISTINCT FROM OLD."creado_en" THEN
    RAISE EXCEPTION 'Número, sede y creador de la ruta % son inmutables', OLD."numero" USING ERRCODE = 'NH020';
  END IF;
  IF OLD."estado" IN ('FINALIZADA', 'ANULADA') THEN
    RAISE EXCEPTION 'La ruta % ya está %', OLD."numero", lower(OLD."estado"::text) USING ERRCODE = 'NH080';
  END IF;
  IF OLD."estado" <> 'PLANEADA' AND (NEW."vehiculo_id" IS DISTINCT FROM OLD."vehiculo_id" OR NEW."conductor_id" IS DISTINCT FROM OLD."conductor_id"
     OR NEW."fecha" IS DISTINCT FROM OLD."fecha" OR NEW."zona_id" IS DISTINCT FROM OLD."zona_id") THEN
    RAISE EXCEPTION 'Vehículo, conductor, fecha y zona solo cambian con la ruta planeada' USING ERRCODE = 'NH080';
  END IF;
  IF NEW."vehiculo_id" IS DISTINCT FROM OLD."vehiculo_id" AND NOT EXISTS (
    SELECT 1 FROM "vehiculo" v WHERE v."id" = NEW."vehiculo_id" AND v."estado" = 'ACTIVO') THEN
    RAISE EXCEPTION 'El vehículo no está activo' USING ERRCODE = 'NH080';
  END IF;
  IF NEW."conductor_id" IS DISTINCT FROM OLD."conductor_id" AND NOT EXISTS (
    SELECT 1 FROM "usuario" u WHERE u."id" = NEW."conductor_id" AND u."estado" = 'ACTIVO') THEN
    RAISE EXCEPTION 'El conductor no está activo' USING ERRCODE = 'NH080';
  END IF;
  IF NEW."zona_id" IS DISTINCT FROM OLD."zona_id" AND NEW."zona_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "zona" z WHERE z."id" = NEW."zona_id" AND z."sucursal_id" = NEW."sucursal_id") THEN
    RAISE EXCEPTION 'La zona no pertenece a la sede de la ruta' USING ERRCODE = 'NH080';
  END IF;

  IF NEW."estado" IS DISTINCT FROM OLD."estado" THEN
    SELECT count(*), count(*) FILTER (WHERE s."porteria_escaneado_en" IS NULL) INTO entregas, sin_porteria
    FROM "orden_salida" s WHERE s."ruta_id" = OLD."id";
    IF NOT (
      (OLD."estado" = 'PLANEADA' AND NEW."estado" IN ('EN_CARGUE', 'ANULADA'))
      OR (OLD."estado" = 'EN_CARGUE' AND NEW."estado" IN ('PLANEADA', 'EN_RUTA', 'ANULADA'))
      OR (OLD."estado" = 'EN_RUTA' AND NEW."estado" = 'FINALIZADA')) THEN
      RAISE EXCEPTION 'Transición de ruta inválida: % → %', OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
    END IF;
    IF NEW."estado" = 'EN_CARGUE' AND entregas = 0 THEN
      RAISE EXCEPTION 'La ruta % no tiene entregas para cargar', OLD."numero" USING ERRCODE = 'NH080';
    END IF;
    IF OLD."estado" = 'EN_CARGUE' AND NEW."estado" IN ('PLANEADA', 'ANULADA') AND sin_porteria < entregas THEN
      RAISE EXCEPTION 'Parte de la ruta % ya salió por portería', OLD."numero" USING ERRCODE = 'NH080';
    END IF;
    IF NEW."estado" = 'ANULADA' AND entregas > 0 THEN
      RAISE EXCEPTION 'Libere las entregas antes de anular la ruta %', OLD."numero" USING ERRCODE = 'NH080';
    END IF;
    IF NEW."estado" = 'EN_RUTA' AND (entregas = 0 OR sin_porteria > 0) THEN
      RAISE EXCEPTION 'La ruta % sale cuando portería valida todas sus entregas', OLD."numero" USING ERRCODE = 'NH080';
    END IF;
    IF NEW."estado" = 'FINALIZADA' AND EXISTS (
      SELECT 1 FROM "orden_salida" s WHERE s."ruta_id" = OLD."id" AND s."estado" NOT IN ('ENTREGADO', 'ENTREGA_PARCIAL', 'RECHAZADO')) THEN
      RAISE EXCEPTION 'La ruta % tiene entregas sin prueba de entrega', OLD."numero" USING ERRCODE = 'NH080';
    END IF;
  END IF;

  IF NEW."estado" IN ('PLANEADA', 'EN_CARGUE') AND (NEW."peso_total_kg" > OLD."peso_total_kg" OR NEW."volumen_total_m3" > OLD."volumen_total_m3"
     OR NEW."vehiculo_id" IS DISTINCT FROM OLD."vehiculo_id") THEN
    SELECT v."capacidad_kg", v."capacidad_m3" INTO cap_kg, cap_m3 FROM "vehiculo" v WHERE v."id" = NEW."vehiculo_id";
    IF NEW."peso_total_kg" > cap_kg OR NEW."volumen_total_m3" > cap_m3 THEN
      RAISE EXCEPTION 'La carga (% kg, % m³) supera la capacidad del vehículo (% kg, % m³)',
        NEW."peso_total_kg", NEW."volumen_total_m3", cap_kg, cap_m3 USING ERRCODE = 'NH091';
    END IF;
  END IF;
  NEW."actualizado_en" := now();
  RETURN NEW;
END $$;
CREATE TRIGGER "ruta_transicion_trg" BEFORE UPDATE ON "ruta"
  FOR EACH ROW EXECUTE FUNCTION nh_ruta_transicion();
CREATE TRIGGER "ruta_sin_borrado_trg" BEFORE DELETE ON "ruta"
  FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado();

-- 4. Orden de salida: lo que nace con ella no cambia; ciclo de vida por tipo de entrega.
--    Retiro: CARGADO → ENTREGADO al pasar portería. Domicilio: CARGADO → EN_RUTA al pasar portería
--    con su ruta cargada → ENTREGADO / ENTREGA_PARCIAL / RECHAZADO con su prueba de entrega.
CREATE OR REPLACE FUNCTION nh_orden_salida_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  estado_ruta TEXT;
BEGIN
  IF NEW."numero" IS DISTINCT FROM OLD."numero" OR NEW."tipo" IS DISTINCT FROM OLD."tipo"
     OR NEW."vale_retiro_id" IS DISTINCT FROM OLD."vale_retiro_id" OR NEW."orden_alistamiento_id" IS DISTINCT FROM OLD."orden_alistamiento_id"
     OR NEW."direccion_id" IS DISTINCT FROM OLD."direccion_id" OR NEW."peso_kg" IS DISTINCT FROM OLD."peso_kg"
     OR NEW."volumen_m3" IS DISTINCT FROM OLD."volumen_m3" OR NEW."valor_flete" IS DISTINCT FROM OLD."valor_flete"
     OR NEW."creado_en" IS DISTINCT FROM OLD."creado_en" THEN
    RAISE EXCEPTION 'Los datos de origen de la orden de salida % son inmutables', OLD."numero" USING ERRCODE = 'NH020';
  END IF;
  IF OLD."estado" IN ('ENTREGADO', 'ENTREGA_PARCIAL', 'RECHAZADO', 'ANULADO')
     AND (NEW."estado" IS DISTINCT FROM OLD."estado" OR NEW."ruta_id" IS DISTINCT FROM OLD."ruta_id") THEN
    RAISE EXCEPTION 'La orden de salida % ya está cerrada (%)', OLD."numero", OLD."estado" USING ERRCODE = 'NH080';
  END IF;

  -- Asignación a ruta: solo domicilios listos, de la misma sede, entre rutas que no han salido
  IF NEW."ruta_id" IS DISTINCT FROM OLD."ruta_id" THEN
    IF OLD."tipo" <> 'DOMICILIO' OR OLD."estado" <> 'CARGADO' OR OLD."porteria_escaneado_en" IS NOT NULL THEN
      RAISE EXCEPTION 'Solo un domicilio alistado que no ha salido cambia de ruta (%)', OLD."numero" USING ERRCODE = 'NH080';
    END IF;
    IF OLD."ruta_id" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "ruta" r WHERE r."id" = OLD."ruta_id" AND r."estado" IN ('PLANEADA', 'EN_CARGUE')) THEN
      RAISE EXCEPTION 'La ruta anterior de % ya no admite cambios', OLD."numero" USING ERRCODE = 'NH080';
    END IF;
    IF NEW."ruta_id" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "ruta" r JOIN "factura" f ON f."id" = OLD."factura_id"
      WHERE r."id" = NEW."ruta_id" AND r."estado" = 'PLANEADA' AND r."sucursal_id" = f."sucursal_id") THEN
      RAISE EXCEPTION 'La entrega % solo entra a una ruta planeada de su sede', OLD."numero" USING ERRCODE = 'NH080';
    END IF;
  END IF;

  IF NEW."estado" IS DISTINCT FROM OLD."estado" THEN
    IF OLD."tipo" = 'DOMICILIO' THEN
      IF NOT ((OLD."estado" = 'CARGADO' AND NEW."estado" IN ('EN_RUTA', 'ANULADO'))
              OR (OLD."estado" = 'EN_RUTA' AND NEW."estado" IN ('ENTREGADO', 'ENTREGA_PARCIAL', 'RECHAZADO'))) THEN
        RAISE EXCEPTION 'Transición de domicilio inválida: % → %', OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
      END IF;
      IF NEW."estado" = 'EN_RUTA' THEN
        SELECT r."estado"::text INTO estado_ruta FROM "ruta" r WHERE r."id" = NEW."ruta_id";
        IF estado_ruta IS DISTINCT FROM 'EN_CARGUE' OR NEW."porteria_escaneado_en" IS NULL THEN
          RAISE EXCEPTION 'El domicilio % sale por portería con su ruta cargada', OLD."numero" USING ERRCODE = 'NH080';
        END IF;
      END IF;
      IF NEW."estado" IN ('ENTREGADO', 'ENTREGA_PARCIAL', 'RECHAZADO')
         AND NOT EXISTS (SELECT 1 FROM "prueba_entrega" p WHERE p."orden_salida_id" = OLD."id" AND p."resultado" = NEW."estado") THEN
        RAISE EXCEPTION 'El domicilio % se cierra con su prueba de entrega', OLD."numero" USING ERRCODE = 'NH080';
      END IF;
      IF NEW."estado" = 'ANULADO' AND NEW."ruta_id" IS NOT NULL THEN
        RAISE EXCEPTION 'Saque la entrega % de su ruta antes de anularla', OLD."numero" USING ERRCODE = 'NH080';
      END IF;
    ELSIF NOT (OLD."estado" = 'CARGADO' AND NEW."estado" IN ('ENTREGADO', 'ANULADO')) THEN
      RAISE EXCEPTION 'Transición de retiro inválida: % → %', OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
    END IF;
  END IF;
  -- Un domicilio solo se valida en portería al salir con su ruta
  IF OLD."tipo" = 'DOMICILIO' AND OLD."porteria_escaneado_en" IS NULL AND NEW."porteria_escaneado_en" IS NOT NULL AND NEW."estado" <> 'EN_RUTA' THEN
    RAISE EXCEPTION 'El domicilio % pasa portería al salir en su ruta', OLD."numero" USING ERRCODE = 'NH080';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "orden_salida_transicion_trg" BEFORE UPDATE ON "orden_salida"
  FOR EACH ROW EXECUTE FUNCTION nh_orden_salida_transicion();

-- 4.1 El peso y el volumen de la ruta son la suma de sus entregas (y disparan el control de capacidad)
CREATE OR REPLACE FUNCTION nh_ruta_totales() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r UUID;
BEGIN
  FOREACH r IN ARRAY ARRAY[OLD."ruta_id", NEW."ruta_id"] LOOP
    CONTINUE WHEN r IS NULL;
    UPDATE "ruta" SET
      "peso_total_kg" = COALESCE((SELECT sum(s."peso_kg") FROM "orden_salida" s WHERE s."ruta_id" = r), 0),
      "volumen_total_m3" = COALESCE((SELECT sum(s."volumen_m3") FROM "orden_salida" s WHERE s."ruta_id" = r), 0)
    WHERE "id" = r AND "estado" IN ('PLANEADA', 'EN_CARGUE');
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER "orden_salida_ruta_totales_trg" AFTER UPDATE OF "ruta_id" ON "orden_salida"
  FOR EACH ROW WHEN (OLD."ruta_id" IS DISTINCT FROM NEW."ruta_id") EXECUTE FUNCTION nh_ruta_totales();

CREATE INDEX "orden_salida_domicilio_pendiente_idx" ON "orden_salida" ("creado_en")
  WHERE "tipo" = 'DOMICILIO' AND "estado" = 'CARGADO' AND "ruta_id" IS NULL;

-- 5. Privilegios del rol de la aplicación
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT USAGE, SELECT ON SEQUENCE "ruta_seq" TO nohemi_app;
  END IF;
END $$;