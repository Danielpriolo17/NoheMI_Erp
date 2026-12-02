-- NoheMI · Migración inicial (ERD completo, 7 módulos)
-- Extensiones requeridas por índices de búsqueda (RNF-01)
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
CREATE EXTENSION IF NOT EXISTS "unaccent";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "audit";

-- CreateEnum
CREATE TYPE "public"."EstadoRegistro" AS ENUM ('ACTIVO', 'INACTIVO');

-- CreateEnum
CREATE TYPE "public"."TipoBodega" AS ENUM ('MOSTRADOR', 'ALMACEN', 'PATIO_GRANEL', 'CUARENTENA', 'CUSTODIA', 'TRANSITO', 'INVESTIGACION');

-- CreateEnum
CREATE TYPE "public"."TipoTerminal" AS ENUM ('POS', 'VENDEDOR', 'COLECTOR', 'MOVIL', 'PORTERIA');

-- CreateEnum
CREATE TYPE "public"."TipoPermiso" AS ENUM ('ACCION', 'CAMPO');

-- CreateEnum
CREATE TYPE "public"."AlcancePermiso" AS ENUM ('PROPIO', 'SUCURSAL', 'GLOBAL');

-- CreateEnum
CREATE TYPE "public"."EstadoUsuario" AS ENUM ('ACTIVO', 'BLOQUEADO', 'INACTIVO');

-- CreateEnum
CREATE TYPE "public"."EstadoAprobacion" AS ENUM ('EMITIDA', 'CONSUMIDA', 'EXPIRADA', 'RECHAZADA');

-- CreateEnum
CREATE TYPE "public"."TipoDocumento" AS ENUM ('FACTURA_ELECTRONICA', 'TIRILLA_POS', 'FACTURA_CONTINGENCIA', 'NOTA_CREDITO', 'NOTA_DEBITO', 'REMISION', 'RECIBO_CAJA', 'ORDEN_COMPRA', 'RECEPCION', 'TRASLADO', 'AJUSTE', 'COTIZACION', 'PREVENTA', 'VALE_RETIRO', 'ORDEN_SALIDA', 'SANGRIA', 'COMPROBANTE_EGRESO', 'CONTEO');

-- CreateEnum
CREATE TYPE "public"."TipoImpuesto" AS ENUM ('IVA', 'INC', 'RETEFUENTE', 'RETEIVA', 'RETEICA');

-- CreateEnum
CREATE TYPE "public"."EstadoProducto" AS ENUM ('ACTIVO', 'INACTIVO', 'DESCONTINUADO');

-- CreateEnum
CREATE TYPE "public"."ClasificacionAbc" AS ENUM ('A', 'B', 'C');

-- CreateEnum
CREATE TYPE "public"."TipoRelacionProducto" AS ENUM ('SUSTITUTO', 'COMPLEMENTARIO');

-- CreateEnum
CREATE TYPE "public"."NaturalezaMovimiento" AS ENUM ('ENTRADA', 'SALIDA');

-- CreateEnum
CREATE TYPE "public"."TipoMovimientoKardex" AS ENUM ('ENTRADA_COMPRA', 'ENTRADA_TRASLADO', 'ENTRADA_DEVOLUCION_CLIENTE', 'ENTRADA_CANCELACION_CUSTODIA', 'ENTRADA_AJUSTE', 'ENTRADA_KIT_COMPONENTE_DEVUELTO', 'SALIDA_VENTA', 'SALIDA_TRASLADO', 'SALIDA_DEVOLUCION_PROVEEDOR', 'SALIDA_AJUSTE', 'SALIDA_MERMA_CORTE', 'SALIDA_AVERIA');

-- CreateEnum
CREATE TYPE "public"."TipoMovimientoCustodia" AS ENUM ('INGRESO_FACTURA', 'RETIRO', 'CANCELACION');

-- CreateEnum
CREATE TYPE "public"."EstadoSerie" AS ENUM ('EN_STOCK', 'VENDIDA', 'EN_CUSTODIA', 'ENTREGADA', 'DEVUELTA', 'EN_GARANTIA', 'DADA_DE_BAJA');

-- CreateEnum
CREATE TYPE "public"."TipoIdentificacion" AS ENUM ('NIT', 'CC', 'CE', 'PASAPORTE', 'NIT_EXTRANJERO');

-- CreateEnum
CREATE TYPE "public"."SegmentoCliente" AS ENUM ('MOSTRADOR', 'MAYORISTA', 'CONTRATISTA', 'INSTITUCIONAL');

-- CreateEnum
CREATE TYPE "public"."EstadoOrdenCompra" AS ENUM ('BORRADOR', 'APROBADA', 'RECIBIDA_PARCIAL', 'RECIBIDA', 'CERRADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "public"."EstadoRecepcion" AS ENUM ('EN_CONTEO', 'PENDIENTE_APROBACION', 'APROBADA', 'RECHAZADA');

-- CreateEnum
CREATE TYPE "public"."TipoDiscrepancia" AS ENUM ('FALTANTE', 'SOBRANTE', 'AVERIA');

-- CreateEnum
CREATE TYPE "public"."EstadoTraslado" AS ENUM ('EN_TRANSITO', 'RECIBIDO', 'RECIBIDO_CON_DIFERENCIA', 'ANULADO');

-- CreateEnum
CREATE TYPE "public"."EstadoConteo" AS ENUM ('PROGRAMADO', 'EN_CONTEO', 'EN_RECONTEO', 'PENDIENTE_APROBACION', 'APROBADO', 'ANULADO');

-- CreateEnum
CREATE TYPE "public"."MotivoAjuste" AS ENUM ('MERMA', 'ROTURA', 'ROBO', 'ERROR_DIGITACION', 'MERMA_CORTE', 'STOCK_FANTASMA', 'CONTEO_CICLICO', 'CONCILIACION_CONTINGENCIA');

-- CreateEnum
CREATE TYPE "public"."EstadoAprobable" AS ENUM ('PENDIENTE', 'APROBADO', 'RECHAZADO', 'ANULADO');

-- CreateEnum
CREATE TYPE "public"."EstadoCotizacion" AS ENUM ('BORRADOR', 'EMITIDA', 'CONVERTIDA_PARCIAL', 'CONVERTIDA', 'VENCIDA', 'ANULADA');

-- CreateEnum
CREATE TYPE "public"."EstadoPreventa" AS ENUM ('ABIERTA', 'COBRADA', 'ANULADA', 'VENCIDA');

-- CreateEnum
CREATE TYPE "public"."TipoFactura" AS ENUM ('ELECTRONICA', 'POS', 'CONTINGENCIA');

-- CreateEnum
CREATE TYPE "public"."EstadoFactura" AS ENUM ('EMITIDA', 'ANULADA');

-- CreateEnum
CREATE TYPE "public"."EstadoFiscal" AS ENUM ('NO_APLICA', 'PENDIENTE', 'TRANSMITIDA', 'ACEPTADA', 'RECHAZADA');

-- CreateEnum
CREATE TYPE "public"."ModalidadEntrega" AS ENUM ('INMEDIATA', 'DOMICILIO', 'PARCIAL');

-- CreateEnum
CREATE TYPE "public"."TipoNotaCredito" AS ENUM ('DEVOLUCION', 'ANULACION', 'CANCELACION_CUSTODIA', 'DESCUENTO', 'FALTANTE_STOCK');

-- CreateEnum
CREATE TYPE "public"."DestinoSaldoNc" AS ENUM ('ABONO_CARTERA', 'SALDO_FAVOR', 'REEMBOLSO');

-- CreateEnum
CREATE TYPE "public"."DestinoInventarioDevolucion" AS ENUM ('VENDIBLE', 'AVERIAS', 'NO_APLICA');

-- CreateEnum
CREATE TYPE "public"."EstadoNotaCredito" AS ENUM ('SOLICITADA', 'INSPECCIONADA', 'APROBADA', 'EMITIDA', 'RECHAZADA');

-- CreateEnum
CREATE TYPE "public"."EstadoAlistamiento" AS ENUM ('PENDIENTE', 'EN_ALISTAMIENTO', 'ALISTADA', 'CON_FALTANTE', 'ANULADA');

-- CreateEnum
CREATE TYPE "public"."TipoOrdenSalida" AS ENUM ('RETIRO_INMEDIATO', 'DOMICILIO', 'RETIRO_PARCIAL');

-- CreateEnum
CREATE TYPE "public"."EstadoOrdenSalida" AS ENUM ('PENDIENTE_ALISTAMIENTO', 'EN_ALISTAMIENTO', 'CARGADO', 'EN_RUTA', 'ENTREGADO', 'ENTREGA_PARCIAL', 'RECHAZADO', 'ANULADO');

-- CreateEnum
CREATE TYPE "public"."EstadoRuta" AS ENUM ('PLANEADA', 'EN_CARGUE', 'EN_RUTA', 'FINALIZADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "public"."TipoVehiculo" AS ENUM ('PROPIO', 'TERCERO');

-- CreateEnum
CREATE TYPE "public"."EstadoTurnoCaja" AS ENUM ('ABIERTO', 'EN_ARQUEO', 'CERRADO');

-- CreateEnum
CREATE TYPE "public"."MedioPago" AS ENUM ('EFECTIVO', 'TARJETA_DEBITO', 'TARJETA_CREDITO', 'TRANSFERENCIA', 'CHEQUE', 'CREDITO_INTERNO', 'SALDO_FAVOR');

-- CreateEnum
CREATE TYPE "public"."EstadoConfirmacionPago" AS ENUM ('NO_REQUIERE', 'PENDIENTE', 'CONFIRMADO', 'RECHAZADO');

-- CreateEnum
CREATE TYPE "public"."DestinoSangria" AS ENUM ('BOVEDA', 'CONSIGNACION', 'CAJA_MENOR');

-- CreateEnum
CREATE TYPE "public"."TipoEventoCajon" AS ENUM ('APERTURA_EN_TRANSACCION', 'APERTURA_MANUAL');

-- CreateEnum
CREATE TYPE "public"."TipoReciboCaja" AS ENUM ('ABONO_CARTERA', 'ANTICIPO');

-- CreateEnum
CREATE TYPE "public"."OrigenSaldoFavor" AS ENUM ('NOTA_CREDITO', 'ANTICIPO', 'SOBRANTE_PAGO');

-- CreateEnum
CREATE TYPE "public"."EstadoCartera" AS ENUM ('VIGENTE', 'VENCIDA', 'PAGADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "public"."EstadoCxp" AS ENUM ('PENDIENTE', 'PROGRAMADA', 'PAGADA_PARCIAL', 'PAGADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "public"."EstadoPagoProveedor" AS ENUM ('PROGRAMADO', 'APROBADO', 'PAGADO', 'ANULADO');

-- CreateEnum
CREATE TYPE "public"."TipoGasto" AS ENUM ('FIJO', 'VARIABLE');

-- CreateEnum
CREATE TYPE "public"."OrigenGasto" AS ENUM ('CAJA_MENOR', 'BANCO');

-- CreateEnum
CREATE TYPE "public"."TipoContrato" AS ENUM ('INDEFINIDO', 'FIJO', 'OBRA_LABOR', 'APRENDIZAJE', 'PRESTACION_SERVICIOS');

-- CreateEnum
CREATE TYPE "public"."TipoMarcacion" AS ENUM ('ENTRADA', 'SALIDA');

-- CreateEnum
CREATE TYPE "public"."MetodoMarcacion" AS ENUM ('BIOMETRICO', 'TARJETA', 'PIN');

-- CreateEnum
CREATE TYPE "public"."TipoNovedad" AS ENUM ('PERMISO', 'VACACIONES', 'INCAPACIDAD', 'LICENCIA', 'SUSPENSION');

-- CreateEnum
CREATE TYPE "public"."TipoReglaComision" AS ENUM ('PORCENTAJE_FIJO', 'ESCALONADO_META', 'POR_MARGEN', 'POR_LINEA');

-- CreateEnum
CREATE TYPE "public"."BaseComision" AS ENUM ('FACTURADO', 'RECAUDADO');

-- CreateEnum
CREATE TYPE "public"."EstadoPeriodo" AS ENUM ('ABIERTO', 'EN_CIERRE', 'CERRADO');

-- CreateEnum
CREATE TYPE "public"."TipoConceptoNomina" AS ENUM ('DEVENGADO', 'DEDUCCION', 'PROVISION');

-- CreateEnum
CREATE TYPE "public"."SeveridadAlerta" AS ENUM ('BAJA', 'MEDIA', 'ALTA', 'CRITICA');

-- CreateEnum
CREATE TYPE "public"."EstadoAlerta" AS ENUM ('ABIERTA', 'EN_REVISION', 'DESCARTADA', 'CONFIRMADA');

-- CreateEnum
CREATE TYPE "public"."EstadoSync" AS ENUM ('RECIBIDA', 'PROCESADA', 'PROCESADA_CON_CONFLICTO', 'RECHAZADA');

-- CreateTable
CREATE TABLE "public"."empresa" (
    "id" UUID NOT NULL,
    "tipo_identificacion" "public"."TipoIdentificacion" NOT NULL DEFAULT 'NIT',
    "nit" VARCHAR(20) NOT NULL,
    "dv" VARCHAR(1),
    "razon_social" VARCHAR(200) NOT NULL,
    "nombre_comercial" VARCHAR(200),
    "regimen" VARCHAR(60) NOT NULL,
    "direccion" VARCHAR(250),
    "telefono" VARCHAR(40),
    "email" VARCHAR(150),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "empresa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."sucursal" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "direccion" VARCHAR(250),
    "ciudad" VARCHAR(80),
    "telefono" VARCHAR(40),
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sucursal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."bodega" (
    "id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "tipo" "public"."TipoBodega" NOT NULL,
    "es_virtual" BOOLEAN NOT NULL DEFAULT false,
    "permite_facturacion" BOOLEAN NOT NULL DEFAULT false,
    "permite_despacho" BOOLEAN NOT NULL DEFAULT false,
    "permite_recepcion" BOOLEAN NOT NULL DEFAULT false,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bodega_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ubicacion" (
    "id" UUID NOT NULL,
    "bodega_id" UUID NOT NULL,
    "codigo" VARCHAR(40) NOT NULL,
    "zona" VARCHAR(20) NOT NULL,
    "pasillo" VARCHAR(20),
    "estanteria" VARCHAR(20),
    "nivel" VARCHAR(20),
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ubicacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."usuario" (
    "id" UUID NOT NULL,
    "username" VARCHAR(60) NOT NULL,
    "nombre_completo" VARCHAR(150) NOT NULL,
    "email" VARCHAR(150),
    "password_hash" VARCHAR(255) NOT NULL,
    "pin_hash" VARCHAR(255),
    "totp_secret_enc" BYTEA,
    "es_supervisor" BOOLEAN NOT NULL DEFAULT false,
    "estado" "public"."EstadoUsuario" NOT NULL DEFAULT 'ACTIVO',
    "intentos_fallidos" INTEGER NOT NULL DEFAULT 0,
    "intentos_pin" INTEGER NOT NULL DEFAULT 0,
    "bloqueado_hasta" TIMESTAMPTZ(3),
    "debe_cambiar_clave" BOOLEAN NOT NULL DEFAULT true,
    "password_cambiado_en" TIMESTAMPTZ(3),
    "ultimo_acceso_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."rol" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(40) NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "descripcion" VARCHAR(250),
    "es_sistema" BOOLEAN NOT NULL DEFAULT false,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rol_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."permiso" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(80) NOT NULL,
    "tipo" "public"."TipoPermiso" NOT NULL,
    "modulo" VARCHAR(40) NOT NULL,
    "descripcion" VARCHAR(250) NOT NULL,

    CONSTRAINT "permiso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."rol_permiso" (
    "rol_id" UUID NOT NULL,
    "permiso_id" UUID NOT NULL,
    "alcance" "public"."AlcancePermiso" NOT NULL DEFAULT 'GLOBAL',

    CONSTRAINT "rol_permiso_pkey" PRIMARY KEY ("rol_id","permiso_id")
);

-- CreateTable
CREATE TABLE "public"."usuario_rol" (
    "usuario_id" UUID NOT NULL,
    "rol_id" UUID NOT NULL,
    "asignado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "asignado_por_id" UUID,

    CONSTRAINT "usuario_rol_pkey" PRIMARY KEY ("usuario_id","rol_id")
);

-- CreateTable
CREATE TABLE "public"."usuario_sucursal" (
    "usuario_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,

    CONSTRAINT "usuario_sucursal_pkey" PRIMARY KEY ("usuario_id","sucursal_id")
);

-- CreateTable
CREATE TABLE "public"."conflicto_sod" (
    "id" UUID NOT NULL,
    "permiso_a_id" UUID NOT NULL,
    "permiso_b_id" UUID NOT NULL,
    "descripcion" VARCHAR(250) NOT NULL,

    CONSTRAINT "conflicto_sod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."horario_acceso" (
    "id" UUID NOT NULL,
    "rol_id" UUID NOT NULL,
    "dia_semana" SMALLINT NOT NULL,
    "hora_inicio" VARCHAR(5) NOT NULL,
    "hora_fin" VARCHAR(5) NOT NULL,

    CONSTRAINT "horario_acceso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."terminal" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "tipo" "public"."TipoTerminal" NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "bodega_descarga_id" UUID,
    "tope_efectivo" DECIMAL(18,2),
    "clave_publica_dispositivo" TEXT,
    "config_perifericos" JSONB NOT NULL DEFAULT '{}',
    "inactividad_minutos" SMALLINT NOT NULL DEFAULT 5,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "terminal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."aprobacion_supervisor" (
    "id" UUID NOT NULL,
    "codigo_accion" VARCHAR(80) NOT NULL,
    "recurso_tipo" VARCHAR(60),
    "recurso_id" VARCHAR(60),
    "contexto_hash" VARCHAR(64) NOT NULL,
    "motivo" VARCHAR(250),
    "solicitante_id" UUID NOT NULL,
    "aprobador_id" UUID NOT NULL,
    "terminal_id" UUID,
    "estado" "public"."EstadoAprobacion" NOT NULL DEFAULT 'EMITIDA',
    "emitida_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expira_en" TIMESTAMPTZ(3) NOT NULL,
    "consumida_en" TIMESTAMPTZ(3),

    CONSTRAINT "aprobacion_supervisor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."resolucion_fiscal" (
    "id" UUID NOT NULL,
    "tipo_documento" "public"."TipoDocumento" NOT NULL,
    "numero_resolucion" VARCHAR(40) NOT NULL,
    "prefijo" VARCHAR(10) NOT NULL,
    "numero_desde" BIGINT NOT NULL,
    "numero_hasta" BIGINT NOT NULL,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE NOT NULL,
    "es_contingencia" BOOLEAN NOT NULL DEFAULT false,
    "clave_tecnica_enc" BYTEA,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resolucion_fiscal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."consecutivo" (
    "id" UUID NOT NULL,
    "tipo_documento" "public"."TipoDocumento" NOT NULL,
    "prefijo" VARCHAR(10) NOT NULL,
    "resolucion_id" UUID,
    "sucursal_id" UUID,
    "terminal_id" UUID,
    "rango_desde" BIGINT NOT NULL,
    "rango_hasta" BIGINT NOT NULL,
    "siguiente" BIGINT NOT NULL,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "alerta_85_emitida" BOOLEAN NOT NULL DEFAULT false,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "consecutivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."impuesto" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "tipo" "public"."TipoImpuesto" NOT NULL,
    "tarifa_pct" DECIMAL(7,4) NOT NULL,
    "base_minima" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "impuesto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."evento_cajon" (
    "id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "turno_id" UUID,
    "tipo" "public"."TipoEventoCajon" NOT NULL,
    "documento" VARCHAR(40),
    "motivo" VARCHAR(250),
    "ocurrido_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evento_cajon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."parametro_sistema" (
    "clave" VARCHAR(80) NOT NULL,
    "valor" JSONB NOT NULL,
    "descripcion" VARCHAR(250),
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "parametro_sistema_pkey" PRIMARY KEY ("clave")
);

-- CreateTable
CREATE TABLE "public"."marca" (
    "id" UUID NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "marca_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."categoria" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(120) NOT NULL,
    "padre_id" UUID,
    "tope_merma_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "margen_minimo_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tolerancia_conteo_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "categoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."unidad_medida" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(10) NOT NULL,
    "nombre" VARCHAR(40) NOT NULL,
    "decimales" SMALLINT NOT NULL DEFAULT 0,

    CONSTRAINT "unidad_medida_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."producto" (
    "id" UUID NOT NULL,
    "sku" VARCHAR(40) NOT NULL,
    "nombre" VARCHAR(200) NOT NULL,
    "descripcion" TEXT,
    "referencia_fabricante" VARCHAR(80),
    "marca_id" UUID,
    "categoria_id" UUID NOT NULL,
    "unidad_base_id" UUID NOT NULL,
    "impuesto_id" UUID,
    "atributos" JSONB NOT NULL DEFAULT '{}',
    "controla_serie" BOOLEAN NOT NULL DEFAULT false,
    "garantia_dias" INTEGER NOT NULL DEFAULT 0,
    "es_kit" BOOLEAN NOT NULL DEFAULT false,
    "peso_kg_base" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "volumen_m3_base" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "cpp" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "costo_ultimo" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "clasificacion_abc" "public"."ClasificacionAbc",
    "texto_busqueda" TEXT NOT NULL DEFAULT '',
    "estado" "public"."EstadoProducto" NOT NULL DEFAULT 'ACTIVO',
    "version" INTEGER NOT NULL DEFAULT 1,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "producto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."producto_unidad" (
    "id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "unidad_id" UUID NOT NULL,
    "factor_a_base" DECIMAL(18,6) NOT NULL,
    "es_compra" BOOLEAN NOT NULL DEFAULT false,
    "es_venta" BOOLEAN NOT NULL DEFAULT true,
    "es_predeterminada_venta" BOOLEAN NOT NULL DEFAULT false,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "producto_unidad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."codigo_barras" (
    "codigo" VARCHAR(40) NOT NULL,
    "producto_id" UUID NOT NULL,
    "producto_unidad_id" UUID NOT NULL,

    CONSTRAINT "codigo_barras_pkey" PRIMARY KEY ("codigo")
);

-- CreateTable
CREATE TABLE "public"."producto_relacion" (
    "producto_id" UUID NOT NULL,
    "relacionado_id" UUID NOT NULL,
    "tipo" "public"."TipoRelacionProducto" NOT NULL,
    "prioridad" SMALLINT NOT NULL DEFAULT 0,

    CONSTRAINT "producto_relacion_pkey" PRIMARY KEY ("producto_id","relacionado_id","tipo")
);

-- CreateTable
CREATE TABLE "public"."producto_ubicacion" (
    "producto_id" UUID NOT NULL,
    "ubicacion_id" UUID NOT NULL,
    "es_primaria" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "producto_ubicacion_pkey" PRIMARY KEY ("producto_id","ubicacion_id")
);

-- CreateTable
CREATE TABLE "public"."kit_componente" (
    "kit_id" UUID NOT NULL,
    "componente_id" UUID NOT NULL,
    "cantidad_base" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "kit_componente_pkey" PRIMARY KEY ("kit_id","componente_id")
);

-- CreateTable
CREATE TABLE "public"."inventario_saldo" (
    "producto_id" UUID NOT NULL,
    "bodega_id" UUID NOT NULL,
    "fisico" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "disponible" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "reservado" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "custodia" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "faltante_por_conciliar" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "stock_minimo" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "stock_maximo" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "dias_reposicion" SMALLINT NOT NULL DEFAULT 0,
    "bloqueado_venta" BOOLEAN NOT NULL DEFAULT false,
    "motivo_bloqueo" VARCHAR(250),
    "version" INTEGER NOT NULL DEFAULT 1,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inventario_saldo_pkey" PRIMARY KEY ("producto_id","bodega_id")
);

-- CreateTable
CREATE TABLE "public"."kardex_movimiento" (
    "id" BIGSERIAL NOT NULL,
    "producto_id" UUID NOT NULL,
    "bodega_id" UUID NOT NULL,
    "tipo" "public"."TipoMovimientoKardex" NOT NULL,
    "naturaleza" "public"."NaturalezaMovimiento" NOT NULL,
    "cantidad" DECIMAL(18,4) NOT NULL,
    "saldo_anterior" DECIMAL(18,4) NOT NULL,
    "saldo_nuevo" DECIMAL(18,4) NOT NULL,
    "costo_unitario" DECIMAL(18,6) NOT NULL,
    "costo_total" DECIMAL(18,2) NOT NULL,
    "cpp_anterior" DECIMAL(18,6) NOT NULL,
    "cpp_nuevo" DECIMAL(18,6) NOT NULL,
    "documento_tipo" "public"."TipoDocumento" NOT NULL,
    "documento_id" UUID NOT NULL,
    "documento_numero" VARCHAR(40) NOT NULL,
    "usuario_id" UUID NOT NULL,
    "terminal_id" UUID,
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kardex_movimiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."custodia_saldo" (
    "id" UUID NOT NULL,
    "factura_linea_id" UUID NOT NULL,
    "cliente_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "bodega_id" UUID NOT NULL,
    "cantidad_facturada" DECIMAL(18,4) NOT NULL,
    "cantidad_entregada" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cantidad_cancelada" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "costo_unitario" DECIMAL(18,6) NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "custodia_saldo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."movimiento_custodia" (
    "id" UUID NOT NULL,
    "custodia_saldo_id" UUID NOT NULL,
    "tipo" "public"."TipoMovimientoCustodia" NOT NULL,
    "cantidad" DECIMAL(18,4) NOT NULL,
    "vale_retiro_id" UUID,
    "nota_credito_id" UUID,
    "usuario_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimiento_custodia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."serie" (
    "id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "numero" VARCHAR(80) NOT NULL,
    "estado" "public"."EstadoSerie" NOT NULL DEFAULT 'EN_STOCK',
    "bodega_id" UUID,
    "recepcion_linea_id" UUID,
    "factura_linea_id" UUID,
    "orden_salida_id" UUID,
    "garantia_hasta" DATE,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "serie_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."merma_mensual" (
    "producto_id" UUID NOT NULL,
    "periodo" INTEGER NOT NULL,
    "salidas_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "merma_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "umbral_superado" BOOLEAN NOT NULL DEFAULT false,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "merma_mensual_pkey" PRIMARY KEY ("producto_id","periodo")
);

-- CreateTable
CREATE TABLE "public"."tercero" (
    "id" UUID NOT NULL,
    "tipo_identificacion" "public"."TipoIdentificacion" NOT NULL,
    "numero_identificacion" VARCHAR(20) NOT NULL,
    "dv" VARCHAR(1),
    "razon_social" VARCHAR(200) NOT NULL,
    "email" VARCHAR(150),
    "telefono" VARCHAR(40),
    "direccion" VARCHAR(250),
    "ciudad" VARCHAR(80),
    "regimen" VARCHAR(60),
    "responsabilidades_fiscales" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "creado_por_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tercero_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."proveedor" (
    "id" UUID NOT NULL,
    "tercero_id" UUID NOT NULL,
    "plazo_dias" INTEGER NOT NULL DEFAULT 0,
    "tiempo_entrega_dias" INTEGER NOT NULL DEFAULT 0,
    "descuento_pactado_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "pronto_pago_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "pronto_pago_dias" INTEGER NOT NULL DEFAULT 0,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "creado_por_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proveedor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."proveedor_producto" (
    "proveedor_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "referencia_proveedor" VARCHAR(80),
    "ultimo_costo" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "tiempo_entrega_dias" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "proveedor_producto_pkey" PRIMARY KEY ("proveedor_id","producto_id")
);

-- CreateTable
CREATE TABLE "public"."orden_compra" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "proveedor_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "bodega_id" UUID NOT NULL,
    "estado" "public"."EstadoOrdenCompra" NOT NULL DEFAULT 'BORRADOR',
    "fecha" DATE NOT NULL,
    "fecha_esperada" DATE,
    "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "impuestos" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "observaciones" TEXT,
    "creada_por_id" UUID NOT NULL,
    "aprobada_por_id" UUID,
    "aprobada_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orden_compra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."orden_compra_linea" (
    "id" UUID NOT NULL,
    "orden_compra_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "producto_unidad_id" UUID NOT NULL,
    "cantidad" DECIMAL(18,4) NOT NULL,
    "cantidad_base" DECIMAL(18,4) NOT NULL,
    "costo_unitario" DECIMAL(18,6) NOT NULL,
    "descuento_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "impuesto_id" UUID,
    "cantidad_recibida_base" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "orden_compra_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."recepcion" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "orden_compra_id" UUID NOT NULL,
    "bodega_id" UUID NOT NULL,
    "remision_proveedor" VARCHAR(40),
    "factura_proveedor_numero" VARCHAR(40),
    "valor_flete" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "valor_seguro" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "estado" "public"."EstadoRecepcion" NOT NULL DEFAULT 'EN_CONTEO',
    "recibido_por_id" UUID NOT NULL,
    "aprobada_por_id" UUID,
    "aprobada_en" TIMESTAMPTZ(3),
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recepcion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."recepcion_linea" (
    "id" UUID NOT NULL,
    "recepcion_id" UUID NOT NULL,
    "orden_compra_linea_id" UUID,
    "producto_id" UUID NOT NULL,
    "cantidad_contada_base" DECIMAL(18,4) NOT NULL,
    "cantidad_averiada_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "costo_unitario_base" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "ubicacion_id" UUID,

    CONSTRAINT "recepcion_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."acta_discrepancia" (
    "id" UUID NOT NULL,
    "recepcion_id" UUID NOT NULL,
    "recepcion_linea_id" UUID,
    "producto_id" UUID NOT NULL,
    "tipo" "public"."TipoDiscrepancia" NOT NULL,
    "cantidad_base" DECIMAL(18,4) NOT NULL,
    "observacion" TEXT,
    "estado" "public"."EstadoAprobable" NOT NULL DEFAULT 'PENDIENTE',
    "aprobada_por_id" UUID,
    "aprobada_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "acta_discrepancia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."vehiculo" (
    "id" UUID NOT NULL,
    "placa" VARCHAR(10) NOT NULL,
    "tipo" "public"."TipoVehiculo" NOT NULL,
    "capacidad_kg" DECIMAL(12,2) NOT NULL,
    "capacidad_m3" DECIMAL(12,3) NOT NULL,
    "transportador_id" UUID,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "vehiculo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."traslado" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "bodega_origen_id" UUID NOT NULL,
    "bodega_destino_id" UUID NOT NULL,
    "bodega_transito_id" UUID NOT NULL,
    "estado" "public"."EstadoTraslado" NOT NULL DEFAULT 'EN_TRANSITO',
    "despachado_por_id" UUID NOT NULL,
    "responsable_transporte_id" UUID NOT NULL,
    "vehiculo_id" UUID,
    "recibido_por_id" UUID,
    "limite_confirmacion" TIMESTAMPTZ(3) NOT NULL,
    "despachado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recibido_en" TIMESTAMPTZ(3),
    "fecha_contable" DATE NOT NULL,

    CONSTRAINT "traslado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."traslado_linea" (
    "id" UUID NOT NULL,
    "traslado_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "cantidad_enviada_base" DECIMAL(18,4) NOT NULL,
    "cantidad_recibida_base" DECIMAL(18,4),
    "costo_unitario" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "traslado_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."cuenta_investigacion" (
    "id" UUID NOT NULL,
    "traslado_id" UUID NOT NULL,
    "responsable_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "cantidad_base" DECIMAL(18,4) NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,
    "estado" "public"."EstadoAprobable" NOT NULL DEFAULT 'PENDIENTE',
    "resolucion" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cuenta_investigacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."conteo_ciclico" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "bodega_id" UUID NOT NULL,
    "alcance" JSONB NOT NULL,
    "es_urgente" BOOLEAN NOT NULL DEFAULT false,
    "estado" "public"."EstadoConteo" NOT NULL DEFAULT 'PROGRAMADO',
    "creado_por_id" UUID NOT NULL,
    "corte_en" TIMESTAMPTZ(3),
    "aprobado_por_id" UUID,
    "aprobado_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conteo_ciclico_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."conteo_linea" (
    "id" UUID NOT NULL,
    "conteo_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "ubicacion_id" UUID,
    "saldo_congelado" DECIMAL(18,4) NOT NULL,
    "conteo_1" DECIMAL(18,4),
    "conteo_1_por_id" UUID,
    "conteo_2" DECIMAL(18,4),
    "conteo_2_por_id" UUID,
    "requiere_reconteo" BOOLEAN NOT NULL DEFAULT false,
    "diferencia_final" DECIMAL(18,4),

    CONSTRAINT "conteo_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ajuste_inventario" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "bodega_id" UUID NOT NULL,
    "conteo_id" UUID,
    "motivo" "public"."MotivoAjuste" NOT NULL,
    "justificacion" TEXT NOT NULL,
    "estado" "public"."EstadoAprobable" NOT NULL DEFAULT 'PENDIENTE',
    "solicitado_por_id" UUID NOT NULL,
    "aprobado_por_id" UUID,
    "aprobado_en" TIMESTAMPTZ(3),
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ajuste_inventario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ajuste_linea" (
    "id" UUID NOT NULL,
    "ajuste_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "cantidad_base" DECIMAL(18,4) NOT NULL,
    "costo_unitario" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "ajuste_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."lista_precio" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "segmento" "public"."SegmentoCliente" NOT NULL,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "lista_precio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."lista_precio_item" (
    "lista_precio_id" UUID NOT NULL,
    "producto_unidad_id" UUID NOT NULL,
    "precio" DECIMAL(18,6) NOT NULL,
    "vigente_desde" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lista_precio_item_pkey" PRIMARY KEY ("lista_precio_id","producto_unidad_id")
);

-- CreateTable
CREATE TABLE "public"."escala_descuento" (
    "id" UUID NOT NULL,
    "lista_precio_id" UUID NOT NULL,
    "producto_id" UUID,
    "categoria_id" UUID,
    "cantidad_minima_base" DECIMAL(18,4) NOT NULL,
    "descuento_pct" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "escala_descuento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."cliente" (
    "id" UUID NOT NULL,
    "tercero_id" UUID NOT NULL,
    "segmento" "public"."SegmentoCliente" NOT NULL DEFAULT 'MOSTRADOR',
    "lista_precio_id" UUID NOT NULL,
    "cupo_credito" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "plazo_dias" INTEGER NOT NULL DEFAULT 0,
    "dias_gracia" INTEGER NOT NULL DEFAULT 0,
    "bloqueado_mora" BOOLEAN NOT NULL DEFAULT false,
    "vendedor_id" UUID,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cliente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."zona" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "tarifa_flete_base" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "zona_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."cliente_direccion" (
    "id" UUID NOT NULL,
    "cliente_id" UUID NOT NULL,
    "nombre_obra" VARCHAR(120) NOT NULL,
    "direccion" VARCHAR(250) NOT NULL,
    "zona_id" UUID,
    "latitud" DECIMAL(9,6),
    "longitud" DECIMAL(9,6),
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "cliente_direccion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."persona_autorizada" (
    "id" UUID NOT NULL,
    "cliente_id" UUID NOT NULL,
    "nombre" VARCHAR(150) NOT NULL,
    "numero_identificacion" VARCHAR(20) NOT NULL,
    "telefono" VARCHAR(40),
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "persona_autorizada_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."cotizacion" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "cliente_id" UUID NOT NULL,
    "direccion_id" UUID,
    "vendedor_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "estado" "public"."EstadoCotizacion" NOT NULL DEFAULT 'BORRADOR',
    "vigente_hasta" DATE NOT NULL,
    "reserva_hasta" TIMESTAMPTZ(3),
    "condiciones" TEXT,
    "valor_flete" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "impuestos" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cotizacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."cotizacion_linea" (
    "id" UUID NOT NULL,
    "cotizacion_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "producto_unidad_id" UUID NOT NULL,
    "bodega_id" UUID,
    "cantidad" DECIMAL(18,4) NOT NULL,
    "cantidad_base" DECIMAL(18,4) NOT NULL,
    "precio_unitario" DECIMAL(18,6) NOT NULL,
    "descuento_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "cantidad_convertida_base" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "cotizacion_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."preventa" (
    "id" UUID NOT NULL,
    "codigo_ticket" VARCHAR(30) NOT NULL,
    "cliente_id" UUID,
    "vendedor_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "cotizacion_id" UUID,
    "estado" "public"."EstadoPreventa" NOT NULL DEFAULT 'ABIERTA',
    "expira_en" TIMESTAMPTZ(3) NOT NULL,
    "total_estimado" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "preventa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."preventa_linea" (
    "id" UUID NOT NULL,
    "preventa_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "producto_unidad_id" UUID NOT NULL,
    "bodega_id" UUID NOT NULL,
    "cantidad" DECIMAL(18,4) NOT NULL,
    "cantidad_base" DECIMAL(18,4) NOT NULL,
    "precio_unitario" DECIMAL(18,6) NOT NULL,
    "descuento_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,

    CONSTRAINT "preventa_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."factura" (
    "id" UUID NOT NULL,
    "tipo" "public"."TipoFactura" NOT NULL,
    "prefijo" VARCHAR(10) NOT NULL,
    "numero" BIGINT NOT NULL,
    "consecutivo_id" UUID NOT NULL,
    "cliente_id" UUID NOT NULL,
    "direccion_id" UUID,
    "vendedor_id" UUID,
    "cajero_id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "turno_caja_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "preventa_id" UUID,
    "cotizacion_id" UUID,
    "modalidad_entrega" "public"."ModalidadEntrega" NOT NULL DEFAULT 'INMEDIATA',
    "es_credito" BOOLEAN NOT NULL DEFAULT false,
    "fecha_emision" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_contable" DATE NOT NULL,
    "fecha_vencimiento" DATE,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "descuento" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "impuestos" DECIMAL(18,2) NOT NULL,
    "retenciones" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "valor_flete" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL,
    "costo_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "estado" "public"."EstadoFactura" NOT NULL DEFAULT 'EMITIDA',
    "estado_fiscal" "public"."EstadoFiscal" NOT NULL DEFAULT 'PENDIENTE',
    "cufe" VARCHAR(128),
    "respuesta_fiscal" JSONB,
    "offline_uuid" UUID,
    "anulada_en" TIMESTAMPTZ(3),
    "motivo_anulacion" TEXT,
    "aprobacion_anulacion_id" UUID,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "factura_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."factura_linea" (
    "id" UUID NOT NULL,
    "factura_id" UUID NOT NULL,
    "linea" SMALLINT NOT NULL,
    "producto_id" UUID NOT NULL,
    "producto_unidad_id" UUID NOT NULL,
    "bodega_id" UUID NOT NULL,
    "kit_linea_padre_id" UUID,
    "cantidad" DECIMAL(18,4) NOT NULL,
    "cantidad_base" DECIMAL(18,4) NOT NULL,
    "precio_lista" DECIMAL(18,6) NOT NULL,
    "precio_unitario" DECIMAL(18,6) NOT NULL,
    "descuento_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "impuesto_id" UUID,
    "tarifa_impuesto_pct" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "valor_impuesto" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "costo_unitario" DECIMAL(18,6) NOT NULL,
    "cantidad_entregada_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cantidad_devuelta_base" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "factura_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."evento_carrito" (
    "id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "turno_id" UUID,
    "carrito_ref" VARCHAR(40) NOT NULL,
    "producto_id" UUID NOT NULL,
    "cantidad" DECIMAL(18,4) NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,
    "ocurrido_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evento_carrito_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."nota_credito" (
    "id" UUID NOT NULL,
    "prefijo" VARCHAR(10) NOT NULL,
    "numero" BIGINT,
    "consecutivo_id" UUID,
    "factura_id" UUID NOT NULL,
    "tipo" "public"."TipoNotaCredito" NOT NULL,
    "motivo" TEXT NOT NULL,
    "destino_saldo" "public"."DestinoSaldoNc" NOT NULL,
    "estado" "public"."EstadoNotaCredito" NOT NULL DEFAULT 'SOLICITADA',
    "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "impuestos" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "solicitada_por_id" UUID NOT NULL,
    "inspeccionada_por_id" UUID,
    "aprobada_por_id" UUID,
    "aprobacion_id" UUID,
    "estado_fiscal" "public"."EstadoFiscal" NOT NULL DEFAULT 'PENDIENTE',
    "cufe" VARCHAR(128),
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nota_credito_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."nota_credito_linea" (
    "id" UUID NOT NULL,
    "nota_credito_id" UUID NOT NULL,
    "factura_linea_id" UUID NOT NULL,
    "cantidad_base" DECIMAL(18,4) NOT NULL,
    "precio_unitario" DECIMAL(18,6) NOT NULL,
    "valor_impuesto" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL,
    "destino_inventario" "public"."DestinoInventarioDevolucion" NOT NULL DEFAULT 'NO_APLICA',

    CONSTRAINT "nota_credito_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."orden_alistamiento" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "factura_id" UUID NOT NULL,
    "bodega_id" UUID NOT NULL,
    "estado" "public"."EstadoAlistamiento" NOT NULL DEFAULT 'PENDIENTE',
    "asignado_a_id" UUID,
    "iniciado_en" TIMESTAMPTZ(3),
    "finalizado_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orden_alistamiento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."orden_alistamiento_linea" (
    "id" UUID NOT NULL,
    "orden_id" UUID NOT NULL,
    "factura_linea_id" UUID NOT NULL,
    "producto_id" UUID NOT NULL,
    "ubicacion_id" UUID,
    "cantidad_base" DECIMAL(18,4) NOT NULL,
    "cantidad_alistada_base" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "faltante_reportado_base" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "orden_alistamiento_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."vale_retiro" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "factura_id" UUID NOT NULL,
    "persona_autorizada_id" UUID NOT NULL,
    "firma_url" VARCHAR(500),
    "emitido_por_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vale_retiro_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ruta" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "fecha" DATE NOT NULL,
    "zona_id" UUID,
    "vehiculo_id" UUID NOT NULL,
    "conductor_id" UUID NOT NULL,
    "estado" "public"."EstadoRuta" NOT NULL DEFAULT 'PLANEADA',
    "peso_total_kg" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "volumen_total_m3" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "creada_por_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ruta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."orden_salida" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "tipo" "public"."TipoOrdenSalida" NOT NULL,
    "factura_id" UUID NOT NULL,
    "vale_retiro_id" UUID,
    "orden_alistamiento_id" UUID,
    "ruta_id" UUID,
    "direccion_id" UUID,
    "estado" "public"."EstadoOrdenSalida" NOT NULL DEFAULT 'PENDIENTE_ALISTAMIENTO',
    "qr_token_hash" VARCHAR(64) NOT NULL,
    "porteria_escaneado_en" TIMESTAMPTZ(3),
    "porteria_usuario_id" UUID,
    "peso_kg" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "volumen_m3" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "valor_flete" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orden_salida_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."orden_salida_linea" (
    "id" UUID NOT NULL,
    "orden_salida_id" UUID NOT NULL,
    "factura_linea_id" UUID NOT NULL,
    "cantidad_base" DECIMAL(18,4) NOT NULL,
    "cantidad_entregada_base" DECIMAL(18,4),

    CONSTRAINT "orden_salida_linea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."prueba_entrega" (
    "id" UUID NOT NULL,
    "orden_salida_id" UUID NOT NULL,
    "resultado" "public"."EstadoOrdenSalida" NOT NULL,
    "recibido_por_nombre" VARCHAR(150) NOT NULL,
    "recibido_por_documento" VARCHAR(20),
    "firma_url" VARCHAR(500) NOT NULL,
    "foto_url" VARCHAR(500),
    "latitud" DECIMAL(9,6),
    "longitud" DECIMAL(9,6),
    "observacion" TEXT,
    "registrado_por_id" UUID NOT NULL,
    "capturado_en" TIMESTAMPTZ(3) NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prueba_entrega_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."liquidacion_flete" (
    "id" UUID NOT NULL,
    "ruta_id" UUID NOT NULL,
    "transportador_id" UUID,
    "valor" DECIMAL(18,2) NOT NULL,
    "estado" "public"."EstadoAprobable" NOT NULL DEFAULT 'PENDIENTE',
    "aprobado_por_id" UUID,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "liquidacion_flete_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."turno_caja" (
    "id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "cajero_id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "base_inicial" DECIMAL(18,2) NOT NULL,
    "base_entregada_por_id" UUID NOT NULL,
    "estado" "public"."EstadoTurnoCaja" NOT NULL DEFAULT 'ABIERTO',
    "terminal_abierto_id" UUID,
    "cajero_abierto_id" UUID,
    "abierto_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cerrado_en" TIMESTAMPTZ(3),

    CONSTRAINT "turno_caja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."referencia_transferencia" (
    "banco_origen" VARCHAR(60) NOT NULL,
    "referencia" VARCHAR(60) NOT NULL,
    "registrado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referencia_transferencia_pkey" PRIMARY KEY ("banco_origen","referencia")
);

-- CreateTable
CREATE TABLE "public"."pago" (
    "id" UUID NOT NULL,
    "turno_caja_id" UUID,
    "factura_id" UUID,
    "recibo_caja_id" UUID,
    "medio" "public"."MedioPago" NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,
    "valor_recibido" DECIMAL(18,2),
    "cambio" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "banco_origen" VARCHAR(60),
    "referencia" VARCHAR(60),
    "numero_aprobacion" VARCHAR(40),
    "saldo_favor_id" UUID,
    "estado_confirmacion" "public"."EstadoConfirmacionPago" NOT NULL DEFAULT 'NO_REQUIERE',
    "confirmado_por_id" UUID,
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pago_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."sangria" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "turno_caja_id" UUID NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,
    "denominaciones" JSONB NOT NULL,
    "destino" "public"."DestinoSangria" NOT NULL,
    "entregado_por_id" UUID NOT NULL,
    "recibido_por_id" UUID NOT NULL,
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sangria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."arqueo_caja" (
    "id" UUID NOT NULL,
    "turno_caja_id" UUID NOT NULL,
    "denominaciones" JSONB NOT NULL,
    "confirmado_por_id" UUID NOT NULL,
    "confirmado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "total_declarado" DECIMAL(18,2) NOT NULL,
    "total_teorico" DECIMAL(18,2) NOT NULL,
    "diferencia_total" DECIMAL(18,2) NOT NULL,
    "tolerancia" DECIMAL(18,2) NOT NULL,
    "dentro_tolerancia" BOOLEAN NOT NULL,
    "observacion" TEXT,

    CONSTRAINT "arqueo_caja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."arqueo_detalle" (
    "arqueo_id" UUID NOT NULL,
    "medio" "public"."MedioPago" NOT NULL,
    "declarado" DECIMAL(18,2) NOT NULL,
    "teorico" DECIMAL(18,2) NOT NULL,
    "diferencia" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "arqueo_detalle_pkey" PRIMARY KEY ("arqueo_id","medio")
);

-- CreateTable
CREATE TABLE "public"."recibo_caja" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "tipo" "public"."TipoReciboCaja" NOT NULL,
    "cliente_id" UUID NOT NULL,
    "turno_caja_id" UUID,
    "total" DECIMAL(18,2) NOT NULL,
    "retenciones" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "registrado_por_id" UUID NOT NULL,
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recibo_caja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."saldo_favor" (
    "id" UUID NOT NULL,
    "cliente_id" UUID NOT NULL,
    "origen" "public"."OrigenSaldoFavor" NOT NULL,
    "nota_credito_id" UUID,
    "recibo_caja_id" UUID,
    "valor_inicial" DECIMAL(18,2) NOT NULL,
    "saldo" DECIMAL(18,2) NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saldo_favor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."cuenta_por_cobrar" (
    "id" UUID NOT NULL,
    "factura_id" UUID NOT NULL,
    "cliente_id" UUID NOT NULL,
    "valor_original" DECIMAL(18,2) NOT NULL,
    "saldo" DECIMAL(18,2) NOT NULL,
    "fecha_vencimiento" DATE NOT NULL,
    "estado" "public"."EstadoCartera" NOT NULL DEFAULT 'VIGENTE',
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cuenta_por_cobrar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."aplicacion_recibo" (
    "id" UUID NOT NULL,
    "recibo_caja_id" UUID NOT NULL,
    "cxc_id" UUID NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,
    "retencion" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "aplicacion_recibo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."gestion_cobro" (
    "id" UUID NOT NULL,
    "cliente_id" UUID NOT NULL,
    "nota" TEXT NOT NULL,
    "compromiso_fecha" DATE,
    "compromiso_valor" DECIMAL(18,2),
    "recordar_en" TIMESTAMPTZ(3),
    "usuario_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gestion_cobro_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."cuenta_bancaria" (
    "id" UUID NOT NULL,
    "banco" VARCHAR(60) NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "tipo" VARCHAR(20) NOT NULL,
    "saldo_actual" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "cuenta_bancaria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."factura_proveedor" (
    "id" UUID NOT NULL,
    "proveedor_id" UUID NOT NULL,
    "numero" VARCHAR(40) NOT NULL,
    "recepcion_id" UUID,
    "fecha_emision" DATE NOT NULL,
    "fecha_vencimiento" DATE NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "impuestos" DECIMAL(18,2) NOT NULL,
    "retenciones" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL,
    "saldo" DECIMAL(18,2) NOT NULL,
    "pronto_pago_pct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "pronto_pago_hasta" DATE,
    "estado" "public"."EstadoCxp" NOT NULL DEFAULT 'PENDIENTE',
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "factura_proveedor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."nota_credito_proveedor" (
    "id" UUID NOT NULL,
    "proveedor_id" UUID NOT NULL,
    "factura_proveedor_id" UUID,
    "numero" VARCHAR(40) NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,
    "saldo" DECIMAL(18,2) NOT NULL,
    "motivo" TEXT NOT NULL,
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nota_credito_proveedor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."pago_proveedor" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "proveedor_id" UUID NOT NULL,
    "cuenta_bancaria_id" UUID,
    "valor" DECIMAL(18,2) NOT NULL,
    "programado_para" DATE NOT NULL,
    "estado" "public"."EstadoPagoProveedor" NOT NULL DEFAULT 'PROGRAMADO',
    "creado_por_id" UUID NOT NULL,
    "aprobado_por_id" UUID,
    "pagado_en" TIMESTAMPTZ(3),
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pago_proveedor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."pago_proveedor_aplicacion" (
    "id" UUID NOT NULL,
    "pago_proveedor_id" UUID NOT NULL,
    "factura_proveedor_id" UUID NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,
    "descuento_pronto_pago" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "pago_proveedor_aplicacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."categoria_gasto" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "tipo" "public"."TipoGasto" NOT NULL,
    "cuenta_contable" VARCHAR(20),
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "categoria_gasto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."centro_costo" (
    "id" UUID NOT NULL,
    "codigo" VARCHAR(20) NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "centro_costo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."caja_menor" (
    "id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "responsable_id" UUID NOT NULL,
    "monto_fondo" DECIMAL(18,2) NOT NULL,
    "saldo" DECIMAL(18,2) NOT NULL,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "caja_menor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."gasto" (
    "id" UUID NOT NULL,
    "numero" VARCHAR(30) NOT NULL,
    "categoria_id" UUID NOT NULL,
    "tercero_id" UUID NOT NULL,
    "centro_costo_id" UUID NOT NULL,
    "origen" "public"."OrigenGasto" NOT NULL,
    "caja_menor_id" UUID,
    "cuenta_bancaria_id" UUID,
    "factura_numero" VARCHAR(40) NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "impuestos" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL,
    "soporte_url" VARCHAR(500),
    "descripcion" TEXT,
    "registrado_por_id" UUID NOT NULL,
    "fecha_contable" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gasto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."reposicion_caja_menor" (
    "id" UUID NOT NULL,
    "caja_menor_id" UUID NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,
    "estado" "public"."EstadoAprobable" NOT NULL DEFAULT 'PENDIENTE',
    "aprobado_por_id" UUID,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reposicion_caja_menor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."empleado" (
    "id" UUID NOT NULL,
    "usuario_id" UUID,
    "tipo_identificacion" "public"."TipoIdentificacion" NOT NULL DEFAULT 'CC',
    "numero_identificacion" VARCHAR(20) NOT NULL,
    "nombres" VARCHAR(100) NOT NULL,
    "apellidos" VARCHAR(100) NOT NULL,
    "cargo" VARCHAR(80) NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "salario_base" DECIMAL(18,2) NOT NULL,
    "tipo_contrato" "public"."TipoContrato" NOT NULL,
    "fecha_ingreso" DATE NOT NULL,
    "fecha_retiro" DATE,
    "cuenta_bancaria_enc" BYTEA,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "empleado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."horario_empleado" (
    "id" UUID NOT NULL,
    "empleado_id" UUID NOT NULL,
    "dia_semana" SMALLINT NOT NULL,
    "hora_inicio" VARCHAR(5) NOT NULL,
    "hora_fin" VARCHAR(5) NOT NULL,

    CONSTRAINT "horario_empleado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."marcacion" (
    "id" UUID NOT NULL,
    "empleado_id" UUID NOT NULL,
    "tipo" "public"."TipoMarcacion" NOT NULL,
    "metodo" "public"."MetodoMarcacion" NOT NULL,
    "terminal_id" UUID,
    "marcado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "marcacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."novedad" (
    "id" UUID NOT NULL,
    "empleado_id" UUID NOT NULL,
    "tipo" "public"."TipoNovedad" NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "soporte_url" VARCHAR(500),
    "estado" "public"."EstadoAprobable" NOT NULL DEFAULT 'PENDIENTE',
    "aprobado_por_id" UUID,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "novedad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."regla_comision" (
    "id" UUID NOT NULL,
    "nombre" VARCHAR(80) NOT NULL,
    "tipo" "public"."TipoReglaComision" NOT NULL,
    "base" "public"."BaseComision" NOT NULL,
    "parametros" JSONB NOT NULL,
    "vigente_desde" DATE NOT NULL,
    "vigente_hasta" DATE,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',

    CONSTRAINT "regla_comision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."periodo_nomina" (
    "id" UUID NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "estado" "public"."EstadoPeriodo" NOT NULL DEFAULT 'ABIERTO',
    "cerrado_por_id" UUID,
    "cerrado_en" TIMESTAMPTZ(3),

    CONSTRAINT "periodo_nomina_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."liquidacion_comision" (
    "id" UUID NOT NULL,
    "periodo_nomina_id" UUID NOT NULL,
    "empleado_id" UUID NOT NULL,
    "regla_id" UUID NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "estado" "public"."EstadoAprobable" NOT NULL DEFAULT 'PENDIENTE',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "liquidacion_comision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."liquidacion_comision_detalle" (
    "id" UUID NOT NULL,
    "liquidacion_id" UUID NOT NULL,
    "factura_id" UUID,
    "nota_credito_id" UUID,
    "recibo_caja_id" UUID,
    "base" DECIMAL(18,2) NOT NULL,
    "porcentaje" DECIMAL(7,4) NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "liquidacion_comision_detalle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."prestamo" (
    "id" UUID NOT NULL,
    "empleado_id" UUID NOT NULL,
    "monto" DECIMAL(18,2) NOT NULL,
    "numero_cuotas" SMALLINT NOT NULL,
    "valor_cuota" DECIMAL(18,2) NOT NULL,
    "saldo" DECIMAL(18,2) NOT NULL,
    "motivo" TEXT,
    "aprobado_por_id" UUID NOT NULL,
    "estado" "public"."EstadoRegistro" NOT NULL DEFAULT 'ACTIVO',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prestamo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."nomina_liquidacion" (
    "id" UUID NOT NULL,
    "periodo_nomina_id" UUID NOT NULL,
    "empleado_id" UUID NOT NULL,
    "total_devengado" DECIMAL(18,2) NOT NULL,
    "total_deducciones" DECIMAL(18,2) NOT NULL,
    "neto" DECIMAL(18,2) NOT NULL,
    "desprendible_url" VARCHAR(500),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nomina_liquidacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."nomina_concepto" (
    "id" UUID NOT NULL,
    "liquidacion_id" UUID NOT NULL,
    "tipo" "public"."TipoConceptoNomina" NOT NULL,
    "codigo" VARCHAR(30) NOT NULL,
    "descripcion" VARCHAR(120) NOT NULL,
    "cantidad" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "valor" DECIMAL(18,2) NOT NULL,
    "prestamo_id" UUID,

    CONSTRAINT "nomina_concepto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."periodo_contable" (
    "anio" SMALLINT NOT NULL,
    "mes" SMALLINT NOT NULL,
    "estado" "public"."EstadoPeriodo" NOT NULL DEFAULT 'ABIERTO',
    "cerrado_por_id" UUID,
    "cerrado_en" TIMESTAMPTZ(3),

    CONSTRAINT "periodo_contable_pkey" PRIMARY KEY ("anio","mes")
);

-- CreateTable
CREATE TABLE "public"."presupuesto_venta" (
    "id" UUID NOT NULL,
    "sucursal_id" UUID NOT NULL,
    "categoria_id" UUID,
    "periodo" INTEGER NOT NULL,
    "valor" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "presupuesto_venta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."alerta_antifraude" (
    "id" UUID NOT NULL,
    "tipo" VARCHAR(60) NOT NULL,
    "severidad" "public"."SeveridadAlerta" NOT NULL,
    "usuario_sujeto_id" UUID,
    "sucursal_id" UUID,
    "detalle" JSONB NOT NULL,
    "estado" "public"."EstadoAlerta" NOT NULL DEFAULT 'ABIERTA',
    "revisada_por_id" UUID,
    "revisada_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alerta_antifraude_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."exportacion_contable" (
    "anio" SMALLINT NOT NULL,
    "mes" SMALLINT NOT NULL,
    "tipo" VARCHAR(40) NOT NULL,
    "formato" VARCHAR(10) NOT NULL,
    "archivo_url" VARCHAR(500) NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "generado_por_id" UUID NOT NULL,
    "generado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exportacion_contable_pkey" PRIMARY KEY ("anio","mes","tipo","formato")
);

-- CreateTable
CREATE TABLE "public"."outbox_evento" (
    "id" BIGSERIAL NOT NULL,
    "agregado" VARCHAR(60) NOT NULL,
    "agregado_id" VARCHAR(60) NOT NULL,
    "tipo_evento" VARCHAR(80) NOT NULL,
    "payload" JSONB NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "procesado_en" TIMESTAMPTZ(3),
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "ultimo_error" TEXT,

    CONSTRAINT "outbox_evento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."sync_transaccion" (
    "id" UUID NOT NULL,
    "terminal_id" UUID NOT NULL,
    "secuencia_terminal" BIGINT NOT NULL,
    "offline_uuid" UUID NOT NULL,
    "tipo" VARCHAR(40) NOT NULL,
    "payload" JSONB NOT NULL,
    "estado" "public"."EstadoSync" NOT NULL DEFAULT 'RECIBIDA',
    "conflicto" JSONB,
    "recibida_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "procesada_en" TIMESTAMPTZ(3),

    CONSTRAINT "sync_transaccion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit"."evento" (
    "id" BIGSERIAL NOT NULL,
    "secuencia" BIGINT NOT NULL DEFAULT '0',
    "ocurrido_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario_id" UUID,
    "terminal_id" UUID,
    "ip" INET,
    "modulo" VARCHAR(40) NOT NULL,
    "accion" VARCHAR(60) NOT NULL,
    "entidad" VARCHAR(60) NOT NULL,
    "entidad_id" VARCHAR(60),
    "documento" VARCHAR(40),
    "valor_anterior" JSONB,
    "valor_nuevo" JSONB,
    "aprobacion_id" UUID,
    "hash_anterior" CHAR(64) NOT NULL DEFAULT '',
    "hash" CHAR(64) NOT NULL DEFAULT '',

    CONSTRAINT "evento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit"."cadena" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "ultima_secuencia" BIGINT NOT NULL DEFAULT '0',
    "ultimo_hash" CHAR(64) NOT NULL DEFAULT '0000000000000000000000000000000000000000000000000000000000000000',

    CONSTRAINT "cadena_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "empresa_nit_key" ON "public"."empresa"("nit");

-- CreateIndex
CREATE UNIQUE INDEX "sucursal_codigo_key" ON "public"."sucursal"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "bodega_codigo_key" ON "public"."bodega"("codigo");

-- CreateIndex
CREATE INDEX "bodega_sucursal_id_idx" ON "public"."bodega"("sucursal_id");

-- CreateIndex
CREATE UNIQUE INDEX "ubicacion_bodega_id_codigo_key" ON "public"."ubicacion"("bodega_id", "codigo");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_username_key" ON "public"."usuario"("username");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_email_key" ON "public"."usuario"("email");

-- CreateIndex
CREATE UNIQUE INDEX "rol_codigo_key" ON "public"."rol"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "permiso_codigo_key" ON "public"."permiso"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "conflicto_sod_permiso_a_id_permiso_b_id_key" ON "public"."conflicto_sod"("permiso_a_id", "permiso_b_id");

-- CreateIndex
CREATE UNIQUE INDEX "horario_acceso_rol_id_dia_semana_key" ON "public"."horario_acceso"("rol_id", "dia_semana");

-- CreateIndex
CREATE UNIQUE INDEX "terminal_codigo_key" ON "public"."terminal"("codigo");

-- CreateIndex
CREATE INDEX "aprobacion_supervisor_solicitante_id_emitida_en_idx" ON "public"."aprobacion_supervisor"("solicitante_id", "emitida_en");

-- CreateIndex
CREATE INDEX "aprobacion_supervisor_aprobador_id_emitida_en_idx" ON "public"."aprobacion_supervisor"("aprobador_id", "emitida_en");

-- CreateIndex
CREATE UNIQUE INDEX "resolucion_fiscal_prefijo_numero_desde_key" ON "public"."resolucion_fiscal"("prefijo", "numero_desde");

-- CreateIndex
CREATE INDEX "consecutivo_tipo_documento_terminal_id_idx" ON "public"."consecutivo"("tipo_documento", "terminal_id");

-- CreateIndex
CREATE UNIQUE INDEX "consecutivo_prefijo_rango_desde_key" ON "public"."consecutivo"("prefijo", "rango_desde");

-- CreateIndex
CREATE UNIQUE INDEX "impuesto_codigo_key" ON "public"."impuesto"("codigo");

-- CreateIndex
CREATE INDEX "evento_cajon_terminal_id_ocurrido_en_idx" ON "public"."evento_cajon"("terminal_id", "ocurrido_en");

-- CreateIndex
CREATE UNIQUE INDEX "marca_nombre_key" ON "public"."marca"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "categoria_codigo_key" ON "public"."categoria"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "unidad_medida_codigo_key" ON "public"."unidad_medida"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "producto_sku_key" ON "public"."producto"("sku");

-- CreateIndex
CREATE INDEX "producto_texto_busqueda_trgm_idx" ON "public"."producto" USING GIN("texto_busqueda" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "producto_atributos_gin_idx" ON "public"."producto" USING GIN("atributos" jsonb_path_ops);

-- CreateIndex
CREATE INDEX "producto_categoria_id_idx" ON "public"."producto"("categoria_id");

-- CreateIndex
CREATE INDEX "producto_marca_id_idx" ON "public"."producto"("marca_id");

-- CreateIndex
CREATE UNIQUE INDEX "producto_unidad_producto_id_unidad_id_key" ON "public"."producto_unidad"("producto_id", "unidad_id");

-- CreateIndex
CREATE INDEX "codigo_barras_producto_id_idx" ON "public"."codigo_barras"("producto_id");

-- CreateIndex
CREATE INDEX "inventario_saldo_bodega_id_idx" ON "public"."inventario_saldo"("bodega_id");

-- CreateIndex
CREATE INDEX "kardex_movimiento_producto_id_bodega_id_id_idx" ON "public"."kardex_movimiento"("producto_id", "bodega_id", "id");

-- CreateIndex
CREATE INDEX "kardex_movimiento_documento_tipo_documento_id_idx" ON "public"."kardex_movimiento"("documento_tipo", "documento_id");

-- CreateIndex
CREATE INDEX "kardex_movimiento_fecha_contable_idx" ON "public"."kardex_movimiento"("fecha_contable");

-- CreateIndex
CREATE UNIQUE INDEX "custodia_saldo_factura_linea_id_key" ON "public"."custodia_saldo"("factura_linea_id");

-- CreateIndex
CREATE INDEX "custodia_saldo_cliente_id_idx" ON "public"."custodia_saldo"("cliente_id");

-- CreateIndex
CREATE INDEX "custodia_saldo_producto_id_bodega_id_idx" ON "public"."custodia_saldo"("producto_id", "bodega_id");

-- CreateIndex
CREATE INDEX "movimiento_custodia_custodia_saldo_id_idx" ON "public"."movimiento_custodia"("custodia_saldo_id");

-- CreateIndex
CREATE UNIQUE INDEX "serie_producto_id_numero_key" ON "public"."serie"("producto_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "tercero_tipo_identificacion_numero_identificacion_key" ON "public"."tercero"("tipo_identificacion", "numero_identificacion");

-- CreateIndex
CREATE UNIQUE INDEX "proveedor_tercero_id_key" ON "public"."proveedor"("tercero_id");

-- CreateIndex
CREATE UNIQUE INDEX "orden_compra_numero_key" ON "public"."orden_compra"("numero");

-- CreateIndex
CREATE INDEX "orden_compra_proveedor_id_fecha_idx" ON "public"."orden_compra"("proveedor_id", "fecha");

-- CreateIndex
CREATE INDEX "orden_compra_linea_orden_compra_id_idx" ON "public"."orden_compra_linea"("orden_compra_id");

-- CreateIndex
CREATE UNIQUE INDEX "recepcion_numero_key" ON "public"."recepcion"("numero");

-- CreateIndex
CREATE INDEX "recepcion_orden_compra_id_idx" ON "public"."recepcion"("orden_compra_id");

-- CreateIndex
CREATE INDEX "recepcion_linea_recepcion_id_idx" ON "public"."recepcion_linea"("recepcion_id");

-- CreateIndex
CREATE UNIQUE INDEX "vehiculo_placa_key" ON "public"."vehiculo"("placa");

-- CreateIndex
CREATE UNIQUE INDEX "traslado_numero_key" ON "public"."traslado"("numero");

-- CreateIndex
CREATE INDEX "traslado_estado_limite_confirmacion_idx" ON "public"."traslado"("estado", "limite_confirmacion");

-- CreateIndex
CREATE INDEX "traslado_linea_traslado_id_idx" ON "public"."traslado_linea"("traslado_id");

-- CreateIndex
CREATE UNIQUE INDEX "conteo_ciclico_numero_key" ON "public"."conteo_ciclico"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "conteo_linea_conteo_id_producto_id_ubicacion_id_key" ON "public"."conteo_linea"("conteo_id", "producto_id", "ubicacion_id");

-- CreateIndex
CREATE UNIQUE INDEX "ajuste_inventario_numero_key" ON "public"."ajuste_inventario"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "lista_precio_codigo_key" ON "public"."lista_precio"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "cliente_tercero_id_key" ON "public"."cliente"("tercero_id");

-- CreateIndex
CREATE UNIQUE INDEX "zona_codigo_key" ON "public"."zona"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "persona_autorizada_cliente_id_numero_identificacion_key" ON "public"."persona_autorizada"("cliente_id", "numero_identificacion");

-- CreateIndex
CREATE UNIQUE INDEX "cotizacion_numero_key" ON "public"."cotizacion"("numero");

-- CreateIndex
CREATE INDEX "cotizacion_vendedor_id_creado_en_idx" ON "public"."cotizacion"("vendedor_id", "creado_en");

-- CreateIndex
CREATE UNIQUE INDEX "preventa_codigo_ticket_key" ON "public"."preventa"("codigo_ticket");

-- CreateIndex
CREATE UNIQUE INDEX "factura_preventa_id_key" ON "public"."factura"("preventa_id");

-- CreateIndex
CREATE UNIQUE INDEX "factura_cufe_key" ON "public"."factura"("cufe");

-- CreateIndex
CREATE UNIQUE INDEX "factura_offline_uuid_key" ON "public"."factura"("offline_uuid");

-- CreateIndex
CREATE UNIQUE INDEX "factura_aprobacion_anulacion_id_key" ON "public"."factura"("aprobacion_anulacion_id");

-- CreateIndex
CREATE INDEX "factura_cliente_id_fecha_emision_idx" ON "public"."factura"("cliente_id", "fecha_emision");

-- CreateIndex
CREATE INDEX "factura_turno_caja_id_idx" ON "public"."factura"("turno_caja_id");

-- CreateIndex
CREATE INDEX "factura_fecha_contable_idx" ON "public"."factura"("fecha_contable");

-- CreateIndex
CREATE INDEX "factura_estado_fiscal_idx" ON "public"."factura"("estado_fiscal");

-- CreateIndex
CREATE UNIQUE INDEX "factura_prefijo_numero_key" ON "public"."factura"("prefijo", "numero");

-- CreateIndex
CREATE INDEX "factura_linea_producto_id_idx" ON "public"."factura_linea"("producto_id");

-- CreateIndex
CREATE UNIQUE INDEX "factura_linea_factura_id_linea_key" ON "public"."factura_linea"("factura_id", "linea");

-- CreateIndex
CREATE INDEX "evento_carrito_usuario_id_ocurrido_en_idx" ON "public"."evento_carrito"("usuario_id", "ocurrido_en");

-- CreateIndex
CREATE UNIQUE INDEX "nota_credito_aprobacion_id_key" ON "public"."nota_credito"("aprobacion_id");

-- CreateIndex
CREATE UNIQUE INDEX "nota_credito_cufe_key" ON "public"."nota_credito"("cufe");

-- CreateIndex
CREATE INDEX "nota_credito_factura_id_idx" ON "public"."nota_credito"("factura_id");

-- CreateIndex
CREATE UNIQUE INDEX "nota_credito_prefijo_numero_key" ON "public"."nota_credito"("prefijo", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "orden_alistamiento_numero_key" ON "public"."orden_alistamiento"("numero");

-- CreateIndex
CREATE INDEX "orden_alistamiento_bodega_id_estado_idx" ON "public"."orden_alistamiento"("bodega_id", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "vale_retiro_numero_key" ON "public"."vale_retiro"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "ruta_numero_key" ON "public"."ruta"("numero");

-- CreateIndex
CREATE INDEX "ruta_fecha_estado_idx" ON "public"."ruta"("fecha", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "orden_salida_numero_key" ON "public"."orden_salida"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "orden_salida_vale_retiro_id_key" ON "public"."orden_salida"("vale_retiro_id");

-- CreateIndex
CREATE UNIQUE INDEX "orden_salida_qr_token_hash_key" ON "public"."orden_salida"("qr_token_hash");

-- CreateIndex
CREATE INDEX "orden_salida_estado_idx" ON "public"."orden_salida"("estado");

-- CreateIndex
CREATE INDEX "orden_salida_ruta_id_idx" ON "public"."orden_salida"("ruta_id");

-- CreateIndex
CREATE UNIQUE INDEX "prueba_entrega_orden_salida_id_key" ON "public"."prueba_entrega"("orden_salida_id");

-- CreateIndex
CREATE UNIQUE INDEX "liquidacion_flete_ruta_id_key" ON "public"."liquidacion_flete"("ruta_id");

-- CreateIndex
CREATE UNIQUE INDEX "turno_caja_terminal_abierto_id_key" ON "public"."turno_caja"("terminal_abierto_id");

-- CreateIndex
CREATE UNIQUE INDEX "turno_caja_cajero_abierto_id_key" ON "public"."turno_caja"("cajero_abierto_id");

-- CreateIndex
CREATE INDEX "turno_caja_cajero_id_abierto_en_idx" ON "public"."turno_caja"("cajero_id", "abierto_en");

-- CreateIndex
CREATE INDEX "pago_turno_caja_id_medio_idx" ON "public"."pago"("turno_caja_id", "medio");

-- CreateIndex
CREATE INDEX "pago_factura_id_idx" ON "public"."pago"("factura_id");

-- CreateIndex
CREATE UNIQUE INDEX "pago_banco_origen_referencia_key" ON "public"."pago"("banco_origen", "referencia");

-- CreateIndex
CREATE UNIQUE INDEX "sangria_numero_key" ON "public"."sangria"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "arqueo_caja_turno_caja_id_key" ON "public"."arqueo_caja"("turno_caja_id");

-- CreateIndex
CREATE UNIQUE INDEX "recibo_caja_numero_key" ON "public"."recibo_caja"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "saldo_favor_nota_credito_id_key" ON "public"."saldo_favor"("nota_credito_id");

-- CreateIndex
CREATE UNIQUE INDEX "saldo_favor_recibo_caja_id_key" ON "public"."saldo_favor"("recibo_caja_id");

-- CreateIndex
CREATE INDEX "saldo_favor_cliente_id_idx" ON "public"."saldo_favor"("cliente_id");

-- CreateIndex
CREATE UNIQUE INDEX "cuenta_por_cobrar_factura_id_key" ON "public"."cuenta_por_cobrar"("factura_id");

-- CreateIndex
CREATE INDEX "cuenta_por_cobrar_cliente_id_estado_idx" ON "public"."cuenta_por_cobrar"("cliente_id", "estado");

-- CreateIndex
CREATE INDEX "cuenta_por_cobrar_fecha_vencimiento_idx" ON "public"."cuenta_por_cobrar"("fecha_vencimiento");

-- CreateIndex
CREATE UNIQUE INDEX "cuenta_bancaria_numero_key" ON "public"."cuenta_bancaria"("numero");

-- CreateIndex
CREATE INDEX "factura_proveedor_fecha_vencimiento_estado_idx" ON "public"."factura_proveedor"("fecha_vencimiento", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "factura_proveedor_proveedor_id_numero_key" ON "public"."factura_proveedor"("proveedor_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "nota_credito_proveedor_proveedor_id_numero_key" ON "public"."nota_credito_proveedor"("proveedor_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "pago_proveedor_numero_key" ON "public"."pago_proveedor"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "categoria_gasto_codigo_key" ON "public"."categoria_gasto"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "centro_costo_codigo_key" ON "public"."centro_costo"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "gasto_numero_key" ON "public"."gasto"("numero");

-- CreateIndex
CREATE INDEX "gasto_centro_costo_id_fecha_contable_idx" ON "public"."gasto"("centro_costo_id", "fecha_contable");

-- CreateIndex
CREATE UNIQUE INDEX "gasto_tercero_id_factura_numero_key" ON "public"."gasto"("tercero_id", "factura_numero");

-- CreateIndex
CREATE UNIQUE INDEX "empleado_usuario_id_key" ON "public"."empleado"("usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "empleado_numero_identificacion_key" ON "public"."empleado"("numero_identificacion");

-- CreateIndex
CREATE UNIQUE INDEX "horario_empleado_empleado_id_dia_semana_key" ON "public"."horario_empleado"("empleado_id", "dia_semana");

-- CreateIndex
CREATE INDEX "marcacion_empleado_id_marcado_en_idx" ON "public"."marcacion"("empleado_id", "marcado_en");

-- CreateIndex
CREATE UNIQUE INDEX "periodo_nomina_desde_hasta_key" ON "public"."periodo_nomina"("desde", "hasta");

-- CreateIndex
CREATE UNIQUE INDEX "liquidacion_comision_periodo_nomina_id_empleado_id_regla_id_key" ON "public"."liquidacion_comision"("periodo_nomina_id", "empleado_id", "regla_id");

-- CreateIndex
CREATE UNIQUE INDEX "nomina_liquidacion_periodo_nomina_id_empleado_id_key" ON "public"."nomina_liquidacion"("periodo_nomina_id", "empleado_id");

-- CreateIndex
CREATE UNIQUE INDEX "presupuesto_venta_sucursal_id_categoria_id_periodo_key" ON "public"."presupuesto_venta"("sucursal_id", "categoria_id", "periodo");

-- CreateIndex
CREATE INDEX "alerta_antifraude_estado_creado_en_idx" ON "public"."alerta_antifraude"("estado", "creado_en");

-- CreateIndex
CREATE INDEX "outbox_evento_procesado_en_id_idx" ON "public"."outbox_evento"("procesado_en", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sync_transaccion_offline_uuid_key" ON "public"."sync_transaccion"("offline_uuid");

-- CreateIndex
CREATE UNIQUE INDEX "sync_transaccion_terminal_id_secuencia_terminal_key" ON "public"."sync_transaccion"("terminal_id", "secuencia_terminal");

-- CreateIndex
CREATE UNIQUE INDEX "evento_secuencia_key" ON "audit"."evento"("secuencia");

-- CreateIndex
CREATE INDEX "evento_usuario_id_ocurrido_en_idx" ON "audit"."evento"("usuario_id", "ocurrido_en");

-- CreateIndex
CREATE INDEX "evento_entidad_entidad_id_idx" ON "audit"."evento"("entidad", "entidad_id");

-- CreateIndex
CREATE INDEX "evento_ocurrido_en_idx" ON "audit"."evento"("ocurrido_en");

-- AddForeignKey
ALTER TABLE "public"."bodega" ADD CONSTRAINT "bodega_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ubicacion" ADD CONSTRAINT "ubicacion_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."rol_permiso" ADD CONSTRAINT "rol_permiso_rol_id_fkey" FOREIGN KEY ("rol_id") REFERENCES "public"."rol"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."rol_permiso" ADD CONSTRAINT "rol_permiso_permiso_id_fkey" FOREIGN KEY ("permiso_id") REFERENCES "public"."permiso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."usuario_rol" ADD CONSTRAINT "usuario_rol_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."usuario_rol" ADD CONSTRAINT "usuario_rol_rol_id_fkey" FOREIGN KEY ("rol_id") REFERENCES "public"."rol"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."usuario_rol" ADD CONSTRAINT "usuario_rol_asignado_por_id_fkey" FOREIGN KEY ("asignado_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."usuario_sucursal" ADD CONSTRAINT "usuario_sucursal_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."usuario_sucursal" ADD CONSTRAINT "usuario_sucursal_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."conflicto_sod" ADD CONSTRAINT "conflicto_sod_permiso_a_id_fkey" FOREIGN KEY ("permiso_a_id") REFERENCES "public"."permiso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."conflicto_sod" ADD CONSTRAINT "conflicto_sod_permiso_b_id_fkey" FOREIGN KEY ("permiso_b_id") REFERENCES "public"."permiso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."horario_acceso" ADD CONSTRAINT "horario_acceso_rol_id_fkey" FOREIGN KEY ("rol_id") REFERENCES "public"."rol"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."terminal" ADD CONSTRAINT "terminal_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."terminal" ADD CONSTRAINT "terminal_bodega_descarga_id_fkey" FOREIGN KEY ("bodega_descarga_id") REFERENCES "public"."bodega"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."aprobacion_supervisor" ADD CONSTRAINT "aprobacion_supervisor_solicitante_id_fkey" FOREIGN KEY ("solicitante_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."aprobacion_supervisor" ADD CONSTRAINT "aprobacion_supervisor_aprobador_id_fkey" FOREIGN KEY ("aprobador_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."aprobacion_supervisor" ADD CONSTRAINT "aprobacion_supervisor_terminal_id_fkey" FOREIGN KEY ("terminal_id") REFERENCES "public"."terminal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."consecutivo" ADD CONSTRAINT "consecutivo_resolucion_id_fkey" FOREIGN KEY ("resolucion_id") REFERENCES "public"."resolucion_fiscal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."consecutivo" ADD CONSTRAINT "consecutivo_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."consecutivo" ADD CONSTRAINT "consecutivo_terminal_id_fkey" FOREIGN KEY ("terminal_id") REFERENCES "public"."terminal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."evento_cajon" ADD CONSTRAINT "evento_cajon_terminal_id_fkey" FOREIGN KEY ("terminal_id") REFERENCES "public"."terminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."evento_cajon" ADD CONSTRAINT "evento_cajon_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."evento_cajon" ADD CONSTRAINT "evento_cajon_turno_id_fkey" FOREIGN KEY ("turno_id") REFERENCES "public"."turno_caja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."categoria" ADD CONSTRAINT "categoria_padre_id_fkey" FOREIGN KEY ("padre_id") REFERENCES "public"."categoria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."producto" ADD CONSTRAINT "producto_marca_id_fkey" FOREIGN KEY ("marca_id") REFERENCES "public"."marca"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."producto" ADD CONSTRAINT "producto_categoria_id_fkey" FOREIGN KEY ("categoria_id") REFERENCES "public"."categoria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."producto" ADD CONSTRAINT "producto_unidad_base_id_fkey" FOREIGN KEY ("unidad_base_id") REFERENCES "public"."unidad_medida"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."producto" ADD CONSTRAINT "producto_impuesto_id_fkey" FOREIGN KEY ("impuesto_id") REFERENCES "public"."impuesto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."producto_unidad" ADD CONSTRAINT "producto_unidad_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."producto_unidad" ADD CONSTRAINT "producto_unidad_unidad_id_fkey" FOREIGN KEY ("unidad_id") REFERENCES "public"."unidad_medida"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."codigo_barras" ADD CONSTRAINT "codigo_barras_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."codigo_barras" ADD CONSTRAINT "codigo_barras_producto_unidad_id_fkey" FOREIGN KEY ("producto_unidad_id") REFERENCES "public"."producto_unidad"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."producto_relacion" ADD CONSTRAINT "producto_relacion_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."producto_relacion" ADD CONSTRAINT "producto_relacion_relacionado_id_fkey" FOREIGN KEY ("relacionado_id") REFERENCES "public"."producto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."producto_ubicacion" ADD CONSTRAINT "producto_ubicacion_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."producto_ubicacion" ADD CONSTRAINT "producto_ubicacion_ubicacion_id_fkey" FOREIGN KEY ("ubicacion_id") REFERENCES "public"."ubicacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."kit_componente" ADD CONSTRAINT "kit_componente_kit_id_fkey" FOREIGN KEY ("kit_id") REFERENCES "public"."producto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."kit_componente" ADD CONSTRAINT "kit_componente_componente_id_fkey" FOREIGN KEY ("componente_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."inventario_saldo" ADD CONSTRAINT "inventario_saldo_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."inventario_saldo" ADD CONSTRAINT "inventario_saldo_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."kardex_movimiento" ADD CONSTRAINT "kardex_movimiento_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."kardex_movimiento" ADD CONSTRAINT "kardex_movimiento_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."kardex_movimiento" ADD CONSTRAINT "kardex_movimiento_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."kardex_movimiento" ADD CONSTRAINT "kardex_movimiento_terminal_id_fkey" FOREIGN KEY ("terminal_id") REFERENCES "public"."terminal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."custodia_saldo" ADD CONSTRAINT "custodia_saldo_factura_linea_id_fkey" FOREIGN KEY ("factura_linea_id") REFERENCES "public"."factura_linea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."custodia_saldo" ADD CONSTRAINT "custodia_saldo_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."custodia_saldo" ADD CONSTRAINT "custodia_saldo_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."custodia_saldo" ADD CONSTRAINT "custodia_saldo_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."movimiento_custodia" ADD CONSTRAINT "movimiento_custodia_custodia_saldo_id_fkey" FOREIGN KEY ("custodia_saldo_id") REFERENCES "public"."custodia_saldo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."movimiento_custodia" ADD CONSTRAINT "movimiento_custodia_vale_retiro_id_fkey" FOREIGN KEY ("vale_retiro_id") REFERENCES "public"."vale_retiro"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."movimiento_custodia" ADD CONSTRAINT "movimiento_custodia_nota_credito_id_fkey" FOREIGN KEY ("nota_credito_id") REFERENCES "public"."nota_credito"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."movimiento_custodia" ADD CONSTRAINT "movimiento_custodia_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."serie" ADD CONSTRAINT "serie_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."serie" ADD CONSTRAINT "serie_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."serie" ADD CONSTRAINT "serie_recepcion_linea_id_fkey" FOREIGN KEY ("recepcion_linea_id") REFERENCES "public"."recepcion_linea"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."serie" ADD CONSTRAINT "serie_factura_linea_id_fkey" FOREIGN KEY ("factura_linea_id") REFERENCES "public"."factura_linea"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."serie" ADD CONSTRAINT "serie_orden_salida_id_fkey" FOREIGN KEY ("orden_salida_id") REFERENCES "public"."orden_salida"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."merma_mensual" ADD CONSTRAINT "merma_mensual_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."tercero" ADD CONSTRAINT "tercero_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."proveedor" ADD CONSTRAINT "proveedor_tercero_id_fkey" FOREIGN KEY ("tercero_id") REFERENCES "public"."tercero"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."proveedor" ADD CONSTRAINT "proveedor_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."proveedor_producto" ADD CONSTRAINT "proveedor_producto_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."proveedor_producto" ADD CONSTRAINT "proveedor_producto_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_compra" ADD CONSTRAINT "orden_compra_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_compra" ADD CONSTRAINT "orden_compra_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_compra" ADD CONSTRAINT "orden_compra_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_compra" ADD CONSTRAINT "orden_compra_creada_por_id_fkey" FOREIGN KEY ("creada_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_compra" ADD CONSTRAINT "orden_compra_aprobada_por_id_fkey" FOREIGN KEY ("aprobada_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_compra_linea" ADD CONSTRAINT "orden_compra_linea_orden_compra_id_fkey" FOREIGN KEY ("orden_compra_id") REFERENCES "public"."orden_compra"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_compra_linea" ADD CONSTRAINT "orden_compra_linea_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_compra_linea" ADD CONSTRAINT "orden_compra_linea_producto_unidad_id_fkey" FOREIGN KEY ("producto_unidad_id") REFERENCES "public"."producto_unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_compra_linea" ADD CONSTRAINT "orden_compra_linea_impuesto_id_fkey" FOREIGN KEY ("impuesto_id") REFERENCES "public"."impuesto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recepcion" ADD CONSTRAINT "recepcion_orden_compra_id_fkey" FOREIGN KEY ("orden_compra_id") REFERENCES "public"."orden_compra"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recepcion" ADD CONSTRAINT "recepcion_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recepcion" ADD CONSTRAINT "recepcion_recibido_por_id_fkey" FOREIGN KEY ("recibido_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recepcion" ADD CONSTRAINT "recepcion_aprobada_por_id_fkey" FOREIGN KEY ("aprobada_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recepcion_linea" ADD CONSTRAINT "recepcion_linea_recepcion_id_fkey" FOREIGN KEY ("recepcion_id") REFERENCES "public"."recepcion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recepcion_linea" ADD CONSTRAINT "recepcion_linea_orden_compra_linea_id_fkey" FOREIGN KEY ("orden_compra_linea_id") REFERENCES "public"."orden_compra_linea"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recepcion_linea" ADD CONSTRAINT "recepcion_linea_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recepcion_linea" ADD CONSTRAINT "recepcion_linea_ubicacion_id_fkey" FOREIGN KEY ("ubicacion_id") REFERENCES "public"."ubicacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."acta_discrepancia" ADD CONSTRAINT "acta_discrepancia_recepcion_id_fkey" FOREIGN KEY ("recepcion_id") REFERENCES "public"."recepcion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."acta_discrepancia" ADD CONSTRAINT "acta_discrepancia_recepcion_linea_id_fkey" FOREIGN KEY ("recepcion_linea_id") REFERENCES "public"."recepcion_linea"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."acta_discrepancia" ADD CONSTRAINT "acta_discrepancia_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."acta_discrepancia" ADD CONSTRAINT "acta_discrepancia_aprobada_por_id_fkey" FOREIGN KEY ("aprobada_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."vehiculo" ADD CONSTRAINT "vehiculo_transportador_id_fkey" FOREIGN KEY ("transportador_id") REFERENCES "public"."tercero"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."traslado" ADD CONSTRAINT "traslado_bodega_origen_id_fkey" FOREIGN KEY ("bodega_origen_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."traslado" ADD CONSTRAINT "traslado_bodega_destino_id_fkey" FOREIGN KEY ("bodega_destino_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."traslado" ADD CONSTRAINT "traslado_bodega_transito_id_fkey" FOREIGN KEY ("bodega_transito_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."traslado" ADD CONSTRAINT "traslado_despachado_por_id_fkey" FOREIGN KEY ("despachado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."traslado" ADD CONSTRAINT "traslado_responsable_transporte_id_fkey" FOREIGN KEY ("responsable_transporte_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."traslado" ADD CONSTRAINT "traslado_recibido_por_id_fkey" FOREIGN KEY ("recibido_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."traslado" ADD CONSTRAINT "traslado_vehiculo_id_fkey" FOREIGN KEY ("vehiculo_id") REFERENCES "public"."vehiculo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."traslado_linea" ADD CONSTRAINT "traslado_linea_traslado_id_fkey" FOREIGN KEY ("traslado_id") REFERENCES "public"."traslado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."traslado_linea" ADD CONSTRAINT "traslado_linea_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cuenta_investigacion" ADD CONSTRAINT "cuenta_investigacion_traslado_id_fkey" FOREIGN KEY ("traslado_id") REFERENCES "public"."traslado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cuenta_investigacion" ADD CONSTRAINT "cuenta_investigacion_responsable_id_fkey" FOREIGN KEY ("responsable_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cuenta_investigacion" ADD CONSTRAINT "cuenta_investigacion_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."conteo_ciclico" ADD CONSTRAINT "conteo_ciclico_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."conteo_ciclico" ADD CONSTRAINT "conteo_ciclico_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."conteo_ciclico" ADD CONSTRAINT "conteo_ciclico_aprobado_por_id_fkey" FOREIGN KEY ("aprobado_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."conteo_linea" ADD CONSTRAINT "conteo_linea_conteo_id_fkey" FOREIGN KEY ("conteo_id") REFERENCES "public"."conteo_ciclico"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."conteo_linea" ADD CONSTRAINT "conteo_linea_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."conteo_linea" ADD CONSTRAINT "conteo_linea_ubicacion_id_fkey" FOREIGN KEY ("ubicacion_id") REFERENCES "public"."ubicacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."conteo_linea" ADD CONSTRAINT "conteo_linea_conteo_1_por_id_fkey" FOREIGN KEY ("conteo_1_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."conteo_linea" ADD CONSTRAINT "conteo_linea_conteo_2_por_id_fkey" FOREIGN KEY ("conteo_2_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ajuste_inventario" ADD CONSTRAINT "ajuste_inventario_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ajuste_inventario" ADD CONSTRAINT "ajuste_inventario_conteo_id_fkey" FOREIGN KEY ("conteo_id") REFERENCES "public"."conteo_ciclico"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ajuste_inventario" ADD CONSTRAINT "ajuste_inventario_solicitado_por_id_fkey" FOREIGN KEY ("solicitado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ajuste_inventario" ADD CONSTRAINT "ajuste_inventario_aprobado_por_id_fkey" FOREIGN KEY ("aprobado_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ajuste_linea" ADD CONSTRAINT "ajuste_linea_ajuste_id_fkey" FOREIGN KEY ("ajuste_id") REFERENCES "public"."ajuste_inventario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ajuste_linea" ADD CONSTRAINT "ajuste_linea_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."lista_precio_item" ADD CONSTRAINT "lista_precio_item_lista_precio_id_fkey" FOREIGN KEY ("lista_precio_id") REFERENCES "public"."lista_precio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."lista_precio_item" ADD CONSTRAINT "lista_precio_item_producto_unidad_id_fkey" FOREIGN KEY ("producto_unidad_id") REFERENCES "public"."producto_unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."escala_descuento" ADD CONSTRAINT "escala_descuento_lista_precio_id_fkey" FOREIGN KEY ("lista_precio_id") REFERENCES "public"."lista_precio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."escala_descuento" ADD CONSTRAINT "escala_descuento_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."escala_descuento" ADD CONSTRAINT "escala_descuento_categoria_id_fkey" FOREIGN KEY ("categoria_id") REFERENCES "public"."categoria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cliente" ADD CONSTRAINT "cliente_tercero_id_fkey" FOREIGN KEY ("tercero_id") REFERENCES "public"."tercero"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cliente" ADD CONSTRAINT "cliente_lista_precio_id_fkey" FOREIGN KEY ("lista_precio_id") REFERENCES "public"."lista_precio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cliente" ADD CONSTRAINT "cliente_vendedor_id_fkey" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."zona" ADD CONSTRAINT "zona_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cliente_direccion" ADD CONSTRAINT "cliente_direccion_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cliente_direccion" ADD CONSTRAINT "cliente_direccion_zona_id_fkey" FOREIGN KEY ("zona_id") REFERENCES "public"."zona"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."persona_autorizada" ADD CONSTRAINT "persona_autorizada_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cotizacion" ADD CONSTRAINT "cotizacion_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cotizacion" ADD CONSTRAINT "cotizacion_direccion_id_fkey" FOREIGN KEY ("direccion_id") REFERENCES "public"."cliente_direccion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cotizacion" ADD CONSTRAINT "cotizacion_vendedor_id_fkey" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cotizacion" ADD CONSTRAINT "cotizacion_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cotizacion_linea" ADD CONSTRAINT "cotizacion_linea_cotizacion_id_fkey" FOREIGN KEY ("cotizacion_id") REFERENCES "public"."cotizacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cotizacion_linea" ADD CONSTRAINT "cotizacion_linea_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cotizacion_linea" ADD CONSTRAINT "cotizacion_linea_producto_unidad_id_fkey" FOREIGN KEY ("producto_unidad_id") REFERENCES "public"."producto_unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cotizacion_linea" ADD CONSTRAINT "cotizacion_linea_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."preventa" ADD CONSTRAINT "preventa_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."preventa" ADD CONSTRAINT "preventa_vendedor_id_fkey" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."preventa" ADD CONSTRAINT "preventa_terminal_id_fkey" FOREIGN KEY ("terminal_id") REFERENCES "public"."terminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."preventa" ADD CONSTRAINT "preventa_cotizacion_id_fkey" FOREIGN KEY ("cotizacion_id") REFERENCES "public"."cotizacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."preventa_linea" ADD CONSTRAINT "preventa_linea_preventa_id_fkey" FOREIGN KEY ("preventa_id") REFERENCES "public"."preventa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."preventa_linea" ADD CONSTRAINT "preventa_linea_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."preventa_linea" ADD CONSTRAINT "preventa_linea_producto_unidad_id_fkey" FOREIGN KEY ("producto_unidad_id") REFERENCES "public"."producto_unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."preventa_linea" ADD CONSTRAINT "preventa_linea_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_consecutivo_id_fkey" FOREIGN KEY ("consecutivo_id") REFERENCES "public"."consecutivo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_direccion_id_fkey" FOREIGN KEY ("direccion_id") REFERENCES "public"."cliente_direccion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_vendedor_id_fkey" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_cajero_id_fkey" FOREIGN KEY ("cajero_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_terminal_id_fkey" FOREIGN KEY ("terminal_id") REFERENCES "public"."terminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_turno_caja_id_fkey" FOREIGN KEY ("turno_caja_id") REFERENCES "public"."turno_caja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_preventa_id_fkey" FOREIGN KEY ("preventa_id") REFERENCES "public"."preventa"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_cotizacion_id_fkey" FOREIGN KEY ("cotizacion_id") REFERENCES "public"."cotizacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura" ADD CONSTRAINT "factura_aprobacion_anulacion_id_fkey" FOREIGN KEY ("aprobacion_anulacion_id") REFERENCES "public"."aprobacion_supervisor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura_linea" ADD CONSTRAINT "factura_linea_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "public"."factura"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura_linea" ADD CONSTRAINT "factura_linea_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura_linea" ADD CONSTRAINT "factura_linea_producto_unidad_id_fkey" FOREIGN KEY ("producto_unidad_id") REFERENCES "public"."producto_unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura_linea" ADD CONSTRAINT "factura_linea_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura_linea" ADD CONSTRAINT "factura_linea_impuesto_id_fkey" FOREIGN KEY ("impuesto_id") REFERENCES "public"."impuesto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura_linea" ADD CONSTRAINT "factura_linea_kit_linea_padre_id_fkey" FOREIGN KEY ("kit_linea_padre_id") REFERENCES "public"."factura_linea"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."evento_carrito" ADD CONSTRAINT "evento_carrito_terminal_id_fkey" FOREIGN KEY ("terminal_id") REFERENCES "public"."terminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."evento_carrito" ADD CONSTRAINT "evento_carrito_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."evento_carrito" ADD CONSTRAINT "evento_carrito_turno_id_fkey" FOREIGN KEY ("turno_id") REFERENCES "public"."turno_caja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."evento_carrito" ADD CONSTRAINT "evento_carrito_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nota_credito" ADD CONSTRAINT "nota_credito_consecutivo_id_fkey" FOREIGN KEY ("consecutivo_id") REFERENCES "public"."consecutivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nota_credito" ADD CONSTRAINT "nota_credito_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "public"."factura"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nota_credito" ADD CONSTRAINT "nota_credito_solicitada_por_id_fkey" FOREIGN KEY ("solicitada_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nota_credito" ADD CONSTRAINT "nota_credito_inspeccionada_por_id_fkey" FOREIGN KEY ("inspeccionada_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nota_credito" ADD CONSTRAINT "nota_credito_aprobada_por_id_fkey" FOREIGN KEY ("aprobada_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nota_credito" ADD CONSTRAINT "nota_credito_aprobacion_id_fkey" FOREIGN KEY ("aprobacion_id") REFERENCES "public"."aprobacion_supervisor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nota_credito_linea" ADD CONSTRAINT "nota_credito_linea_nota_credito_id_fkey" FOREIGN KEY ("nota_credito_id") REFERENCES "public"."nota_credito"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nota_credito_linea" ADD CONSTRAINT "nota_credito_linea_factura_linea_id_fkey" FOREIGN KEY ("factura_linea_id") REFERENCES "public"."factura_linea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_alistamiento" ADD CONSTRAINT "orden_alistamiento_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "public"."factura"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_alistamiento" ADD CONSTRAINT "orden_alistamiento_bodega_id_fkey" FOREIGN KEY ("bodega_id") REFERENCES "public"."bodega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_alistamiento" ADD CONSTRAINT "orden_alistamiento_asignado_a_id_fkey" FOREIGN KEY ("asignado_a_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_alistamiento_linea" ADD CONSTRAINT "orden_alistamiento_linea_orden_id_fkey" FOREIGN KEY ("orden_id") REFERENCES "public"."orden_alistamiento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_alistamiento_linea" ADD CONSTRAINT "orden_alistamiento_linea_factura_linea_id_fkey" FOREIGN KEY ("factura_linea_id") REFERENCES "public"."factura_linea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_alistamiento_linea" ADD CONSTRAINT "orden_alistamiento_linea_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_alistamiento_linea" ADD CONSTRAINT "orden_alistamiento_linea_ubicacion_id_fkey" FOREIGN KEY ("ubicacion_id") REFERENCES "public"."ubicacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."vale_retiro" ADD CONSTRAINT "vale_retiro_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "public"."factura"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."vale_retiro" ADD CONSTRAINT "vale_retiro_persona_autorizada_id_fkey" FOREIGN KEY ("persona_autorizada_id") REFERENCES "public"."persona_autorizada"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."vale_retiro" ADD CONSTRAINT "vale_retiro_emitido_por_id_fkey" FOREIGN KEY ("emitido_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ruta" ADD CONSTRAINT "ruta_zona_id_fkey" FOREIGN KEY ("zona_id") REFERENCES "public"."zona"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ruta" ADD CONSTRAINT "ruta_vehiculo_id_fkey" FOREIGN KEY ("vehiculo_id") REFERENCES "public"."vehiculo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ruta" ADD CONSTRAINT "ruta_conductor_id_fkey" FOREIGN KEY ("conductor_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ruta" ADD CONSTRAINT "ruta_creada_por_id_fkey" FOREIGN KEY ("creada_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_salida" ADD CONSTRAINT "orden_salida_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "public"."factura"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_salida" ADD CONSTRAINT "orden_salida_vale_retiro_id_fkey" FOREIGN KEY ("vale_retiro_id") REFERENCES "public"."vale_retiro"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_salida" ADD CONSTRAINT "orden_salida_orden_alistamiento_id_fkey" FOREIGN KEY ("orden_alistamiento_id") REFERENCES "public"."orden_alistamiento"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_salida" ADD CONSTRAINT "orden_salida_ruta_id_fkey" FOREIGN KEY ("ruta_id") REFERENCES "public"."ruta"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_salida" ADD CONSTRAINT "orden_salida_direccion_id_fkey" FOREIGN KEY ("direccion_id") REFERENCES "public"."cliente_direccion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_salida" ADD CONSTRAINT "orden_salida_porteria_usuario_id_fkey" FOREIGN KEY ("porteria_usuario_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_salida_linea" ADD CONSTRAINT "orden_salida_linea_orden_salida_id_fkey" FOREIGN KEY ("orden_salida_id") REFERENCES "public"."orden_salida"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."orden_salida_linea" ADD CONSTRAINT "orden_salida_linea_factura_linea_id_fkey" FOREIGN KEY ("factura_linea_id") REFERENCES "public"."factura_linea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."prueba_entrega" ADD CONSTRAINT "prueba_entrega_orden_salida_id_fkey" FOREIGN KEY ("orden_salida_id") REFERENCES "public"."orden_salida"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."prueba_entrega" ADD CONSTRAINT "prueba_entrega_registrado_por_id_fkey" FOREIGN KEY ("registrado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."liquidacion_flete" ADD CONSTRAINT "liquidacion_flete_ruta_id_fkey" FOREIGN KEY ("ruta_id") REFERENCES "public"."ruta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."liquidacion_flete" ADD CONSTRAINT "liquidacion_flete_transportador_id_fkey" FOREIGN KEY ("transportador_id") REFERENCES "public"."tercero"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."liquidacion_flete" ADD CONSTRAINT "liquidacion_flete_aprobado_por_id_fkey" FOREIGN KEY ("aprobado_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."turno_caja" ADD CONSTRAINT "turno_caja_terminal_id_fkey" FOREIGN KEY ("terminal_id") REFERENCES "public"."terminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."turno_caja" ADD CONSTRAINT "turno_caja_cajero_id_fkey" FOREIGN KEY ("cajero_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."turno_caja" ADD CONSTRAINT "turno_caja_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."turno_caja" ADD CONSTRAINT "turno_caja_base_entregada_por_id_fkey" FOREIGN KEY ("base_entregada_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago" ADD CONSTRAINT "pago_turno_caja_id_fkey" FOREIGN KEY ("turno_caja_id") REFERENCES "public"."turno_caja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago" ADD CONSTRAINT "pago_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "public"."factura"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago" ADD CONSTRAINT "pago_recibo_caja_id_fkey" FOREIGN KEY ("recibo_caja_id") REFERENCES "public"."recibo_caja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago" ADD CONSTRAINT "pago_saldo_favor_id_fkey" FOREIGN KEY ("saldo_favor_id") REFERENCES "public"."saldo_favor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago" ADD CONSTRAINT "pago_confirmado_por_id_fkey" FOREIGN KEY ("confirmado_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago" ADD CONSTRAINT "pago_banco_origen_referencia_fkey" FOREIGN KEY ("banco_origen", "referencia") REFERENCES "public"."referencia_transferencia"("banco_origen", "referencia") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."sangria" ADD CONSTRAINT "sangria_turno_caja_id_fkey" FOREIGN KEY ("turno_caja_id") REFERENCES "public"."turno_caja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."sangria" ADD CONSTRAINT "sangria_entregado_por_id_fkey" FOREIGN KEY ("entregado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."sangria" ADD CONSTRAINT "sangria_recibido_por_id_fkey" FOREIGN KEY ("recibido_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."arqueo_caja" ADD CONSTRAINT "arqueo_caja_turno_caja_id_fkey" FOREIGN KEY ("turno_caja_id") REFERENCES "public"."turno_caja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."arqueo_caja" ADD CONSTRAINT "arqueo_caja_confirmado_por_id_fkey" FOREIGN KEY ("confirmado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."arqueo_detalle" ADD CONSTRAINT "arqueo_detalle_arqueo_id_fkey" FOREIGN KEY ("arqueo_id") REFERENCES "public"."arqueo_caja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recibo_caja" ADD CONSTRAINT "recibo_caja_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recibo_caja" ADD CONSTRAINT "recibo_caja_turno_caja_id_fkey" FOREIGN KEY ("turno_caja_id") REFERENCES "public"."turno_caja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."recibo_caja" ADD CONSTRAINT "recibo_caja_registrado_por_id_fkey" FOREIGN KEY ("registrado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."saldo_favor" ADD CONSTRAINT "saldo_favor_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."saldo_favor" ADD CONSTRAINT "saldo_favor_nota_credito_id_fkey" FOREIGN KEY ("nota_credito_id") REFERENCES "public"."nota_credito"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."saldo_favor" ADD CONSTRAINT "saldo_favor_recibo_caja_id_fkey" FOREIGN KEY ("recibo_caja_id") REFERENCES "public"."recibo_caja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cuenta_por_cobrar" ADD CONSTRAINT "cuenta_por_cobrar_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "public"."factura"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cuenta_por_cobrar" ADD CONSTRAINT "cuenta_por_cobrar_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."aplicacion_recibo" ADD CONSTRAINT "aplicacion_recibo_recibo_caja_id_fkey" FOREIGN KEY ("recibo_caja_id") REFERENCES "public"."recibo_caja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."aplicacion_recibo" ADD CONSTRAINT "aplicacion_recibo_cxc_id_fkey" FOREIGN KEY ("cxc_id") REFERENCES "public"."cuenta_por_cobrar"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."gestion_cobro" ADD CONSTRAINT "gestion_cobro_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."gestion_cobro" ADD CONSTRAINT "gestion_cobro_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura_proveedor" ADD CONSTRAINT "factura_proveedor_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."factura_proveedor" ADD CONSTRAINT "factura_proveedor_recepcion_id_fkey" FOREIGN KEY ("recepcion_id") REFERENCES "public"."recepcion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nota_credito_proveedor" ADD CONSTRAINT "nota_credito_proveedor_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nota_credito_proveedor" ADD CONSTRAINT "nota_credito_proveedor_factura_proveedor_id_fkey" FOREIGN KEY ("factura_proveedor_id") REFERENCES "public"."factura_proveedor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago_proveedor" ADD CONSTRAINT "pago_proveedor_proveedor_id_fkey" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago_proveedor" ADD CONSTRAINT "pago_proveedor_cuenta_bancaria_id_fkey" FOREIGN KEY ("cuenta_bancaria_id") REFERENCES "public"."cuenta_bancaria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago_proveedor" ADD CONSTRAINT "pago_proveedor_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago_proveedor" ADD CONSTRAINT "pago_proveedor_aprobado_por_id_fkey" FOREIGN KEY ("aprobado_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago_proveedor_aplicacion" ADD CONSTRAINT "pago_proveedor_aplicacion_pago_proveedor_id_fkey" FOREIGN KEY ("pago_proveedor_id") REFERENCES "public"."pago_proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."pago_proveedor_aplicacion" ADD CONSTRAINT "pago_proveedor_aplicacion_factura_proveedor_id_fkey" FOREIGN KEY ("factura_proveedor_id") REFERENCES "public"."factura_proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."centro_costo" ADD CONSTRAINT "centro_costo_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."caja_menor" ADD CONSTRAINT "caja_menor_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."caja_menor" ADD CONSTRAINT "caja_menor_responsable_id_fkey" FOREIGN KEY ("responsable_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."gasto" ADD CONSTRAINT "gasto_categoria_id_fkey" FOREIGN KEY ("categoria_id") REFERENCES "public"."categoria_gasto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."gasto" ADD CONSTRAINT "gasto_tercero_id_fkey" FOREIGN KEY ("tercero_id") REFERENCES "public"."tercero"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."gasto" ADD CONSTRAINT "gasto_centro_costo_id_fkey" FOREIGN KEY ("centro_costo_id") REFERENCES "public"."centro_costo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."gasto" ADD CONSTRAINT "gasto_caja_menor_id_fkey" FOREIGN KEY ("caja_menor_id") REFERENCES "public"."caja_menor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."gasto" ADD CONSTRAINT "gasto_cuenta_bancaria_id_fkey" FOREIGN KEY ("cuenta_bancaria_id") REFERENCES "public"."cuenta_bancaria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."gasto" ADD CONSTRAINT "gasto_registrado_por_id_fkey" FOREIGN KEY ("registrado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."reposicion_caja_menor" ADD CONSTRAINT "reposicion_caja_menor_caja_menor_id_fkey" FOREIGN KEY ("caja_menor_id") REFERENCES "public"."caja_menor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."reposicion_caja_menor" ADD CONSTRAINT "reposicion_caja_menor_aprobado_por_id_fkey" FOREIGN KEY ("aprobado_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."empleado" ADD CONSTRAINT "empleado_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."empleado" ADD CONSTRAINT "empleado_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."horario_empleado" ADD CONSTRAINT "horario_empleado_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "public"."empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."marcacion" ADD CONSTRAINT "marcacion_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "public"."empleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."marcacion" ADD CONSTRAINT "marcacion_terminal_id_fkey" FOREIGN KEY ("terminal_id") REFERENCES "public"."terminal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."novedad" ADD CONSTRAINT "novedad_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "public"."empleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."novedad" ADD CONSTRAINT "novedad_aprobado_por_id_fkey" FOREIGN KEY ("aprobado_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."periodo_nomina" ADD CONSTRAINT "periodo_nomina_cerrado_por_id_fkey" FOREIGN KEY ("cerrado_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."liquidacion_comision" ADD CONSTRAINT "liquidacion_comision_periodo_nomina_id_fkey" FOREIGN KEY ("periodo_nomina_id") REFERENCES "public"."periodo_nomina"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."liquidacion_comision" ADD CONSTRAINT "liquidacion_comision_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "public"."empleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."liquidacion_comision" ADD CONSTRAINT "liquidacion_comision_regla_id_fkey" FOREIGN KEY ("regla_id") REFERENCES "public"."regla_comision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."liquidacion_comision_detalle" ADD CONSTRAINT "liquidacion_comision_detalle_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "public"."liquidacion_comision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."liquidacion_comision_detalle" ADD CONSTRAINT "liquidacion_comision_detalle_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "public"."factura"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."liquidacion_comision_detalle" ADD CONSTRAINT "liquidacion_comision_detalle_nota_credito_id_fkey" FOREIGN KEY ("nota_credito_id") REFERENCES "public"."nota_credito"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."liquidacion_comision_detalle" ADD CONSTRAINT "liquidacion_comision_detalle_recibo_caja_id_fkey" FOREIGN KEY ("recibo_caja_id") REFERENCES "public"."recibo_caja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."prestamo" ADD CONSTRAINT "prestamo_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "public"."empleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."prestamo" ADD CONSTRAINT "prestamo_aprobado_por_id_fkey" FOREIGN KEY ("aprobado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nomina_liquidacion" ADD CONSTRAINT "nomina_liquidacion_periodo_nomina_id_fkey" FOREIGN KEY ("periodo_nomina_id") REFERENCES "public"."periodo_nomina"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nomina_liquidacion" ADD CONSTRAINT "nomina_liquidacion_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "public"."empleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nomina_concepto" ADD CONSTRAINT "nomina_concepto_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "public"."nomina_liquidacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."nomina_concepto" ADD CONSTRAINT "nomina_concepto_prestamo_id_fkey" FOREIGN KEY ("prestamo_id") REFERENCES "public"."prestamo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."periodo_contable" ADD CONSTRAINT "periodo_contable_cerrado_por_id_fkey" FOREIGN KEY ("cerrado_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."presupuesto_venta" ADD CONSTRAINT "presupuesto_venta_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."presupuesto_venta" ADD CONSTRAINT "presupuesto_venta_categoria_id_fkey" FOREIGN KEY ("categoria_id") REFERENCES "public"."categoria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."alerta_antifraude" ADD CONSTRAINT "alerta_antifraude_usuario_sujeto_id_fkey" FOREIGN KEY ("usuario_sujeto_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."alerta_antifraude" ADD CONSTRAINT "alerta_antifraude_revisada_por_id_fkey" FOREIGN KEY ("revisada_por_id") REFERENCES "public"."usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."alerta_antifraude" ADD CONSTRAINT "alerta_antifraude_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "public"."sucursal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."exportacion_contable" ADD CONSTRAINT "exportacion_contable_generado_por_id_fkey" FOREIGN KEY ("generado_por_id") REFERENCES "public"."usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."sync_transaccion" ADD CONSTRAINT "sync_transaccion_terminal_id_fkey" FOREIGN KEY ("terminal_id") REFERENCES "public"."terminal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
