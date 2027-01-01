import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import type {
  CambioRutaValidado, DatosVehiculoValidados, DatosZonaValidados, EntregaDomicilio, EntregaRuta, EstadoRuta, FiltroPendientesValidado, FiltroRutasValidado, ListaRutas,
  NuevaRutaValidada, OpcionesDespacho, PendientesDespacho, RutaResumen, Vehiculo, Zona,
} from '@nohemi/contracts';
import { type DomainError, type Result, dec, domainError, err, formatoNit, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { numeroDocumento } from '../../entregas/dominio/entregas';
import { crearOrdenSalida } from '../../entregas/infraestructura/orden-salida';
import { RechazoTransaccion, type Transaccion } from '../../inventario/infraestructura/motor-kardex';
import type { AlcanceDespachos, DespachosRepositorio, RutaBruta, VehiculoBruto } from '../aplicacion/puertos';

const documento = (f: { prefijo: string; numero: bigint }) => `${f.prefijo}${f.numero}`;
const fechaIso = (d: Date) => d.toISOString().slice(0, 10);
const rechazar = (codigo: DomainError['codigo'], mensaje: string): never => {
  throw new RechazoTransaccion(domainError(codigo, mensaje));
};
const ACTIVAS: EstadoRuta[] = ['PLANEADA', 'EN_CARGUE', 'EN_RUTA'];
const OCUPAN: EstadoRuta[] = ['EN_CARGUE', 'EN_RUTA'];

/** Restricciones que se informan con un mensaje propio. */
const RESTRICCIONES: Readonly<Record<string, DomainError>> = {
  zona_codigo_key: domainError('DUPLICADO', 'Ya existe una zona con ese código'),
  vehiculo_placa_key: domainError('DUPLICADO', 'Ya existe un vehículo con esa placa'),
  ruta_vehiculo_activo_key: domainError('TRANSICION_INVALIDA', 'El vehículo ya está en otra ruta en cargue o en camino'),
  ruta_conductor_activo_key: domainError('TRANSICION_INVALIDA', 'El conductor ya está en otra ruta en cargue o en camino'),
};

const INCLUYE_ZONA = { sucursal: { select: { id: true, nombre: true } } } satisfies Prisma.ZonaInclude;
const zona = (z: Prisma.ZonaGetPayload<{ include: typeof INCLUYE_ZONA }>): Zona => ({
  id: z.id,
  codigo: z.codigo,
  nombre: z.nombre,
  sucursal: { id: z.sucursal.id, nombre: z.sucursal.nombre },
  tarifaFleteBase: z.tarifa_flete_base.toFixed(2),
  estado: z.estado,
});

const INCLUYE_VEHICULO = {
  transportador: { select: { id: true, razon_social: true } },
  rutas: { where: { estado: { in: ['PLANEADA', 'EN_CARGUE', 'EN_RUTA'] } }, select: { numero: true, estado: true, peso_total_kg: true, volumen_total_m3: true } },
} satisfies Prisma.VehiculoInclude;
const vehiculo = (v: Prisma.VehiculoGetPayload<{ include: typeof INCLUYE_VEHICULO }>): VehiculoBruto => {
  const planeadas = v.rutas.filter((r) => r.estado === 'PLANEADA' || r.estado === 'EN_CARGUE');
  return {
    id: v.id,
    placa: v.placa,
    descripcion: v.descripcion,
    tipo: v.tipo,
    capacidadKg: v.capacidad_kg.toFixed(2),
    capacidadM3: v.capacidad_m3.toFixed(3),
    transportador: v.transportador ? { id: v.transportador.id, razonSocial: v.transportador.razon_social } : null,
    estado: v.estado,
    enUso: v.rutas.find((r) => OCUPAN.includes(r.estado))?.numero ?? null,
    cargaComprometida: {
      pesoKg: planeadas.reduce((m, r) => (r.peso_total_kg.gt(m) ? r.peso_total_kg : m), new Prisma.Decimal(0)).toFixed(2),
      volumenM3: planeadas.reduce((m, r) => (r.volumen_total_m3.gt(m) ? r.volumen_total_m3 : m), new Prisma.Decimal(0)).toFixed(3),
    },
  };
};

const INCLUYE_ENTREGA = {
  factura: {
    select: {
      id: true, prefijo: true, numero: true,
      sucursal: { select: { id: true, nombre: true } },
      cliente: { select: { tercero: { select: { razon_social: true } } } },
    },
  },
  direccion: { include: { zona: { select: { id: true, nombre: true } } } },
  porteria_usuario: { select: { nombre_completo: true } },
  orden_salida_lineas: {
    select: {
      cantidad_base: true,
      factura_linea: { select: { producto: { select: { sku: true, nombre: true, peso_kg_base: true, volumen_m3_base: true, unidad_base: { select: { codigo: true } } } } } },
    },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.OrdenSalidaInclude;
type FilaEntrega = Prisma.OrdenSalidaGetPayload<{ include: typeof INCLUYE_ENTREGA }>;

const entrega = (s: FilaEntrega): EntregaDomicilio => ({
  salidaId: s.id,
  numero: s.numero,
  estado: s.estado,
  factura: { id: s.factura.id, documento: documento(s.factura) },
  cliente: s.factura.cliente.tercero.razon_social,
  sucursal: { id: s.factura.sucursal.id, nombre: s.factura.sucursal.nombre },
  zona: s.direccion?.zona ? { id: s.direccion.zona.id, nombre: s.direccion.zona.nombre } : null,
  direccion: s.direccion
    ? {
        obra: s.direccion.nombre_obra,
        direccion: s.direccion.direccion,
        ciudad: s.direccion.ciudad,
        contacto: s.direccion.contacto,
        telefono: s.direccion.telefono,
        indicaciones: s.direccion.indicaciones,
      }
    : null,
  pesoKg: s.peso_kg.toFixed(2),
  volumenM3: s.volumen_m3.toFixed(3),
  sinMedidas: s.orden_salida_lineas.some((l) => l.factura_linea.producto.peso_kg_base.lte(0) || l.factura_linea.producto.volumen_m3_base.lte(0)),
  lineas: s.orden_salida_lineas.length,
  creadoEn: s.creado_en.toISOString(),
});

const entregaRuta = (s: FilaEntrega): EntregaRuta => ({
  ...entrega(s),
  porteria: s.porteria_escaneado_en ? { en: s.porteria_escaneado_en.toISOString(), por: s.porteria_usuario?.nombre_completo ?? '' } : null,
  productos: s.orden_salida_lineas.map((l) => ({
    sku: l.factura_linea.producto.sku,
    nombre: l.factura_linea.producto.nombre,
    unidad: l.factura_linea.producto.unidad_base.codigo,
    cantidadBase: l.cantidad_base.toString(),
  })),
});

const INCLUYE_RUTA = {
  sucursal: { select: { id: true, nombre: true } },
  zona: { select: { id: true, nombre: true } },
  vehiculo: { select: { id: true, placa: true, descripcion: true, tipo: true, capacidad_kg: true, capacidad_m3: true } },
  conductor: { select: { id: true, nombre_completo: true } },
  orden_salidas: { select: { porteria_escaneado_en: true } },
} satisfies Prisma.RutaInclude;
type FilaRuta = Prisma.RutaGetPayload<{ include: typeof INCLUYE_RUTA }>;

const resumen = (r: FilaRuta): RutaResumen => ({
  id: r.id,
  numero: r.numero,
  fecha: fechaIso(r.fecha),
  estado: r.estado,
  sucursal: { id: r.sucursal.id, nombre: r.sucursal.nombre },
  zona: r.zona ? { id: r.zona.id, nombre: r.zona.nombre } : null,
  vehiculo: {
    id: r.vehiculo.id,
    placa: r.vehiculo.placa,
    descripcion: r.vehiculo.descripcion,
    tipo: r.vehiculo.tipo,
    capacidadKg: r.vehiculo.capacidad_kg.toFixed(2),
    capacidadM3: r.vehiculo.capacidad_m3.toFixed(3),
  },
  conductor: { id: r.conductor.id, nombre: r.conductor.nombre_completo },
  entregas: r.orden_salidas.length,
  validadas: r.orden_salidas.filter((s) => s.porteria_escaneado_en).length,
  pesoKg: r.peso_total_kg.toFixed(2),
  volumenM3: r.volumen_total_m3.toFixed(3),
  creadoEn: r.creado_en.toISOString(),
});

@Injectable()
export class PrismaDespachosRepositorio implements DespachosRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.cliente;
  }

  private async capturar<T>(fn: () => Promise<T>): Promise<Result<T, DomainError>> {
    try {
      return ok(await fn());
    } catch (e) {
      if (e instanceof RechazoTransaccion) return err(e.error);
      const traducido = traducirErrorBaseDatos(e);
      if (!traducido) throw e;
      const restriccion = traducido.detalle?.restriccion;
      return err((typeof restriccion === 'string' ? RESTRICCIONES[restriccion] : undefined) ?? traducido);
    }
  }

  private enTransaccion<T>(fn: (tx: Transaccion) => Promise<T>): Promise<Result<T, DomainError>> {
    return this.capturar(() => this.db.$transaction(fn, { timeout: 20_000, maxWait: 10_000 }));
  }

  // — Maestros —

  async zonas(): Promise<Zona[]> {
    return (await this.db.zona.findMany({ where: { sucursal: { estado: 'ACTIVO' } }, include: INCLUYE_ZONA, orderBy: [{ estado: 'asc' }, { nombre: 'asc' }] })).map(zona);
  }

  guardarZona(id: string | null, d: DatosZonaValidados): Promise<Result<Zona, DomainError>> {
    const data = { codigo: d.codigo, nombre: d.nombre, sucursal_id: d.sucursalId, tarifa_flete_base: d.tarifaFleteBase, estado: d.estado };
    return this.capturar(async () =>
      zona(id ? await this.db.zona.update({ where: { id }, data, include: INCLUYE_ZONA }) : await this.db.zona.create({ data, include: INCLUYE_ZONA })),
    );
  }

  async vehiculos(): Promise<VehiculoBruto[]> {
    return (await this.db.vehiculo.findMany({ include: INCLUYE_VEHICULO, orderBy: [{ estado: 'asc' }, { placa: 'asc' }] })).map(vehiculo);
  }

  async vehiculo(id: string): Promise<VehiculoBruto | null> {
    const v = await this.db.vehiculo.findUnique({ where: { id }, include: INCLUYE_VEHICULO });
    return v ? vehiculo(v) : null;
  }

  guardarVehiculo(id: string | null, d: DatosVehiculoValidados): Promise<Result<Vehiculo, DomainError>> {
    const data = {
      placa: d.placa,
      descripcion: d.descripcion,
      tipo: d.tipo,
      capacidad_kg: d.capacidadKg,
      capacidad_m3: d.capacidadM3,
      transportador_id: d.transportadorId,
      estado: d.estado,
    };
    return this.capturar(async () => {
      const v = id ? await this.db.vehiculo.update({ where: { id }, data, include: INCLUYE_VEHICULO }) : await this.db.vehiculo.create({ data, include: INCLUYE_VEHICULO });
      const { cargaComprometida: _c, ...vista } = vehiculo(v);
      return vista;
    });
  }

  async esTransportador(terceroId: string): Promise<boolean> {
    return (await this.db.proveedor.count({ where: { tercero_id: terceroId, estado: 'ACTIVO' } })) > 0;
  }

  async opciones(sucursales: readonly string[] | null): Promise<OpcionesDespacho> {
    const sedes = sucursales ? { id: { in: [...sucursales] } } : {};
    const [suc, zonas, vehiculos, conductores, proveedores, porDespachar] = await Promise.all([
      this.db.sucursal.findMany({ where: { estado: 'ACTIVO', ...sedes }, select: { id: true, nombre: true }, orderBy: { nombre: 'asc' } }),
      this.db.zona.findMany({
        where: { estado: 'ACTIVO', sucursal: { estado: 'ACTIVO' }, ...(sucursales ? { sucursal_id: { in: [...sucursales] } } : {}) },
        include: INCLUYE_ZONA,
        orderBy: { nombre: 'asc' },
      }),
      this.db.vehiculo.findMany({ where: { estado: 'ACTIVO' }, include: INCLUYE_VEHICULO, orderBy: { placa: 'asc' } }),
      this.db.usuario.findMany({
        where: { estado: 'ACTIVO', usuario_rol_usuario: { some: { rol: { codigo: 'CONDUCTOR' } } } },
        select: { id: true, nombre_completo: true, ruta_conductor: { where: { estado: { in: OCUPAN } }, select: { numero: true } } },
        orderBy: { nombre_completo: 'asc' },
      }),
      this.db.proveedor.findMany({
        where: { estado: 'ACTIVO' },
        select: { tercero: { select: { id: true, razon_social: true, numero_identificacion: true, dv: true } } },
        orderBy: { tercero: { razon_social: 'asc' } },
      }),
      this.db.$queryRaw<{ sucursal_id: string; n: number }[]>`
        SELECT f."sucursal_id", count(*)::int AS "n" FROM "orden_salida" s JOIN "factura" f ON f."id" = s."factura_id"
        WHERE s."tipo" = 'DOMICILIO' AND s."estado" = 'CARGADO' AND s."ruta_id" IS NULL GROUP BY f."sucursal_id"`,
    ]);
    const espera = new Map(porDespachar.map((x) => [x.sucursal_id, x.n]));
    return {
      sucursales: suc.map((x) => ({ ...x, porDespachar: espera.get(x.id) ?? 0 })),
      zonas: zonas.map(zona),
      vehiculos: vehiculos.map((v) => {
        const { cargaComprometida: _c, ...vista } = vehiculo(v);
        return vista;
      }),
      conductores: conductores.map((u) => ({ id: u.id, nombre: u.nombre_completo, enRuta: u.ruta_conductor[0]?.numero ?? null })),
      transportadores: proveedores.map((p) => ({ id: p.tercero.id, razonSocial: p.tercero.razon_social, identificacion: formatoNit(p.tercero.numero_identificacion, p.tercero.dv) })),
    };
  }

  async conductor(id: string) {
    const u = await this.db.usuario.findFirst({
      where: { id, estado: 'ACTIVO', usuario_rol_usuario: { some: { rol: { codigo: 'CONDUCTOR' } } } },
      select: { id: true, nombre_completo: true, ruta_conductor: { where: { estado: { in: OCUPAN } }, select: { numero: true } } },
    });
    return u ? { id: u.id, nombre: u.nombre_completo, enRuta: u.ruta_conductor[0]?.numero ?? null } : null;
  }

  // — Entregas por despachar —

  async regularizarDomicilios(codigo: (salidaId: string, numero: string) => string): Promise<number> {
    const ordenes = await this.db.$queryRaw<{ id: string }[]>`
      SELECT o."id" FROM "orden_alistamiento" o
      JOIN "factura" f ON f."id" = o."factura_id"
      WHERE o."estado" IN ('ALISTADA', 'CON_FALTANTE') AND o."vale_retiro_id" IS NULL AND f."modalidad_entrega" = 'DOMICILIO'
        AND NOT EXISTS (SELECT 1 FROM "orden_salida" s WHERE s."orden_alistamiento_id" = o."id")
        AND EXISTS (SELECT 1 FROM "orden_alistamiento_linea" l WHERE l."orden_id" = o."id" AND l."cantidad_alistada_base" > 0)
      ORDER BY o."finalizado_en" LIMIT 50`;
    let creadas = 0;
    for (const { id } of ordenes) {
      const r = await this.enTransaccion(async (tx) => {
        const [o] = await tx.$queryRaw<{ factura_id: string; direccion_id: string | null }[]>`
          SELECT o."factura_id", f."direccion_id" FROM "orden_alistamiento" o JOIN "factura" f ON f."id" = o."factura_id"
          WHERE o."id" = ${id}::uuid AND NOT EXISTS (SELECT 1 FROM "orden_salida" s WHERE s."orden_alistamiento_id" = o."id")
          FOR UPDATE OF o`;
        if (!o) return false;
        const lineas = await tx.ordenAlistamientoLinea.findMany({ where: { orden_id: id }, select: { factura_linea_id: true, producto_id: true, cantidad_alistada_base: true } });
        await crearOrdenSalida(
          tx,
          {
            tipo: 'DOMICILIO',
            facturaId: o.factura_id,
            ordenAlistamientoId: id,
            valeRetiroId: null,
            direccionId: o.direccion_id,
            lineas: lineas.map((l) => ({ facturaLineaId: l.factura_linea_id, productoId: l.producto_id, cantidad: l.cantidad_alistada_base.toString() })),
          },
          codigo,
        );
        return true;
      });
      if (r.ok && r.value) creadas += 1;
    }
    return creadas;
  }

  async pendientes(f: FiltroPendientesValidado, sucursales: readonly string[] | null): Promise<PendientesDespacho> {
    const sedes = f.sucursalId ? [f.sucursalId].filter((x) => !sucursales || sucursales.includes(x)) : sucursales;
    const zonaDireccion: Prisma.ClienteDireccionWhereInput | undefined =
      f.zonaId === 'SIN_ZONA' ? { zona_id: null } : f.zonaId ? { zona_id: f.zonaId } : undefined;
    const [enBodega, listas] = await Promise.all([
      this.db.ordenAlistamiento.findMany({
        where: {
          estado: { in: ['PENDIENTE', 'EN_ALISTAMIENTO'] },
          vale_retiro_id: null,
          factura: {
            modalidad_entrega: 'DOMICILIO',
            sucursal: { estado: 'ACTIVO' },
            ...(sedes ? { sucursal_id: { in: [...sedes] } } : {}),
            ...(zonaDireccion ? { direccion: zonaDireccion } : {}),
          },
        },
        select: {
          id: true, numero: true, estado: true, creado_en: true,
          factura: {
            select: {
              id: true, prefijo: true, numero: true,
              cliente: { select: { tercero: { select: { razon_social: true } } } },
              direccion: { select: { nombre_obra: true, zona: { select: { id: true, nombre: true } } } },
            },
          },
        },
        orderBy: { creado_en: 'asc' },
        take: 200,
      }),
      this.db.ordenSalida.findMany({
        where: {
          tipo: 'DOMICILIO',
          estado: 'CARGADO',
          ruta_id: null,
          factura: { sucursal: { estado: 'ACTIVO' }, ...(sedes ? { sucursal_id: { in: [...sedes] } } : {}) },
          ...(zonaDireccion ? (f.zonaId === 'SIN_ZONA' ? { OR: [{ direccion_id: null }, { direccion: zonaDireccion }] } : { direccion: zonaDireccion }) : {}),
        },
        include: INCLUYE_ENTREGA,
        orderBy: { creado_en: 'asc' },
        take: 300,
      }),
    ]);
    return {
      enBodega: enBodega.map((o) => ({
        alistamientoId: o.id,
        numero: o.numero,
        estado: o.estado as 'PENDIENTE' | 'EN_ALISTAMIENTO',
        factura: { id: o.factura.id, documento: documento(o.factura) },
        cliente: o.factura.cliente.tercero.razon_social,
        zona: o.factura.direccion?.zona ? { id: o.factura.direccion.zona.id, nombre: o.factura.direccion.zona.nombre } : null,
        obra: o.factura.direccion?.nombre_obra ?? null,
        creadoEn: o.creado_en.toISOString(),
      })),
      listas: listas.map(entrega),
    };
  }

  async entregas(ids: readonly string[]) {
    const filas = await this.db.ordenSalida.findMany({
      where: { id: { in: [...ids] }, tipo: 'DOMICILIO' },
      select: { id: true, numero: true, estado: true, ruta_id: true, porteria_escaneado_en: true, peso_kg: true, volumen_m3: true, factura: { select: { sucursal_id: true } } },
    });
    return filas.map((s) => ({
      id: s.id,
      numero: s.numero,
      sucursalId: s.factura.sucursal_id,
      /** Alistado y sin salir: puede ir en una ruta planeada. */
      disponible: s.estado === 'CARGADO' && !s.porteria_escaneado_en,
      rutaId: s.ruta_id,
      pesoKg: s.peso_kg.toFixed(2),
      volumenM3: s.volumen_m3.toFixed(3),
    }));
  }

  // — Rutas —

  async listarRutas(f: FiltroRutasValidado, a: AlcanceDespachos): Promise<ListaRutas> {
    const estados: EstadoRuta[] = f.estado === 'ACTIVAS' ? ACTIVAS : f.estado === 'CERRADAS' ? ['FINALIZADA', 'ANULADA'] : [f.estado];
    const sedes = f.sucursalId ? [f.sucursalId].filter((x) => !a.sucursales || a.sucursales.includes(x)) : a.sucursales;
    // Solo sedes en operación
    const where: Prisma.RutaWhereInput = {
      estado: { in: estados },
      sucursal: { estado: 'ACTIVO' },
      ...(f.fecha ? { fecha: new Date(`${f.fecha}T00:00:00Z`) } : {}),
      ...(sedes ? { sucursal_id: { in: [...sedes] } } : {}),
      ...(a.conductorId ? { conductor_id: a.conductorId } : {}),
    };
    const [total, filas] = await Promise.all([
      this.db.ruta.count({ where }),
      this.db.ruta.findMany({ where, include: INCLUYE_RUTA, orderBy: f.estado === 'ACTIVAS' ? [{ fecha: 'asc' }, { numero: 'asc' }] : [{ fecha: 'desc' }, { numero: 'desc' }], take: 100 }),
    ]);
    return { total, elementos: filas.map(resumen) };
  }

  async ruta(id: string): Promise<RutaBruta | null> {
    const r = await this.db.ruta.findUnique({
      where: { id },
      include: {
        ...INCLUYE_RUTA,
        creada_por: { select: { nombre_completo: true } },
        cargue_por: { select: { nombre_completo: true } },
        anulada_por: { select: { nombre_completo: true } },
      },
    });
    if (!r) return null;
    const entregas = await this.db.ordenSalida.findMany({ where: { ruta_id: id }, include: INCLUYE_ENTREGA, orderBy: [{ creado_en: 'asc' }] });
    return {
      ...resumen(r),
      observaciones: r.observaciones,
      creadaPor: r.creada_por.nombre_completo,
      cargue: r.cargue_en ? { en: r.cargue_en.toISOString(), por: r.cargue_por?.nombre_completo ?? '' } : null,
      salioEn: r.salio_en?.toISOString() ?? null,
      anulacion: r.anulada_en ? { en: r.anulada_en.toISOString(), por: r.anulada_por?.nombre_completo ?? '', motivo: r.anulada_motivo ?? '' } : null,
      // Por zona y luego en el orden en que se alistaron
      entregasDetalle: entregas.map(entregaRuta).sort((x, y) => (x.zona?.nombre ?? '~').localeCompare(y.zona?.nombre ?? '~', 'es') || x.creadoEn.localeCompare(y.creadoEn)),
      conductorId: r.conductor_id,
    };
  }

  /** Asigna las entregas libres a la ruta: el disparador suma la carga y controla la capacidad. */
  private async asignar(tx: Transaccion, rutaId: string, ids: readonly string[]) {
    if (!ids.length) return;
    const n = await tx.$executeRaw`
      UPDATE "orden_salida" SET "ruta_id" = ${rutaId}::uuid, "actualizado_en" = now()
      WHERE "id" = ANY(${[...ids]}::uuid[]) AND "ruta_id" IS NULL AND "tipo" = 'DOMICILIO' AND "estado" = 'CARGADO' AND "porteria_escaneado_en" IS NULL`;
    if (n !== ids.length) rechazar('TRANSICION_INVALIDA', 'Alguna entrega ya no está disponible: otra ruta la tomó o ya salió');
  }

  crearRuta(d: NuevaRutaValidada, usuarioId: string): Promise<Result<{ id: string; numero: string }, DomainError>> {
    return this.enTransaccion(async (tx) => {
      const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('ruta_seq') AS n`;
      const r = await tx.ruta.create({
        data: {
          numero: numeroDocumento('RT', n),
          sucursal_id: d.sucursalId,
          fecha: new Date(`${d.fecha}T00:00:00Z`),
          zona_id: d.zonaId,
          vehiculo_id: d.vehiculoId,
          conductor_id: d.conductorId,
          observaciones: d.observaciones,
          creada_por_id: usuarioId,
        },
        select: { id: true, numero: true },
      });
      await this.asignar(tx, r.id, [...new Set(d.salidaIds)]);
      return r;
    });
  }

  cambiarRuta(id: string, d: CambioRutaValidado): Promise<Result<true, DomainError>> {
    return this.enTransaccion(async (tx) => {
      const [r] = await tx.$queryRaw<{ estado: string }[]>`SELECT "estado"::text AS "estado" FROM "ruta" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (r?.estado !== 'PLANEADA') return rechazar('TRANSICION_INVALIDA', 'La ruta ya no está planeada');
      const actuales = (await tx.ordenSalida.findMany({ where: { ruta_id: id }, select: { id: true } })).map((s) => s.id);
      const nuevas = new Set(d.salidaIds);
      const salen = actuales.filter((x) => !nuevas.has(x));
      const entran = [...nuevas].filter((x) => !actuales.includes(x));
      // Primero salen (libera capacidad), luego cambian vehículo y datos, por último entran
      if (salen.length) {
        await tx.$executeRaw`UPDATE "orden_salida" SET "ruta_id" = NULL, "actualizado_en" = now() WHERE "id" = ANY(${salen}::uuid[]) AND "ruta_id" = ${id}::uuid`;
      }
      await tx.ruta.update({
        where: { id },
        data: { fecha: new Date(`${d.fecha}T00:00:00Z`), zona_id: d.zonaId, vehiculo_id: d.vehiculoId, conductor_id: d.conductorId, observaciones: d.observaciones },
      });
      await this.asignar(tx, id, entran);
      return true as const;
    });
  }

  cambiarEstado(id: string, desde: EstadoRuta, a: 'EN_CARGUE' | 'PLANEADA', usuarioId: string, ahora: Date): Promise<Result<true, DomainError>> {
    return this.capturar(async () => {
      const n =
        a === 'EN_CARGUE'
          ? await this.db.$executeRaw`
              UPDATE "ruta" SET "estado" = 'EN_CARGUE', "cargue_en" = ${ahora}, "cargue_por_id" = ${usuarioId}::uuid
              WHERE "id" = ${id}::uuid AND "estado"::text = ${desde}`
          : await this.db.$executeRaw`
              UPDATE "ruta" SET "estado" = 'PLANEADA', "cargue_en" = NULL, "cargue_por_id" = NULL
              WHERE "id" = ${id}::uuid AND "estado"::text = ${desde}`;
      if (n !== 1) rechazar('TRANSICION_INVALIDA', 'La ruta cambió de estado: actualice la pantalla');
      return true as const;
    });
  }

  anularRuta(id: string, motivo: string, usuarioId: string, ahora: Date): Promise<Result<{ liberadas: number }, DomainError>> {
    return this.enTransaccion(async (tx) => {
      const [r] = await tx.$queryRaw<{ estado: string }[]>`SELECT "estado"::text AS "estado" FROM "ruta" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (!r || !['PLANEADA', 'EN_CARGUE'].includes(r.estado)) return rechazar('TRANSICION_INVALIDA', 'La ruta ya salió o está cerrada');
      // Las entregas quedan libres para otra ruta (el disparador impide soltar las que ya salieron)
      const liberadas = await tx.$executeRaw`UPDATE "orden_salida" SET "ruta_id" = NULL, "actualizado_en" = now() WHERE "ruta_id" = ${id}::uuid`;
      await tx.$executeRaw`
        UPDATE "ruta" SET "estado" = 'ANULADA', "anulada_en" = ${ahora}, "anulada_por_id" = ${usuarioId}::uuid, "anulada_motivo" = ${motivo}
        WHERE "id" = ${id}::uuid`;
      return { liberadas };
    });
  }

  async ocupacion(vehiculoId: string, conductorId: string, exceptoRutaId: string) {
    const rutas = await this.db.ruta.findMany({
      where: { id: { not: exceptoRutaId }, estado: { in: OCUPAN }, OR: [{ vehiculo_id: vehiculoId }, { conductor_id: conductorId }] },
      select: { numero: true, vehiculo_id: true, conductor_id: true },
    });
    return {
      vehiculo: rutas.find((r) => r.vehiculo_id === vehiculoId)?.numero ?? null,
      conductor: rutas.find((r) => r.conductor_id === conductorId)?.numero ?? null,
    };
  }

  async cargaConsolidada(rutaId: string) {
    const filas = await this.db.$queryRaw<{ sku: string; nombre: string; unidad: string; cantidad: Prisma.Decimal; peso: Prisma.Decimal }[]>`
      SELECT p."sku", p."nombre", u."codigo" AS "unidad", sum(l."cantidad_base") AS "cantidad", sum(l."cantidad_base" * p."peso_kg_base") AS "peso"
      FROM "orden_salida" s
      JOIN "orden_salida_linea" l ON l."orden_salida_id" = s."id"
      JOIN "factura_linea" fl ON fl."id" = l."factura_linea_id"
      JOIN "producto" p ON p."id" = fl."producto_id"
      JOIN "unidad_medida" u ON u."id" = p."unidad_base_id"
      WHERE s."ruta_id" = ${rutaId}::uuid
      GROUP BY p."sku", p."nombre", u."codigo"
      ORDER BY p."sku"`;
    return filas.map((f) => ({ sku: f.sku, nombre: f.nombre, unidad: f.unidad, cantidadBase: dec(f.cantidad.toString()).toString(), pesoKg: dec(f.peso.toString()).toDecimalPlaces(2).toFixed(2) }));
  }
}