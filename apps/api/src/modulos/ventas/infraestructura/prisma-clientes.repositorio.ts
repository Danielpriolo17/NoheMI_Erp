import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import type {
  CondicionesClienteValidadas, CuentaAbierta, EdicionAutorizadoValidado, EdicionClienteValidada, EdicionObraValidada, FiltroClientesValidado, NuevaObraValidada,
  NuevoAutorizadoValidado, ObraCliente, OpcionesClientes, PersonaAutorizada, RegimenTributario, SegmentoCliente, TipoIdentificacion,
} from '@nohemi/contracts';
import { type DomainError, type Result, domainError, err, formatoNit, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { CarteraCliente, ClienteRef, ClientesRepositorio, DatosTerceroCliente, DetalleClienteBruto, FilaClienteBruta } from '../aplicacion/puertos';

/** Errores de restricciones únicas que se informan como duplicados (409). */
const DUPLICADOS: Readonly<Record<string, string>> = {
  cliente_direccion_obra_key: 'El cliente ya tiene una obra activa con ese nombre',
  persona_autorizada_cliente_id_numero_identificacion_key: 'Esa persona ya está registrada para este cliente',
  cliente_tercero_id_key: 'El tercero ya está registrado como cliente',
};

async function capturar<T>(fn: () => Promise<T>): Promise<Result<T, DomainError>> {
  try {
    return ok(await fn());
  } catch (e) {
    const traducido = traducirErrorBaseDatos(e);
    if (!traducido) throw e;
    const restriccion = traducido.detalle?.restriccion;
    const mensaje = typeof restriccion === 'string' ? DUPLICADOS[restriccion] : undefined;
    return err(mensaje ? domainError('DUPLICADO', mensaje) : traducido);
  }
}

/** Saldo pendiente, vencido y días de mora de las facturas a crédito del cliente `c`. */
const carteraLateral = (hoy: string) => Prisma.sql`
  LEFT JOIN LATERAL (
    SELECT coalesce(sum(x."saldo"), 0) AS "utilizado",
      count(*) FILTER (WHERE x."fecha_vencimiento" < ${hoy}::date) AS "vencidas",
      coalesce(sum(x."saldo") FILTER (WHERE x."fecha_vencimiento" < ${hoy}::date), 0) AS "saldo_vencido",
      coalesce(max(${hoy}::date - x."fecha_vencimiento") FILTER (WHERE x."fecha_vencimiento" < ${hoy}::date), 0) AS "dias_mora"
    FROM "cuenta_por_cobrar" x
    WHERE x."cliente_id" = c."id" AND x."saldo" > 0 AND x."estado" IN ('VIGENTE', 'VENCIDA')
  ) k ON true`;

interface FilaSql {
  id: string;
  tipo_identificacion: TipoIdentificacion;
  numero_identificacion: string;
  dv: string | null;
  razon_social: string;
  ciudad: string | null;
  telefono: string | null;
  email: string | null;
  segmento: SegmentoCliente;
  lista_id: string;
  lista_nombre: string;
  cupo_credito: Prisma.Decimal;
  plazo_dias: number;
  dias_gracia: number;
  bloqueo_motivo: string | null;
  estado: 'ACTIVO' | 'INACTIVO';
  utilizado: Prisma.Decimal;
  vencidas: bigint;
  saldo_vencido: Prisma.Decimal;
  dias_mora: number;
}

const aCartera = (k: { utilizado: Prisma.Decimal; vencidas: bigint; saldo_vencido: Prisma.Decimal; dias_mora: number }): CarteraCliente => ({
  utilizado: k.utilizado.toString(),
  vencido: { facturas: Number(k.vencidas), saldo: k.saldo_vencido.toString(), diasMoraMax: Number(k.dias_mora) },
});

const aFila = (r: FilaSql): FilaClienteBruta => ({
  id: r.id,
  tipoIdentificacion: r.tipo_identificacion,
  numeroIdentificacion: r.numero_identificacion,
  dv: r.dv,
  razonSocial: r.razon_social,
  ciudad: r.ciudad,
  telefono: r.telefono,
  email: r.email,
  segmento: r.segmento,
  lista: { id: r.lista_id, nombre: r.lista_nombre },
  cupo: r.cupo_credito.toString(),
  plazoDias: r.plazo_dias,
  diasGracia: r.dias_gracia,
  bloqueoMotivo: r.bloqueo_motivo,
  activo: r.estado === 'ACTIVO',
  cartera: aCartera(r),
});

const datosTercero = (t: Omit<DatosTerceroCliente, 'tipoIdentificacion' | 'numeroIdentificacion' | 'dv'>) => ({
  razon_social: t.razonSocial,
  email: t.email,
  telefono: t.telefono,
  direccion: t.direccion,
  ciudad: t.ciudad,
  regimen: t.regimen,
  responsabilidades_fiscales: [...t.responsabilidadesFiscales],
});

const datosCondiciones = (c: CondicionesClienteValidadas) => ({
  segmento: c.segmento,
  lista_precio_id: c.listaPrecioId,
  cupo_credito: c.cupoCredito,
  plazo_dias: c.plazoDias,
  dias_gracia: c.diasGracia,
  vendedor_id: c.vendedorId,
});

const datosObra = (d: NuevaObraValidada) => ({
  nombre_obra: d.nombreObra,
  direccion: d.direccion,
  ciudad: d.ciudad,
  zona_id: d.zonaId,
  contacto: d.contacto,
  telefono: d.telefono,
  indicaciones: d.indicaciones,
  latitud: d.latitud,
  longitud: d.longitud,
});

const incluirObra = { zona: { select: { id: true, nombre: true } } } satisfies Prisma.ClienteDireccionInclude;
type FilaObra = Prisma.ClienteDireccionGetPayload<{ include: typeof incluirObra }>;
const aObra = (o: FilaObra): ObraCliente => ({
  id: o.id,
  nombreObra: o.nombre_obra,
  direccion: o.direccion,
  ciudad: o.ciudad,
  zona: o.zona,
  contacto: o.contacto,
  telefono: o.telefono,
  indicaciones: o.indicaciones,
  latitud: o.latitud?.toString() ?? null,
  longitud: o.longitud?.toString() ?? null,
  estado: o.estado,
});

type FilaAutorizado = Prisma.PersonaAutorizadaGetPayload<object>;
const aAutorizado = (p: FilaAutorizado): PersonaAutorizada => ({
  id: p.id,
  nombre: p.nombre,
  numeroIdentificacion: p.numero_identificacion,
  cargo: p.cargo,
  telefono: p.telefono,
  estado: p.estado,
});

/** Vende quien puede crear cotizaciones (vendedor de mostrador, gerencia). */
const esVendedor = {
  estado: 'ACTIVO',
  usuario_rol_usuario: { some: { rol: { estado: 'ACTIVO', rol_permisos: { some: { permiso: { codigo: 'cotizaciones:crear' } } } } } },
} satisfies Prisma.UsuarioWhereInput;

@Injectable()
export class PrismaClientesRepositorio implements ClientesRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async terceroPorIdentificacion(tipo: TipoIdentificacion, numero: string) {
    const t = await this.prisma.cliente.tercero.findUnique({
      where: { tipo_identificacion_numero_identificacion: { tipo_identificacion: tipo, numero_identificacion: numero } },
      select: { id: true, razon_social: true, cliente: { select: { id: true } } },
    });
    return t ? { id: t.id, razonSocial: t.razon_social, clienteId: t.cliente?.id ?? null } : null;
  }

  async crear(d: { terceroId: string | null; tercero: DatosTerceroCliente; condiciones: CondicionesClienteValidadas; creadoPorId: string }) {
    return this.prisma.cliente.$transaction(async (tx) => {
      const terceroId = d.terceroId
        ? (await tx.tercero.update({ where: { id: d.terceroId }, data: { ...datosTercero(d.tercero), dv: d.tercero.dv }, select: { id: true } })).id
        : (
            await tx.tercero.create({
              data: {
                tipo_identificacion: d.tercero.tipoIdentificacion,
                numero_identificacion: d.tercero.numeroIdentificacion,
                dv: d.tercero.dv,
                ...datosTercero(d.tercero),
                creado_por_id: d.creadoPorId,
              },
              select: { id: true },
            })
          ).id;
      return tx.cliente.create({ data: { tercero_id: terceroId, ...datosCondiciones(d.condiciones), creado_por_id: d.creadoPorId }, select: { id: true } });
    });
  }

  async referencia(id: string): Promise<ClienteRef | null> {
    const c = await this.prisma.cliente.cliente.findUnique({
      where: { id },
      include: { tercero: { select: { razon_social: true, numero_identificacion: true, dv: true } } },
    });
    if (!c) return null;
    return {
      id: c.id,
      razonSocial: c.tercero.razon_social,
      identificacion: formatoNit(c.tercero.numero_identificacion, c.tercero.dv),
      vendedorId: c.vendedor_id,
      creadoPorId: c.creado_por_id,
      activo: c.estado === 'ACTIVO',
      segmento: c.segmento,
      listaPrecioId: c.lista_precio_id,
      cupo: c.cupo_credito.toString(),
      plazoDias: c.plazo_dias,
      diasGracia: c.dias_gracia,
      bloqueoMotivo: c.bloqueado_mora ? c.bloqueo_motivo : null,
    };
  }

  async actualizarContacto(id: string, d: EdicionClienteValidada): Promise<Record<string, unknown> | null> {
    return this.prisma.cliente.$transaction(async (tx) => {
      const c = await tx.cliente.findUnique({ where: { id }, include: { tercero: true } });
      if (!c) return null;
      const { estado, ...contacto } = d;
      await tx.tercero.update({ where: { id: c.tercero_id }, data: datosTercero(contacto) });
      await tx.cliente.update({ where: { id }, data: { estado } });
      return {
        razonSocial: c.tercero.razon_social,
        email: c.tercero.email,
        telefono: c.tercero.telefono,
        direccion: c.tercero.direccion,
        ciudad: c.tercero.ciudad,
        regimen: c.tercero.regimen,
        responsabilidadesFiscales: c.tercero.responsabilidades_fiscales,
        estado: c.estado,
      };
    });
  }

  async actualizarCondiciones(id: string, c: CondicionesClienteValidadas): Promise<void> {
    await this.prisma.cliente.cliente.update({ where: { id }, data: datosCondiciones(c) });
  }

  async bloquear(id: string, motivo: string, usuarioId: string): Promise<void> {
    await this.prisma.cliente.cliente.update({
      where: { id },
      data: { bloqueado_mora: true, bloqueo_motivo: motivo, bloqueado_en: new Date(), bloqueado_por_id: usuarioId },
    });
  }

  async desbloquear(id: string): Promise<void> {
    await this.prisma.cliente.cliente.update({ where: { id }, data: { bloqueado_mora: false, bloqueo_motivo: null, bloqueado_en: null, bloqueado_por_id: null } });
  }

  async listar(f: FiltroClientesValidado, hoy: string, limite: number): Promise<FilaClienteBruta[]> {
    const condiciones: Prisma.Sql[] = [];
    if (f.estado !== 'TODOS') condiciones.push(Prisma.sql`c."estado" = ${f.estado}::"EstadoRegistro"`);
    if (f.segmento) condiciones.push(Prisma.sql`c."segmento" = ${f.segmento}::"SegmentoCliente"`);
    const q = f.q?.trim();
    if (q) {
      const texto = q.replace(/[\\%_]/g, '\\$&');
      const documento = q.replace(/[.\s-]/g, '').toUpperCase().replace(/[\\%_]/g, '\\$&');
      condiciones.push(
        Prisma.sql`(nh_normalizar_busqueda(t."razon_social") LIKE '%' || nh_normalizar_busqueda(${texto}) || '%'
          OR (${documento} <> '' AND t."numero_identificacion" LIKE ${documento} || '%'))`,
      );
    }
    if (f.credito === 'CREDITO') condiciones.push(Prisma.sql`c."cupo_credito" > 0`);
    if (f.credito === 'CONTADO') condiciones.push(Prisma.sql`c."cupo_credito" = 0`);
    if (f.credito === 'BLOQUEADOS') condiciones.push(Prisma.sql`(c."bloqueado_mora" OR (k."vencidas" > 0 AND k."dias_mora" > c."dias_gracia"))`);
    const donde = condiciones.length ? Prisma.sql`WHERE ${Prisma.join(condiciones, ' AND ')}` : Prisma.empty;
    const filas = await this.prisma.cliente.$queryRaw<FilaSql[]>`
      SELECT c."id", t."tipo_identificacion", t."numero_identificacion", t."dv", t."razon_social", t."ciudad", t."telefono", t."email",
        c."segmento", lp."id" AS "lista_id", lp."nombre" AS "lista_nombre", c."cupo_credito", c."plazo_dias", c."dias_gracia",
        CASE WHEN c."bloqueado_mora" THEN c."bloqueo_motivo" END AS "bloqueo_motivo", c."estado",
        k."utilizado", k."vencidas", k."saldo_vencido", k."dias_mora"
      FROM "cliente" c
      JOIN "tercero" t ON t."id" = c."tercero_id"
      JOIN "lista_precio" lp ON lp."id" = c."lista_precio_id"
      ${carteraLateral(hoy)}
      ${donde}
      ORDER BY t."razon_social", c."id"
      LIMIT ${limite}`;
    return filas.map(aFila);
  }

  async detalle(id: string, hoy: string): Promise<DetalleClienteBruto | null> {
    const c = await this.prisma.cliente.cliente.findUnique({
      where: { id },
      include: {
        tercero: { include: { proveedor: { select: { id: true } } } },
        lista_precio: { select: { id: true, nombre: true } },
        vendedor: { select: { id: true, nombre_completo: true } },
        creado_por: { select: { nombre_completo: true } },
        bloqueado_por: { select: { nombre_completo: true } },
        cliente_direccions: { include: incluirObra, orderBy: [{ estado: 'asc' }, { nombre_obra: 'asc' }] },
        persona_autorizadas: { orderBy: [{ estado: 'asc' }, { nombre: 'asc' }] },
      },
    });
    if (!c) return null;
    const t = c.tercero;
    return {
      id: c.id,
      tipoIdentificacion: t.tipo_identificacion,
      numeroIdentificacion: t.numero_identificacion,
      dv: t.dv,
      razonSocial: t.razon_social,
      ciudad: t.ciudad,
      telefono: t.telefono,
      email: t.email,
      segmento: c.segmento,
      lista: c.lista_precio,
      cupo: c.cupo_credito.toString(),
      plazoDias: c.plazo_dias,
      diasGracia: c.dias_gracia,
      bloqueoMotivo: c.bloqueado_mora ? c.bloqueo_motivo : null,
      activo: c.estado === 'ACTIVO',
      cartera: await this.cartera(id, hoy),
      direccion: t.direccion,
      regimen: (t.regimen as RegimenTributario | null) ?? null,
      responsabilidadesFiscales: t.responsabilidades_fiscales,
      vendedor: c.vendedor ? { id: c.vendedor.id, nombre: c.vendedor.nombre_completo } : null,
      creadoPorId: c.creado_por_id,
      creadoPor: c.creado_por.nombre_completo,
      creadoEn: c.creado_en.toISOString(),
      esProveedor: t.proveedor !== null,
      bloqueo:
        c.bloqueado_mora && c.bloqueo_motivo && c.bloqueado_en
          ? { motivo: c.bloqueo_motivo, en: c.bloqueado_en.toISOString(), por: c.bloqueado_por?.nombre_completo ?? '—' }
          : null,
      obras: c.cliente_direccions.map(aObra),
      autorizados: c.persona_autorizadas.map(aAutorizado),
    };
  }

  async cartera(id: string, hoy: string): Promise<CarteraCliente> {
    const [k] = await this.prisma.cliente.$queryRaw<{ utilizado: Prisma.Decimal; vencidas: bigint; saldo_vencido: Prisma.Decimal; dias_mora: number }[]>`
      SELECT k."utilizado", k."vencidas", k."saldo_vencido", k."dias_mora"
      FROM (SELECT ${id}::uuid AS "id") c
      ${carteraLateral(hoy)}`;
    return k ? aCartera(k) : { utilizado: '0', vencido: { facturas: 0, saldo: '0', diasMoraMax: 0 } };
  }

  async cuentasAbiertas(id: string, hoy: string): Promise<CuentaAbierta[]> {
    const filas = await this.prisma.cliente.$queryRaw<
      { id: string; factura_id: string; prefijo: string; numero: bigint; fecha_emision: Date; fecha_vencimiento: Date; valor_original: Prisma.Decimal; saldo: Prisma.Decimal; dias: number }[]
    >`
      SELECT x."id", f."id" AS "factura_id", f."prefijo", f."numero", f."fecha_emision", x."fecha_vencimiento", x."valor_original", x."saldo",
        (${hoy}::date - x."fecha_vencimiento") AS "dias"
      FROM "cuenta_por_cobrar" x
      JOIN "factura" f ON f."id" = x."factura_id"
      WHERE x."cliente_id" = ${id}::uuid AND x."saldo" > 0 AND x."estado" IN ('VIGENTE', 'VENCIDA')
      ORDER BY x."fecha_vencimiento", f."numero"
      LIMIT 200`;
    return filas.map((x) => ({
      id: x.id,
      facturaId: x.factura_id,
      factura: `${x.prefijo}-${x.numero.toString()}`,
      fechaEmision: x.fecha_emision.toISOString(),
      fechaVencimiento: x.fecha_vencimiento.toISOString().slice(0, 10),
      valorOriginal: x.valor_original.toFixed(2),
      saldo: x.saldo.toFixed(2),
      diasMora: Number(x.dias),
    }));
  }

  async pendienteCustodia(id: string): Promise<string> {
    const [r] = await this.prisma.cliente.$queryRaw<{ pendiente: Prisma.Decimal }[]>`
      SELECT coalesce(sum("cantidad_facturada" - "cantidad_entregada" - "cantidad_cancelada"), 0) AS "pendiente"
      FROM "custodia_saldo" WHERE "cliente_id" = ${id}::uuid`;
    return r?.pendiente.toString() ?? '0';
  }

  async opciones(): Promise<Omit<OpcionesClientes, 'fijaCondiciones'>> {
    const [listas, vendedores, zonas] = await Promise.all([
      this.prisma.cliente.listaPrecio.findMany({ where: { estado: 'ACTIVO' }, orderBy: [{ es_predeterminada: 'desc' }, { nombre: 'asc' }] }),
      this.prisma.cliente.usuario.findMany({ where: esVendedor, select: { id: true, nombre_completo: true }, orderBy: { nombre_completo: 'asc' } }),
          // Zonas de reparto activas de sedes en operación (RF-16)
      this.prisma.cliente.zona.findMany({ where: { estado: 'ACTIVO', sucursal: { estado: 'ACTIVO' } }, include: { sucursal: { select: { nombre: true } } }, orderBy: { nombre: 'asc' } }),
    ]);
    return {
      listas: listas.map((l) => ({ id: l.id, codigo: l.codigo, nombre: l.nombre, segmento: l.segmento, predeterminada: l.es_predeterminada })),
      vendedores: vendedores.map((u) => ({ id: u.id, nombre: u.nombre_completo })),
      zonas: zonas.map((z) => ({ id: z.id, nombre: z.nombre, sucursal: z.sucursal.nombre })),
    };
  }

  async listaActiva(id: string): Promise<boolean> {
    return (await this.prisma.cliente.listaPrecio.count({ where: { id, estado: 'ACTIVO' } })) > 0;
  }

  async esVendedorActivo(usuarioId: string): Promise<boolean> {
    return (await this.prisma.cliente.usuario.count({ where: { id: usuarioId, ...esVendedor } })) > 0;
  }

  async existeZona(id: string): Promise<boolean> {
    return (await this.prisma.cliente.zona.count({ where: { id } })) > 0;
  }

  crearObra(clienteId: string, d: NuevaObraValidada) {
    return capturar(() => this.prisma.cliente.clienteDireccion.create({ data: { cliente_id: clienteId, ...datosObra(d) }, select: { id: true } }));
  }

  editarObra(clienteId: string, obraId: string, d: EdicionObraValidada) {
    return capturar(() =>
      this.prisma.cliente.$transaction(async (tx) => {
        const anterior = await tx.clienteDireccion.findFirst({ where: { id: obraId, cliente_id: clienteId }, include: incluirObra });
        if (!anterior) return null;
        await tx.clienteDireccion.update({ where: { id: obraId }, data: { ...datosObra(d), estado: d.estado } });
        return aObra(anterior);
      }),
    );
  }

  async crearAutorizado(clienteId: string, d: NuevoAutorizadoValidado): Promise<Result<{ id: string; reactivado: boolean }, DomainError>> {
    const previa = await this.prisma.cliente.personaAutorizada.findUnique({
      where: { cliente_id_numero_identificacion: { cliente_id: clienteId, numero_identificacion: d.numeroIdentificacion } },
    });
    if (previa?.estado === 'ACTIVO') return err(domainError('DUPLICADO', `${previa.nombre} ya está autorizada para retirar material de este cliente`));
    const datos = { nombre: d.nombre, cargo: d.cargo, telefono: d.telefono };
    return capturar(async () => {
      // Estuvo autorizada antes: se reactiva y conserva su historial de retiros
      if (previa) {
        await this.prisma.cliente.personaAutorizada.update({ where: { id: previa.id }, data: { ...datos, estado: 'ACTIVO' } });
        return { id: previa.id, reactivado: true };
      }
      const p = await this.prisma.cliente.personaAutorizada.create({
        data: { cliente_id: clienteId, numero_identificacion: d.numeroIdentificacion, ...datos },
        select: { id: true },
      });
      return { id: p.id, reactivado: false };
    });
  }

  editarAutorizado(clienteId: string, id: string, d: EdicionAutorizadoValidado) {
    return capturar(() =>
      this.prisma.cliente.$transaction(async (tx) => {
        const anterior = await tx.personaAutorizada.findFirst({ where: { id, cliente_id: clienteId } });
        if (!anterior) return null;
        await tx.personaAutorizada.update({
          where: { id },
          data: { nombre: d.nombre, numero_identificacion: d.numeroIdentificacion, cargo: d.cargo, telefono: d.telefono, estado: d.estado },
        });
        return aAutorizado(anterior);
      }),
    );
  }
}