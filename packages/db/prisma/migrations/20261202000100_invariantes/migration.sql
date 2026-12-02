-- =============================================================================
-- NoheMI · Invariantes de negocio garantizadas por PostgreSQL
-- -----------------------------------------------------------------------------
-- Defensa en profundidad: aunque la capa de aplicación valide, la base de datos
-- rechaza cualquier escritura que viole estas reglas (incluso desde psql).
--
-- Códigos SQLSTATE propios (clase "NH") que la API traduce a errores de dominio:
--   NH010  Violación de segregación de funciones (SoD)
--   NH020  Registro inmutable (append-only / documento fiscal)
--   NH030  Periodo contable cerrado (RF-31)
--   NH040  Anulación no permitida: usar Nota Crédito (CB-03)
--   NH050  Merma técnica excede el tope de la categoría (CB-05)
--   NH060  Orden de salida ya validada en portería (CB-07 barrera 3)
--   NH070  Bitácora de auditoría inmutable (RF-30)
--   NH080  Transición de estado inválida
-- Violaciones de CHECK llegan como 23514 con el nombre de la restricción.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. INVENTARIO TRIDIMENSIONAL Y KARDEX (CB-02, RF-06, RF-09, RF-15)
-- -----------------------------------------------------------------------------
ALTER TABLE "inventario_saldo"
  ADD CONSTRAINT "inventario_saldo_no_negativo_chk" CHECK (
    "fisico" >= 0 AND "disponible" >= 0 AND "reservado" >= 0
    AND "custodia" >= 0 AND "faltante_por_conciliar" >= 0),
  ADD CONSTRAINT "inventario_saldo_cuadre_chk" CHECK ("fisico" = "disponible" + "reservado" + "custodia"),
  ADD CONSTRAINT "inventario_saldo_minmax_chk" CHECK (
    "stock_minimo" >= 0 AND "stock_maximo" >= 0
    AND ("stock_maximo" = 0 OR "stock_maximo" >= "stock_minimo"));

ALTER TABLE "kardex_movimiento"
  ADD CONSTRAINT "kardex_cantidad_positiva_chk" CHECK ("cantidad" > 0),
  ADD CONSTRAINT "kardex_saldo_no_negativo_chk" CHECK ("saldo_anterior" >= 0 AND "saldo_nuevo" >= 0),
  ADD CONSTRAINT "kardex_aritmetica_chk" CHECK (
    ("naturaleza" = 'ENTRADA' AND "saldo_nuevo" = "saldo_anterior" + "cantidad")
    OR ("naturaleza" = 'SALIDA' AND "saldo_nuevo" = "saldo_anterior" - "cantidad")),
  ADD CONSTRAINT "kardex_naturaleza_tipo_chk" CHECK (
    ("naturaleza" = 'ENTRADA' AND "tipo"::text LIKE 'ENTRADA\_%')
    OR ("naturaleza" = 'SALIDA' AND "tipo"::text LIKE 'SALIDA\_%')),
  ADD CONSTRAINT "kardex_costos_chk" CHECK ("costo_unitario" >= 0 AND "costo_total" >= 0 AND "cpp_nuevo" >= 0);

ALTER TABLE "custodia_saldo"
  ADD CONSTRAINT "custodia_saldo_cantidades_chk" CHECK (
    "cantidad_facturada" > 0 AND "cantidad_entregada" >= 0 AND "cantidad_cancelada" >= 0),
  ADD CONSTRAINT "custodia_no_sobre_entrega_chk" CHECK (
    "cantidad_entregada" + "cantidad_cancelada" <= "cantidad_facturada");

ALTER TABLE "movimiento_custodia"
  ADD CONSTRAINT "movimiento_custodia_cantidad_chk" CHECK ("cantidad" > 0);

ALTER TABLE "producto"
  ADD CONSTRAINT "producto_costos_chk" CHECK (
    "cpp" >= 0 AND "costo_ultimo" >= 0 AND "peso_kg_base" >= 0 AND "volumen_m3_base" >= 0),
  ADD CONSTRAINT "producto_kit_sin_serie_chk" CHECK (NOT ("es_kit" AND "controla_serie"));

ALTER TABLE "producto_unidad"
  ADD CONSTRAINT "producto_unidad_factor_chk" CHECK ("factor_a_base" > 0);

ALTER TABLE "kit_componente"
  ADD CONSTRAINT "kit_componente_cantidad_chk" CHECK ("cantidad_base" > 0),
  ADD CONSTRAINT "kit_componente_no_recursivo_chk" CHECK ("kit_id" <> "componente_id");

ALTER TABLE "categoria"
  ADD CONSTRAINT "categoria_porcentajes_chk" CHECK (
    "tope_merma_pct" BETWEEN 0 AND 100
    AND "margen_minimo_pct" BETWEEN 0 AND 100
    AND "tolerancia_conteo_pct" BETWEEN 0 AND 100);

ALTER TABLE "traslado"
  ADD CONSTRAINT "traslado_bodegas_distintas_chk" CHECK (
    "bodega_origen_id" <> "bodega_destino_id"
    AND "bodega_transito_id" NOT IN ("bodega_origen_id", "bodega_destino_id"));

ALTER TABLE "traslado_linea"
  ADD CONSTRAINT "traslado_linea_cantidades_chk" CHECK (
    "cantidad_enviada_base" > 0 AND ("cantidad_recibida_base" IS NULL OR "cantidad_recibida_base" >= 0));

ALTER TABLE "orden_compra_linea"
  ADD CONSTRAINT "oc_linea_cantidades_chk" CHECK (
    "cantidad" > 0 AND "cantidad_base" > 0 AND "costo_unitario" >= 0
    AND "cantidad_recibida_base" >= 0 AND "descuento_pct" BETWEEN 0 AND 100);

ALTER TABLE "recepcion_linea"
  ADD CONSTRAINT "recepcion_linea_cantidades_chk" CHECK (
    "cantidad_contada_base" >= 0 AND "cantidad_averiada_base" >= 0
    AND "cantidad_averiada_base" <= "cantidad_contada_base");

-- -----------------------------------------------------------------------------
-- 2. VENTAS, CAJA, CARTERA (RF-12 .. RF-24)
-- -----------------------------------------------------------------------------
ALTER TABLE "factura"
  ADD CONSTRAINT "factura_valores_chk" CHECK (
    "numero" > 0 AND "subtotal" >= 0 AND "descuento" >= 0 AND "impuestos" >= 0
    AND "retenciones" >= 0 AND "valor_flete" >= 0 AND "total" >= 0),
  ADD CONSTRAINT "factura_credito_vencimiento_chk" CHECK (NOT "es_credito" OR "fecha_vencimiento" IS NOT NULL),
  ADD CONSTRAINT "factura_anulacion_chk" CHECK (
    ("estado" = 'ANULADA') = ("anulada_en" IS NOT NULL AND "aprobacion_anulacion_id" IS NOT NULL AND "motivo_anulacion" IS NOT NULL));

ALTER TABLE "factura_linea"
  ADD CONSTRAINT "factura_linea_valores_chk" CHECK (
    "cantidad" > 0 AND "cantidad_base" > 0 AND "precio_unitario" >= 0 AND "precio_lista" >= 0
    AND "descuento_pct" BETWEEN 0 AND 100 AND "costo_unitario" >= 0),
  ADD CONSTRAINT "factura_linea_entregas_chk" CHECK (
    "cantidad_entregada_base" >= 0 AND "cantidad_devuelta_base" >= 0
    AND "cantidad_entregada_base" <= "cantidad_base"
    AND "cantidad_devuelta_base" <= "cantidad_base");

ALTER TABLE "nota_credito_linea"
  ADD CONSTRAINT "nc_linea_valores_chk" CHECK ("cantidad_base" > 0 AND "precio_unitario" >= 0 AND "total" >= 0);

ALTER TABLE "pago"
  ADD CONSTRAINT "pago_valores_chk" CHECK ("valor" > 0 AND "cambio" >= 0),
  ADD CONSTRAINT "pago_origen_chk" CHECK (("factura_id" IS NOT NULL) <> ("recibo_caja_id" IS NOT NULL)),
  ADD CONSTRAINT "pago_transferencia_chk" CHECK (
    "medio" <> 'TRANSFERENCIA' OR ("banco_origen" IS NOT NULL AND "referencia" IS NOT NULL)),
  ADD CONSTRAINT "pago_tarjeta_chk" CHECK (
    "medio" NOT IN ('TARJETA_DEBITO', 'TARJETA_CREDITO') OR "numero_aprobacion" IS NOT NULL),
  ADD CONSTRAINT "pago_saldo_favor_chk" CHECK ("medio" <> 'SALDO_FAVOR' OR "saldo_favor_id" IS NOT NULL),
  ADD CONSTRAINT "pago_efectivo_cambio_chk" CHECK (
    "medio" <> 'EFECTIVO' OR "valor_recibido" IS NULL OR "valor_recibido" - "valor" = "cambio"),
  ADD CONSTRAINT "pago_turno_caja_chk" CHECK (
    "medio" NOT IN ('EFECTIVO', 'TARJETA_DEBITO', 'TARJETA_CREDITO', 'CHEQUE') OR "turno_caja_id" IS NOT NULL);

ALTER TABLE "turno_caja"
  ADD CONSTRAINT "turno_caja_base_chk" CHECK ("base_inicial" >= 0),
  ADD CONSTRAINT "turno_caja_abierto_coherente_chk" CHECK (
    ("estado" = 'CERRADO' AND "terminal_abierto_id" IS NULL AND "cajero_abierto_id" IS NULL AND "cerrado_en" IS NOT NULL)
    OR ("estado" <> 'CERRADO' AND "terminal_abierto_id" = "terminal_id" AND "cajero_abierto_id" = "cajero_id" AND "cerrado_en" IS NULL));

ALTER TABLE "sangria"
  ADD CONSTRAINT "sangria_valor_chk" CHECK ("valor" > 0);

ALTER TABLE "arqueo_caja"
  ADD CONSTRAINT "arqueo_diferencia_chk" CHECK ("diferencia_total" = "total_declarado" - "total_teorico"),
  ADD CONSTRAINT "arqueo_tolerancia_chk" CHECK ("tolerancia" >= 0 AND "dentro_tolerancia" = (abs("diferencia_total") <= "tolerancia"));

ALTER TABLE "arqueo_detalle"
  ADD CONSTRAINT "arqueo_detalle_diferencia_chk" CHECK ("diferencia" = "declarado" - "teorico");

ALTER TABLE "saldo_favor"
  ADD CONSTRAINT "saldo_favor_rango_chk" CHECK ("saldo" >= 0 AND "saldo" <= "valor_inicial");

ALTER TABLE "cliente"
  ADD CONSTRAINT "cliente_credito_chk" CHECK ("cupo_credito" >= 0 AND "plazo_dias" >= 0 AND "dias_gracia" >= 0);

ALTER TABLE "cuenta_por_cobrar"
  ADD CONSTRAINT "cxc_saldo_chk" CHECK ("saldo" >= 0 AND "saldo" <= "valor_original");

ALTER TABLE "factura_proveedor"
  ADD CONSTRAINT "cxp_saldo_chk" CHECK ("saldo" >= 0 AND "saldo" <= "total");

ALTER TABLE "caja_menor"
  ADD CONSTRAINT "caja_menor_fondo_chk" CHECK ("monto_fondo" > 0 AND "saldo" >= 0 AND "saldo" <= "monto_fondo");

ALTER TABLE "gasto"
  ADD CONSTRAINT "gasto_origen_chk" CHECK (
    ("origen" = 'CAJA_MENOR' AND "caja_menor_id" IS NOT NULL AND "cuenta_bancaria_id" IS NULL)
    OR ("origen" = 'BANCO' AND "cuenta_bancaria_id" IS NOT NULL AND "caja_menor_id" IS NULL)),
  ADD CONSTRAINT "gasto_valores_chk" CHECK ("subtotal" >= 0 AND "impuestos" >= 0 AND "total" > 0);

ALTER TABLE "prestamo"
  ADD CONSTRAINT "prestamo_saldo_chk" CHECK ("monto" > 0 AND "numero_cuotas" > 0 AND "saldo" >= 0 AND "saldo" <= "monto");

-- -----------------------------------------------------------------------------
-- 3. PARÁMETROS FISCALES Y CONFIGURACIÓN (RF-01 .. RF-04)
-- -----------------------------------------------------------------------------
ALTER TABLE "resolucion_fiscal"
  ADD CONSTRAINT "resolucion_rango_chk" CHECK ("numero_desde" > 0 AND "numero_desde" <= "numero_hasta"),
  ADD CONSTRAINT "resolucion_vigencia_chk" CHECK ("vigente_desde" <= "vigente_hasta");

ALTER TABLE "consecutivo"
  ADD CONSTRAINT "consecutivo_rango_chk" CHECK (
    "rango_desde" > 0 AND "rango_desde" <= "rango_hasta"
    AND "siguiente" BETWEEN "rango_desde" AND "rango_hasta" + 1);

ALTER TABLE "impuesto"
  ADD CONSTRAINT "impuesto_tarifa_chk" CHECK ("tarifa_pct" BETWEEN 0 AND 100 AND "base_minima" >= 0);

ALTER TABLE "terminal"
  ADD CONSTRAINT "terminal_inactividad_chk" CHECK ("inactividad_minutos" BETWEEN 1 AND 60),
  ADD CONSTRAINT "terminal_tope_chk" CHECK ("tope_efectivo" IS NULL OR "tope_efectivo" > 0);

ALTER TABLE "horario_acceso"
  ADD CONSTRAINT "horario_acceso_chk" CHECK (
    "dia_semana" BETWEEN 0 AND 6
    AND "hora_inicio" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND "hora_fin" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND "hora_inicio" < "hora_fin");

ALTER TABLE "horario_empleado"
  ADD CONSTRAINT "horario_empleado_chk" CHECK (
    "dia_semana" BETWEEN 0 AND 6
    AND "hora_inicio" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND "hora_fin" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

ALTER TABLE "usuario"
  ADD CONSTRAINT "usuario_intentos_chk" CHECK ("intentos_fallidos" >= 0 AND "intentos_pin" >= 0),
  ADD CONSTRAINT "usuario_password_argon2id_chk" CHECK ("password_hash" LIKE '$argon2id$%'),
  ADD CONSTRAINT "usuario_pin_argon2id_chk" CHECK ("pin_hash" IS NULL OR "pin_hash" LIKE '$argon2id$%');

ALTER TABLE "periodo_contable"
  ADD CONSTRAINT "periodo_contable_mes_chk" CHECK ("mes" BETWEEN 1 AND 12 AND "anio" BETWEEN 2000 AND 2100),
  ADD CONSTRAINT "periodo_contable_cierre_chk" CHECK (
    ("estado" = 'CERRADO') = ("cerrado_en" IS NOT NULL AND "cerrado_por_id" IS NOT NULL));

-- -----------------------------------------------------------------------------
-- 4. SEGREGACIÓN DE FUNCIONES — MISMA FILA (Principio Rector Antifraude)
-- -----------------------------------------------------------------------------
ALTER TABLE "aprobacion_supervisor"
  ADD CONSTRAINT "aprobacion_sod_chk" CHECK ("solicitante_id" <> "aprobador_id"),
  ADD CONSTRAINT "aprobacion_ventana_chk" CHECK ("expira_en" > "emitida_en" AND "expira_en" <= "emitida_en" + interval '10 minutes'),
  ADD CONSTRAINT "aprobacion_consumo_chk" CHECK (("estado" = 'CONSUMIDA') = ("consumida_en" IS NOT NULL));
ALTER TABLE "orden_compra"
  ADD CONSTRAINT "oc_sod_chk" CHECK ("aprobada_por_id" IS NULL OR "aprobada_por_id" <> "creada_por_id");
ALTER TABLE "recepcion"
  ADD CONSTRAINT "recepcion_sod_chk" CHECK ("aprobada_por_id" IS NULL OR "aprobada_por_id" <> "recibido_por_id");
ALTER TABLE "ajuste_inventario"
  ADD CONSTRAINT "ajuste_sod_chk" CHECK ("aprobado_por_id" IS NULL OR "aprobado_por_id" <> "solicitado_por_id");
ALTER TABLE "conteo_ciclico"
  ADD CONSTRAINT "conteo_sod_chk" CHECK ("aprobado_por_id" IS NULL OR "aprobado_por_id" <> "creado_por_id");
ALTER TABLE "conteo_linea"
  ADD CONSTRAINT "conteo_linea_reconteo_sod_chk" CHECK ("conteo_2_por_id" IS NULL OR "conteo_2_por_id" <> "conteo_1_por_id");
ALTER TABLE "sangria"
  ADD CONSTRAINT "sangria_doble_firma_chk" CHECK ("entregado_por_id" <> "recibido_por_id");
ALTER TABLE "pago_proveedor"
  ADD CONSTRAINT "pago_proveedor_sod_chk" CHECK ("aprobado_por_id" IS NULL OR "aprobado_por_id" <> "creado_por_id");
ALTER TABLE "nota_credito"
  ADD CONSTRAINT "nc_sod_aprobacion_chk" CHECK ("aprobada_por_id" IS NULL OR "aprobada_por_id" <> "solicitada_por_id"),
  ADD CONSTRAINT "nc_sod_inspeccion_chk" CHECK ("inspeccionada_por_id" IS NULL OR "inspeccionada_por_id" <> "solicitada_por_id");
ALTER TABLE "turno_caja"
  ADD CONSTRAINT "turno_caja_base_sod_chk" CHECK ("base_entregada_por_id" <> "cajero_id");
ALTER TABLE "traslado"
  ADD CONSTRAINT "traslado_sod_chk" CHECK ("recibido_por_id" IS NULL OR "recibido_por_id" <> "despachado_por_id");
ALTER TABLE "novedad"
  ADD CONSTRAINT "novedad_fechas_chk" CHECK ("desde" <= "hasta");

-- -----------------------------------------------------------------------------
-- 5. FUNCIONES GENÉRICAS DE PROTECCIÓN
-- -----------------------------------------------------------------------------

-- 5.1 Prohibir DELETE físico (CB-03: "queda estrictamente prohibido el borrado físico")
CREATE OR REPLACE FUNCTION nh_prohibir_borrado() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Borrado físico prohibido en %.% (use anulación o Nota Crédito)', TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = 'NH020';
END $$;

-- 5.2 Tablas estrictamente append-only (ni UPDATE ni DELETE)
CREATE OR REPLACE FUNCTION nh_solo_insercion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La tabla %.% es de solo inserción (append-only)', TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = 'NH020';
END $$;

-- 5.3 Restringe UPDATE a una lista blanca de columnas (TG_ARGV)
CREATE OR REPLACE FUNCTION nh_columnas_mutables() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  permitidas text[] := TG_ARGV;
  viejo jsonb := to_jsonb(OLD);
  nuevo jsonb := to_jsonb(NEW);
  k text;
BEGIN
  FOR k IN SELECT jsonb_object_keys(nuevo) LOOP
    IF NOT (k = ANY (permitidas)) AND (viejo -> k) IS DISTINCT FROM (nuevo -> k) THEN
      RAISE EXCEPTION 'Columna %.% es inmutable', TG_TABLE_NAME, k USING ERRCODE = 'NH020';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;

-- 5.4 Periodo contable cerrado (RF-31): valida OLD y NEW por `fecha_contable`
CREATE OR REPLACE FUNCTION nh_validar_periodo_abierto() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  f date;
BEGIN
  FOREACH f IN ARRAY ARRAY[
      CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN (to_jsonb(OLD) ->> 'fecha_contable')::date END,
      CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN (to_jsonb(NEW) ->> 'fecha_contable')::date END]
  LOOP
    IF f IS NOT NULL AND EXISTS (
        SELECT 1 FROM "periodo_contable" p
        WHERE p."anio" = extract(year FROM f)::int AND p."mes" = extract(month FROM f)::int
          AND p."estado" = 'CERRADO') THEN
      RAISE EXCEPTION 'Periodo contable %-% cerrado: no se admiten movimientos en %',
        extract(year FROM f), lpad(extract(month FROM f)::text, 2, '0'), TG_TABLE_NAME
        USING ERRCODE = 'NH030';
    END IF;
  END LOOP;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

-- Aplicación masiva de protecciones -------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  -- Sin borrado físico
  FOREACH t IN ARRAY ARRAY[
    'factura', 'factura_linea', 'nota_credito', 'nota_credito_linea', 'pago', 'recibo_caja',
    'aplicacion_recibo', 'sangria', 'arqueo_caja', 'arqueo_detalle', 'turno_caja', 'kardex_movimiento',
    'movimiento_custodia', 'custodia_saldo', 'evento_cajon', 'evento_carrito', 'aprobacion_supervisor',
    'vale_retiro', 'prueba_entrega', 'orden_salida', 'ajuste_inventario', 'ajuste_linea', 'recepcion',
    'recepcion_linea', 'acta_discrepancia', 'traslado', 'traslado_linea', 'gasto', 'consecutivo',
    'resolucion_fiscal', 'periodo_contable', 'exportacion_contable', 'sync_transaccion',
    'factura_proveedor', 'nota_credito_proveedor', 'pago_proveedor', 'pago_proveedor_aplicacion',
    'cuenta_por_cobrar', 'saldo_favor', 'referencia_transferencia', 'liquidacion_comision_detalle',
    'nomina_liquidacion', 'nomina_concepto', 'marcacion', 'alerta_antifraude', 'conteo_linea']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION nh_prohibir_borrado()',
                   t || '_sin_borrado_trg', t);
  END LOOP;

  -- Append-only total (sin UPDATE)
  FOREACH t IN ARRAY ARRAY[
    'kardex_movimiento', 'movimiento_custodia', 'evento_cajon', 'evento_carrito', 'arqueo_caja',
    'arqueo_detalle', 'prueba_entrega', 'referencia_transferencia', 'marcacion', 'aplicacion_recibo',
    'exportacion_contable', 'liquidacion_comision_detalle']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION nh_solo_insercion()',
                   t || '_solo_insercion_trg', t);
  END LOOP;

  -- Periodo cerrado
  FOREACH t IN ARRAY ARRAY[
    'kardex_movimiento', 'factura', 'nota_credito', 'pago', 'recibo_caja', 'sangria', 'gasto',
    'recepcion', 'traslado', 'ajuste_inventario', 'factura_proveedor', 'nota_credito_proveedor',
    'pago_proveedor']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION nh_validar_periodo_abierto()',
                   t || '_periodo_abierto_trg', t);
  END LOOP;
END $$;

-- Documentos fiscales: solo columnas de ciclo de vida son mutables
CREATE TRIGGER "factura_columnas_mutables_trg" BEFORE UPDATE ON "factura" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('estado', 'estado_fiscal', 'cufe', 'respuesta_fiscal',
    'anulada_en', 'motivo_anulacion', 'aprobacion_anulacion_id');
CREATE TRIGGER "factura_linea_columnas_mutables_trg" BEFORE UPDATE ON "factura_linea" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('cantidad_entregada_base', 'cantidad_devuelta_base');
CREATE TRIGGER "nota_credito_linea_columnas_mutables_trg" BEFORE UPDATE ON "nota_credito_linea" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('destino_inventario');
CREATE TRIGGER "custodia_saldo_columnas_mutables_trg" BEFORE UPDATE ON "custodia_saldo" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('cantidad_entregada', 'cantidad_cancelada', 'actualizado_en');
CREATE TRIGGER "pago_columnas_mutables_trg" BEFORE UPDATE ON "pago" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('estado_confirmacion', 'confirmado_por_id');
CREATE TRIGGER "aprobacion_columnas_mutables_trg" BEFORE UPDATE ON "aprobacion_supervisor" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('estado', 'consumida_en');
CREATE TRIGGER "consecutivo_columnas_mutables_trg" BEFORE UPDATE ON "consecutivo" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('siguiente', 'estado', 'alerta_85_emitida', 'actualizado_en');
CREATE TRIGGER "resolucion_columnas_mutables_trg" BEFORE UPDATE ON "resolucion_fiscal" FOR EACH ROW
  EXECUTE FUNCTION nh_columnas_mutables('estado');

-- -----------------------------------------------------------------------------
-- 6. MÁQUINAS DE ESTADO CRÍTICAS
-- -----------------------------------------------------------------------------

-- 6.1 Consecutivo fiscal: monótono, sin retrocesos ni saltos (RF-03)
CREATE OR REPLACE FUNCTION nh_consecutivo_monotono() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."siguiente" < OLD."siguiente" OR NEW."siguiente" > OLD."siguiente" + 1 THEN
    RAISE EXCEPTION 'Consecutivo % solo puede avanzar de a una unidad (% → %)', OLD."prefijo", OLD."siguiente", NEW."siguiente"
      USING ERRCODE = 'NH080';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "consecutivo_monotono_trg" BEFORE UPDATE OF "siguiente" ON "consecutivo"
  FOR EACH ROW EXECUTE FUNCTION nh_consecutivo_monotono();

-- 6.2 Turno de caja: ABIERTO → EN_ARQUEO → CERRADO; cerrado es definitivo (RF-20)
CREATE OR REPLACE FUNCTION nh_turno_caja_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" = 'CERRADO' THEN
    RAISE EXCEPTION 'Turno de caja % cerrado: inmodificable', OLD."id" USING ERRCODE = 'NH020';
  END IF;
  IF NEW."estado" IS DISTINCT FROM OLD."estado" AND NOT (
       (OLD."estado" = 'ABIERTO' AND NEW."estado" = 'EN_ARQUEO')
    OR (OLD."estado" = 'EN_ARQUEO' AND NEW."estado" = 'CERRADO')) THEN
    RAISE EXCEPTION 'Transición de turno inválida: % → %', OLD."estado", NEW."estado" USING ERRCODE = 'NH080';
  END IF;
  IF NEW."estado" = 'CERRADO' AND NOT EXISTS (SELECT 1 FROM "arqueo_caja" a WHERE a."turno_caja_id" = NEW."id") THEN
    RAISE EXCEPTION 'No se puede cerrar el turno sin arqueo ciego confirmado' USING ERRCODE = 'NH080';
  END IF;
  IF (NEW."base_inicial", NEW."terminal_id", NEW."cajero_id", NEW."abierto_en", NEW."base_entregada_por_id")
     IS DISTINCT FROM (OLD."base_inicial", OLD."terminal_id", OLD."cajero_id", OLD."abierto_en", OLD."base_entregada_por_id") THEN
    RAISE EXCEPTION 'Datos de apertura del turno son inmutables' USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "turno_caja_transicion_trg" BEFORE UPDATE ON "turno_caja"
  FOR EACH ROW EXECUTE FUNCTION nh_turno_caja_transicion();

-- Facturar/cobrar exige turno ABIERTO (RF-18). El arqueo exige turno EN_ARQUEO.
CREATE OR REPLACE FUNCTION nh_exigir_turno_abierto() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  est text;
BEGIN
  IF NEW."turno_caja_id" IS NULL THEN RETURN NEW; END IF;
  SELECT "estado"::text INTO est FROM "turno_caja" WHERE "id" = NEW."turno_caja_id";
  IF est IS DISTINCT FROM 'ABIERTO' THEN
    RAISE EXCEPTION 'Turno de caja no abierto (estado=%)', est USING ERRCODE = 'NH080';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "factura_turno_abierto_trg" BEFORE INSERT ON "factura" FOR EACH ROW EXECUTE FUNCTION nh_exigir_turno_abierto();
CREATE TRIGGER "pago_turno_abierto_trg" BEFORE INSERT ON "pago" FOR EACH ROW EXECUTE FUNCTION nh_exigir_turno_abierto();
CREATE TRIGGER "sangria_turno_abierto_trg" BEFORE INSERT ON "sangria" FOR EACH ROW EXECUTE FUNCTION nh_exigir_turno_abierto();

CREATE OR REPLACE FUNCTION nh_arqueo_requiere_en_arqueo() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "turno_caja" WHERE "id" = NEW."turno_caja_id" AND "estado" = 'EN_ARQUEO') THEN
    RAISE EXCEPTION 'El arqueo ciego requiere el turno en estado EN_ARQUEO' USING ERRCODE = 'NH080';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "arqueo_estado_turno_trg" BEFORE INSERT ON "arqueo_caja"
  FOR EACH ROW EXECUTE FUNCTION nh_arqueo_requiere_en_arqueo();

-- 6.3 Anulación de factura (CB-03): solo mismo turno abierto, sin transmisión fiscal,
--     con aprobación de supervisor consumida y aprobador distinto del cajero.
CREATE OR REPLACE FUNCTION nh_factura_anulacion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  apr record;
  turno_estado text;
BEGIN
  IF OLD."estado" = 'ANULADA' THEN
    RAISE EXCEPTION 'Factura %-% ya anulada', OLD."prefijo", OLD."numero" USING ERRCODE = 'NH080';
  END IF;
  IF NEW."estado" = 'ANULADA' THEN
    IF OLD."estado_fiscal" IN ('TRANSMITIDA', 'ACEPTADA') THEN
      RAISE EXCEPTION 'Factura %-% ya transmitida al ente fiscal: emita Nota Crédito', OLD."prefijo", OLD."numero"
        USING ERRCODE = 'NH040';
    END IF;
    SELECT "estado"::text INTO turno_estado FROM "turno_caja" WHERE "id" = OLD."turno_caja_id";
    IF turno_estado <> 'ABIERTO' THEN
      RAISE EXCEPTION 'El turno de la factura %-% ya no está abierto: emita Nota Crédito', OLD."prefijo", OLD."numero"
        USING ERRCODE = 'NH040';
    END IF;
    SELECT * INTO apr FROM "aprobacion_supervisor" WHERE "id" = NEW."aprobacion_anulacion_id";
    IF apr IS NULL OR apr."codigo_accion" <> 'factura:anular' OR apr."estado" <> 'CONSUMIDA'
       OR apr."recurso_id" IS DISTINCT FROM OLD."id"::text THEN
      RAISE EXCEPTION 'Anulación sin aprobación de supervisor válida para esta factura' USING ERRCODE = 'NH010';
    END IF;
    IF apr."aprobador_id" = OLD."cajero_id" THEN
      RAISE EXCEPTION 'El cajero que facturó no puede aprobar su propia anulación' USING ERRCODE = 'NH010';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "factura_anulacion_trg" BEFORE UPDATE OF "estado" ON "factura"
  FOR EACH ROW EXECUTE FUNCTION nh_factura_anulacion();

-- 6.4 Portería: el QR solo se valida UNA vez y desde CARGADO (CB-07 barrera 3).
--     Quien cobró la factura no puede liberar la salida.
CREATE OR REPLACE FUNCTION nh_orden_salida_porteria() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  cajero uuid;
BEGIN
  IF OLD."porteria_escaneado_en" IS NOT NULL AND
     (NEW."porteria_escaneado_en", NEW."porteria_usuario_id") IS DISTINCT FROM (OLD."porteria_escaneado_en", OLD."porteria_usuario_id") THEN
    RAISE EXCEPTION 'Orden de salida % ya validada en portería', OLD."numero" USING ERRCODE = 'NH060';
  END IF;
  IF OLD."porteria_escaneado_en" IS NULL AND NEW."porteria_escaneado_en" IS NOT NULL THEN
    IF OLD."estado" <> 'CARGADO' THEN
      RAISE EXCEPTION 'Orden de salida % no está CARGADA (estado=%)', OLD."numero", OLD."estado" USING ERRCODE = 'NH080';
    END IF;
    IF NEW."porteria_usuario_id" IS NULL THEN
      RAISE EXCEPTION 'Validación de portería sin usuario' USING ERRCODE = 'NH080';
    END IF;
    SELECT f."cajero_id" INTO cajero FROM "factura" f WHERE f."id" = OLD."factura_id";
    IF cajero = NEW."porteria_usuario_id" THEN
      RAISE EXCEPTION 'Quien cobró la factura no puede validar la salida en portería' USING ERRCODE = 'NH010';
    END IF;
  END IF;
  IF NEW."qr_token_hash" IS DISTINCT FROM OLD."qr_token_hash" OR NEW."factura_id" IS DISTINCT FROM OLD."factura_id" THEN
    RAISE EXCEPTION 'QR y factura de la orden de salida son inmutables' USING ERRCODE = 'NH020';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "orden_salida_porteria_trg" BEFORE UPDATE ON "orden_salida"
  FOR EACH ROW EXECUTE FUNCTION nh_orden_salida_porteria();

-- 6.5 Periodo contable: CERRADO es definitivo
CREATE OR REPLACE FUNCTION nh_periodo_contable_transicion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."estado" = 'CERRADO' THEN
    RAISE EXCEPTION 'Periodo %-% cerrado definitivamente', OLD."anio", OLD."mes" USING ERRCODE = 'NH030';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "periodo_contable_transicion_trg" BEFORE UPDATE ON "periodo_contable"
  FOR EACH ROW EXECUTE FUNCTION nh_periodo_contable_transicion();

-- -----------------------------------------------------------------------------
-- 7. SEGREGACIÓN DE FUNCIONES ENTRE TABLAS
-- -----------------------------------------------------------------------------

-- 7.1 Recepción: quien creó la OC no puede recibirla (CB-07 barrera 1)
CREATE OR REPLACE FUNCTION nh_sod_recepcion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "orden_compra" oc WHERE oc."id" = NEW."orden_compra_id"
             AND NEW."recibido_por_id" IN (oc."creada_por_id", oc."aprobada_por_id")) THEN
    RAISE EXCEPTION 'Quien creó o aprobó la OC no puede recibir la mercancía' USING ERRCODE = 'NH010';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "orden_compra" oc WHERE oc."id" = NEW."orden_compra_id"
                 AND oc."estado" IN ('APROBADA', 'RECIBIDA_PARCIAL')) THEN
    RAISE EXCEPTION 'Solo se recibe contra una OC aprobada' USING ERRCODE = 'NH080';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "recepcion_sod_trg" BEFORE INSERT ON "recepcion"
  FOR EACH ROW EXECUTE FUNCTION nh_sod_recepcion();

-- 7.2 Acta de discrepancia: la aprueba alguien distinto de quien recibió
CREATE OR REPLACE FUNCTION nh_sod_discrepancia() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."aprobada_por_id" IS NOT NULL AND EXISTS (
      SELECT 1 FROM "recepcion" r WHERE r."id" = NEW."recepcion_id" AND r."recibido_por_id" = NEW."aprobada_por_id") THEN
    RAISE EXCEPTION 'Quien recibió no puede aprobar el acta de discrepancia' USING ERRCODE = 'NH010';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "acta_discrepancia_sod_trg" BEFORE INSERT OR UPDATE ON "acta_discrepancia"
  FOR EACH ROW EXECUTE FUNCTION nh_sod_discrepancia();

-- 7.3 Pago a proveedor: quien creó el proveedor no autoriza su pago
CREATE OR REPLACE FUNCTION nh_sod_pago_proveedor() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."aprobado_por_id" IS NOT NULL AND EXISTS (
      SELECT 1 FROM "proveedor" p WHERE p."id" = NEW."proveedor_id" AND p."creado_por_id" = NEW."aprobado_por_id") THEN
    RAISE EXCEPTION 'Quien creó el proveedor no puede autorizar pagos a ese proveedor' USING ERRCODE = 'NH010';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "pago_proveedor_sod_trg" BEFORE INSERT OR UPDATE ON "pago_proveedor"
  FOR EACH ROW EXECUTE FUNCTION nh_sod_pago_proveedor();

-- 7.4 SoD estática: ningún usuario puede reunir dos permisos en conflicto
CREATE OR REPLACE FUNCTION nh_sod_estatica() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v record;
BEGIN
  SELECT u."usuario_id", c."descripcion" INTO v
  FROM "conflicto_sod" c
  JOIN "rol_permiso" ra ON ra."permiso_id" = c."permiso_a_id"
  JOIN "usuario_rol" u ON u."rol_id" = ra."rol_id"
  JOIN "rol_permiso" rb ON rb."permiso_id" = c."permiso_b_id"
  JOIN "usuario_rol" u2 ON u2."rol_id" = rb."rol_id" AND u2."usuario_id" = u."usuario_id"
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Conflicto de segregación de funciones para el usuario %: %', v."usuario_id", v."descripcion"
      USING ERRCODE = 'NH010';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "usuario_rol_sod_trg" AFTER INSERT OR UPDATE ON "usuario_rol"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION nh_sod_estatica();
CREATE CONSTRAINT TRIGGER "rol_permiso_sod_trg" AFTER INSERT OR UPDATE ON "rol_permiso"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION nh_sod_estatica();
CREATE CONSTRAINT TRIGGER "conflicto_sod_trg" AFTER INSERT OR UPDATE ON "conflicto_sod"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION nh_sod_estatica();

ALTER TABLE "conflicto_sod"
  ADD CONSTRAINT "conflicto_sod_distintos_chk" CHECK ("permiso_a_id" <> "permiso_b_id");

-- -----------------------------------------------------------------------------
-- 8. MERMA TÉCNICA DE CORTE (CB-05)
--    Acumula salidas del mes por SKU y bloquea mermas que superen el tope %
--    de su categoría sobre las salidas del mes (supuesto documentado §4.3).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION nh_kardex_merma() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  per int := (extract(year FROM NEW."fecha_contable")::int * 100) + extract(month FROM NEW."fecha_contable")::int;
  tope numeric;
  mm record;
BEGIN
  IF NEW."naturaleza" <> 'SALIDA' THEN RETURN NEW; END IF;

  INSERT INTO "merma_mensual" ("producto_id", "periodo", "salidas_base", "merma_base", "actualizado_en")
  VALUES (NEW."producto_id", per, 0, 0, now())
  ON CONFLICT ("producto_id", "periodo") DO NOTHING;

  SELECT * INTO mm FROM "merma_mensual" WHERE "producto_id" = NEW."producto_id" AND "periodo" = per FOR UPDATE;

  IF NEW."tipo" = 'SALIDA_MERMA_CORTE' THEN
    SELECT c."tope_merma_pct" INTO tope FROM "producto" p JOIN "categoria" c ON c."id" = p."categoria_id"
      WHERE p."id" = NEW."producto_id";
    IF mm."umbral_superado"
       OR mm."salidas_base" = 0
       OR ((mm."merma_base" + NEW."cantidad") / mm."salidas_base") * 100 > tope THEN
      UPDATE "merma_mensual" SET "umbral_superado" = true, "actualizado_en" = now()
        WHERE "producto_id" = NEW."producto_id" AND "periodo" = per;
      RAISE EXCEPTION 'Merma de corte excede el tope de % %% para el SKU en el periodo %: requiere ajuste con aprobación y revisión de auditoría',
        tope, per USING ERRCODE = 'NH050';
    END IF;
    UPDATE "merma_mensual" SET "merma_base" = "merma_base" + NEW."cantidad", "actualizado_en" = now()
      WHERE "producto_id" = NEW."producto_id" AND "periodo" = per;
  ELSE
    UPDATE "merma_mensual" SET "salidas_base" = "salidas_base" + NEW."cantidad", "actualizado_en" = now()
      WHERE "producto_id" = NEW."producto_id" AND "periodo" = per;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "kardex_merma_trg" BEFORE INSERT ON "kardex_movimiento"
  FOR EACH ROW EXECUTE FUNCTION nh_kardex_merma();
-- Nota: el RAISE revierte también el UPDATE de umbral_superado dentro de la misma
-- transacción; la API registra la alerta MERMA_EXCEDIDA en una transacción aparte.

-- -----------------------------------------------------------------------------
-- 9. BÚSQUEDA DE CATÁLOGO < 300 ms (RNF-01)
--    texto_busqueda normalizado (minúsculas, sin tildes) + índice GIN trigram.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION nh_normalizar_busqueda(texto text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(public.unaccent('public.unaccent'::regdictionary, coalesce(texto, '')))
$$;

CREATE OR REPLACE FUNCTION nh_producto_texto_busqueda() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  marca text;
BEGIN
  SELECT m."nombre" INTO marca FROM "marca" m WHERE m."id" = NEW."marca_id";
  NEW."texto_busqueda" := nh_normalizar_busqueda(concat_ws(' ',
    NEW."sku", NEW."nombre", NEW."referencia_fabricante", marca));
  RETURN NEW;
END $$;
CREATE TRIGGER "producto_texto_busqueda_trg" BEFORE INSERT OR UPDATE OF "sku", "nombre", "referencia_fabricante", "marca_id"
  ON "producto" FOR EACH ROW EXECUTE FUNCTION nh_producto_texto_busqueda();

-- Bloqueo optimista: version se incrementa en cada UPDATE del maestro
CREATE OR REPLACE FUNCTION nh_incrementar_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."version" <> OLD."version" THEN
    RAISE EXCEPTION 'version es administrada por la base de datos' USING ERRCODE = 'NH020';
  END IF;
  NEW."version" := OLD."version" + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER "producto_version_trg" BEFORE UPDATE ON "producto"
  FOR EACH ROW EXECUTE FUNCTION nh_incrementar_version();

-- -----------------------------------------------------------------------------
-- 10. VISTAS DE DOMINIO
-- -----------------------------------------------------------------------------

-- RF-07: disponibilidad vendible de kits = componente más escaso (sin saldo o bloqueado ⇒ 0)
CREATE OR REPLACE VIEW "v_kit_disponibilidad" AS
SELECT kc."kit_id", b."id" AS "bodega_id",
       min(floor(CASE WHEN s."bloqueado_venta" THEN 0 ELSE coalesce(s."disponible", 0) END
                 / kc."cantidad_base"))::numeric(18, 0) AS "disponible"
FROM "kit_componente" kc
CROSS JOIN "bodega" b
LEFT JOIN "inventario_saldo" s ON s."producto_id" = kc."componente_id" AND s."bodega_id" = b."id"
WHERE b."permite_facturacion"
GROUP BY kc."kit_id", b."id";

-- RF-23: cartera por edades
CREATE OR REPLACE VIEW "v_cartera_edades" AS
SELECT c."cliente_id",
       sum(c."saldo") FILTER (WHERE current_date <= c."fecha_vencimiento")                         AS "corriente",
       sum(c."saldo") FILTER (WHERE current_date - c."fecha_vencimiento" BETWEEN 1 AND 30)  AS "d_1_30",
       sum(c."saldo") FILTER (WHERE current_date - c."fecha_vencimiento" BETWEEN 31 AND 60) AS "d_31_60",
       sum(c."saldo") FILTER (WHERE current_date - c."fecha_vencimiento" BETWEEN 61 AND 90) AS "d_61_90",
       sum(c."saldo") FILTER (WHERE current_date - c."fecha_vencimiento" > 90)              AS "d_mas_90",
       sum(c."saldo") AS "total",
       max(current_date - c."fecha_vencimiento") AS "max_dias_mora"
FROM "cuenta_por_cobrar" c
WHERE c."saldo" > 0 AND c."estado" IN ('VIGENTE', 'VENCIDA')
GROUP BY c."cliente_id";

-- -----------------------------------------------------------------------------
-- 11. BITÁCORA INMUTABLE CON CADENA DE HASHES (RF-30)
-- -----------------------------------------------------------------------------
INSERT INTO "audit"."cadena" ("id", "ultima_secuencia", "ultimo_hash")
VALUES (1, 0, repeat('0', 64))
ON CONFLICT ("id") DO NOTHING;

ALTER TABLE "audit"."cadena" ADD CONSTRAINT "cadena_unica_fila_chk" CHECK ("id" = 1);

-- Representación canónica (independiente de TimeZone/DateStyle de la sesión)
CREATE OR REPLACE FUNCTION audit.payload_canonico(e audit.evento) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_array(
    e."secuencia",
    to_char(e."ocurrido_en" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    e."usuario_id", e."terminal_id", host(e."ip"), e."modulo", e."accion", e."entidad",
    e."entidad_id", e."documento", e."valor_anterior", e."valor_nuevo", e."aprobacion_id",
    e."hash_anterior")::text
$$;

CREATE OR REPLACE FUNCTION audit.encadenar_evento() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, audit AS $$
DECLARE
  cab record;
BEGIN
  -- Serializa la cadena: la fila cabeza queda bloqueada hasta el COMMIT
  SELECT * INTO cab FROM audit.cadena WHERE id = 1 FOR UPDATE;
  NEW.secuencia     := cab.ultima_secuencia + 1;
  NEW.ocurrido_en   := clock_timestamp();
  NEW.hash_anterior := cab.ultimo_hash;
  NEW.hash          := encode(sha256(convert_to(audit.payload_canonico(NEW), 'UTF8')), 'hex');
  UPDATE audit.cadena SET ultima_secuencia = NEW.secuencia, ultimo_hash = NEW.hash WHERE id = 1;
  RETURN NEW;
END $$;
CREATE TRIGGER "evento_encadenar_trg" BEFORE INSERT ON "audit"."evento"
  FOR EACH ROW EXECUTE FUNCTION audit.encadenar_evento();

CREATE OR REPLACE FUNCTION audit.bloquear_mutacion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- La cabeza de cadena solo puede ser modificada desde el trigger de inserción
  IF TG_TABLE_NAME = 'cadena' AND TG_OP = 'UPDATE' AND pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Bitácora de auditoría inmutable (% sobre audit.%)', TG_OP, TG_TABLE_NAME USING ERRCODE = 'NH070';
END $$;
CREATE TRIGGER "evento_inmutable_trg" BEFORE UPDATE OR DELETE ON "audit"."evento"
  FOR EACH ROW EXECUTE FUNCTION audit.bloquear_mutacion();
CREATE TRIGGER "evento_sin_truncate_trg" BEFORE TRUNCATE ON "audit"."evento"
  FOR EACH STATEMENT EXECUTE FUNCTION audit.bloquear_mutacion();
CREATE TRIGGER "cadena_inmutable_trg" BEFORE UPDATE OR DELETE ON "audit"."cadena"
  FOR EACH ROW EXECUTE FUNCTION audit.bloquear_mutacion();
CREATE TRIGGER "cadena_sin_truncate_trg" BEFORE TRUNCATE ON "audit"."cadena"
  FOR EACH STATEMENT EXECUTE FUNCTION audit.bloquear_mutacion();

-- Verificación de integridad: devuelve la primera secuencia rota (o NULL si la cadena es íntegra)
CREATE OR REPLACE FUNCTION audit.verificar_cadena() RETURNS bigint
LANGUAGE plpgsql STABLE AS $$
DECLARE
  e audit.evento;
  previo char(64) := repeat('0', 64);
  esperado_seq bigint := 1;
BEGIN
  FOR e IN SELECT * FROM audit.evento ORDER BY secuencia LOOP
    IF e.secuencia <> esperado_seq OR e.hash_anterior <> previo
       OR e.hash <> encode(sha256(convert_to(audit.payload_canonico(e), 'UTF8')), 'hex') THEN
      RETURN e.secuencia;
    END IF;
    previo := e.hash;
    esperado_seq := esperado_seq + 1;
  END LOOP;
  IF (SELECT ultima_secuencia FROM audit.cadena WHERE id = 1) <> esperado_seq - 1 THEN
    RETURN esperado_seq;
  END IF;
  RETURN NULL;
END $$;

-- -----------------------------------------------------------------------------
-- 12. PRIVILEGIOS (si los roles del bootstrap existen)
-- -----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA audit FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_app') THEN
    GRANT USAGE ON SCHEMA public, audit TO nohemi_app;
    GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO nohemi_app;
    GRANT DELETE ON "rol_permiso", "usuario_rol", "usuario_sucursal", "horario_acceso", "producto_relacion",
      "producto_ubicacion", "codigo_barras", "kit_componente", "parametro_sistema" TO nohemi_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nohemi_app;
    GRANT SELECT, INSERT ON audit.evento TO nohemi_app;
    GRANT SELECT ON audit.cadena TO nohemi_app;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA audit TO nohemi_app;
    GRANT EXECUTE ON FUNCTION audit.verificar_cadena() TO nohemi_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nohemi_bi') THEN
    GRANT USAGE ON SCHEMA public, audit TO nohemi_bi;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO nohemi_bi;
    GRANT SELECT ON audit.evento TO nohemi_bi;
  END IF;
END $$;
