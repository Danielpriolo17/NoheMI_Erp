import { Inject, Injectable } from '@nestjs/common';
import type {
  AlcanceConteoValidado, AprobacionConteoValidada, ConteoCreado, ConteoDetalle, ConteoResumen, CuentasAjuste, FiltroConteos, InformeIra, LineaConteoCiclico,
  LineaConteoCreada, ListaConteos, RegistroConteoValidado, ResultadoAbc, ResumenConteos, RondaTerminada, VistaPreviaConteo,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, dinero, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { type SesionUsuario, tieneCapacidad, tienePermiso } from '../../identidad/dominio/sesion';
import {
  asignarMotivos, clasificarAbc, describirAlcance, evaluarRonda, frecuencias, indiceExactitud, planAjustes, validarReconteo, validarRegistro,
  validarSeriesContadas,
} from '../dominio/conteos';
import { fechaContable } from '../dominio/fecha';
import { CONTEOS, type CandidatoConteo, type ConteosRepositorio, type FilaConteoResumen, type FilaLineaConteo } from './puertos';

const LIMITE = 100;
const NO_VISIBLE = domainError('NO_ENCONTRADO', 'El conteo no existe');
const CUENTAS_PREDETERMINADAS: CuentasAjuste = { inventario: '143501', faltantes: '519595', sobrantes: '429595' };
const DIAS_ABC = 90;

const operaSucursal = (s: SesionUsuario, sucursalId: string) => s.sucursales.length === 0 || s.sucursales.includes(sucursalId);
const sucursalesDe = (s: SesionUsuario) => (s.sucursales.length ? s.sucursales : null);
const contando = (estado: string) => estado === 'EN_CONTEO' || estado === 'EN_RECONTEO';

/**
 * Vista ciega (RF-11): mientras se cuenta nadie ve el saldo del sistema ni las diferencias, ni
 * siquiera quien aprobará; al quedar por aprobar, las ve solo quien tiene `traslados:aprobar`.
 */
const esCiega = (s: SesionUsuario, estado: string) => contando(estado) || (estado === 'PENDIENTE_APROBACION' && !tienePermiso(s, 'traslados:aprobar'));

const textoAlcance = (alcance: unknown): string => {
  const a = (typeof alcance === 'object' && alcance !== null ? alcance : {}) as Record<string, unknown>;
  const lista = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  return describirAlcance({
    urgente: a.urgente === true,
    clases: lista(a.clases),
    categorias: lista(a.categorias),
    pasillos: lista(a.pasillos),
    productos: typeof a.productos === 'number' ? a.productos : 0,
    soloVencidos: a.soloVencidos === true,
  });
};

const cuentasDe = (valor: unknown): CuentasAjuste => {
  const v = (typeof valor === 'object' && valor !== null ? valor : {}) as Record<string, unknown>;
  const leer = (k: keyof CuentasAjuste) => (typeof v[k] === 'string' && /^\d{4,10}$/.test(v[k] as string) ? (v[k] as string) : CUENTAS_PREDETERMINADAS[k]);
  return { inventario: leer('inventario'), faltantes: leer('faltantes'), sobrantes: leer('sobrantes') };
};

/** Mapea la fila de lista al contrato, ocultando lo que la vista ciega no muestra. */
const resumen = (s: SesionUsuario, f: FilaConteoResumen): ConteoResumen => {
  const ciega = esCiega(s, f.estado);
  const { exactas, evaluadas, valorNeto, sucursalId: _s, alcance, ...resto } = f;
  return {
    ...resto,
    alcance: textoAlcance(alcance),
    ira: ciega ? null : indiceExactitud(Array.from({ length: evaluadas }, (_, i) => ({ exacta: i < exactas }))).ira,
    ...(ciega || valorNeto === null ? { valorNeto: null } : { valorNeto }),
  };
};

/**
 * RF-11 · Toma física por conteos cíclicos ABC: corte con saldo congelado, conteo ciego por
 * línea desde el colector o la planilla, reconteo automático por otra persona fuera de
 * tolerancia y ajustes al Kardex solo con aprobación y motivo tipificado (CB-02 para urgentes).
 */
@Injectable()
export class AdministrarConteos {
  constructor(
    @Inject(CONTEOS) private readonly repo: ConteosRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  private async seleccion(s: SesionUsuario, a: AlcanceConteoValidado): AsyncResult<{ candidatos: CandidatoConteo[]; enOtroConteo: number; fuera: number }, DomainError> {
    const bodega = await this.repo.bodega(a.bodegaId);
    if (!bodega?.activa) return err(domainError('VALIDACION', 'La bodega no existe o está inactiva', { campo: 'bodegaId' }));
    if (bodega.esVirtual) return err(domainError('VALIDACION', 'Las bodegas virtuales no se cuentan: su mercancía está en tránsito o en investigación', { campo: 'bodegaId' }));
    if (!operaSucursal(s, bodega.sucursalId)) return err(domainError('PROHIBIDO', 'Solo cuenta bodegas de las sucursales que opera'));
    const todos = await this.repo.seleccionar(a, frecuencias(await this.repo.frecuencias()), this.reloj.ahora());
    const libres = todos.filter((c) => !c.enOtroConteo);
    return ok({ candidatos: libres.slice(0, a.maxProductos), enOtroConteo: todos.length - libres.length, fuera: Math.max(0, libres.length - a.maxProductos) });
  }

  async vistaPrevia(s: SesionUsuario, a: AlcanceConteoValidado): AsyncResult<VistaPreviaConteo, DomainError> {
    const r = await this.seleccion(s, a);
    if (!r.ok) return r;
    const porClase = { A: 0, B: 0, C: 0 };
    for (const c of r.value.candidatos) porClase[c.clase ?? 'C'] += 1;
    return ok({ productos: r.value.candidatos.length, porClase, enOtroConteo: r.value.enOtroConteo, fueraDelMaximo: r.value.fuera });
  }

  /** El corte: congela el saldo físico de cada producto del alcance en este instante. */
  async crear(s: SesionUsuario, a: AlcanceConteoValidado, ip: string): AsyncResult<ConteoCreado, DomainError> {
    const r = await this.seleccion(s, a);
    if (!r.ok) return r;
    if (r.value.candidatos.length === 0) {
      return err(domainError('VALIDACION', r.value.enOtroConteo ? 'Los productos del alcance ya están en otro conteo abierto de esta bodega' : 'Ningún producto de la bodega cumple el alcance'));
    }
    const alcance = {
      clases: a.clases,
      categorias: await this.repo.nombresCategorias(a.categoriaIds),
      categoriaIds: a.categoriaIds,
      pasillos: a.pasillos,
      productos: a.productoIds.length,
      productoIds: a.productoIds,
      soloVencidos: a.soloVencidos,
      maxProductos: a.maxProductos,
      urgente: a.urgente,
    };
    const c = await this.repo.crear({ bodegaId: a.bodegaId, alcance, urgente: a.urgente, creadoPorId: s.usuarioId, corte: this.reloj.ahora(), lineas: r.value.candidatos });
    await this.auditar(s, ip, 'CREAR_CONTEO', c.id, c.numero, null, { alcance: textoAlcance(alcance), lineas: r.value.candidatos.length });
    return ok({ ...c, lineas: r.value.candidatos.length, enOtroConteo: r.value.enOtroConteo });
  }

  private async abierto(s: SesionUsuario, id: string) {
    const c = await this.repo.cabecera(id);
    if (!c || !operaSucursal(s, c.sucursalId)) return err(NO_VISIBLE);
    return ok(c);
  }

  /** Registra lo contado de una línea en la ronda en curso (el colector guarda línea por línea). */
  async registrar(s: SesionUsuario, id: string, lineaId: string, d: RegistroConteoValidado): AsyncResult<void, DomainError> {
    const c = await this.abierto(s, id);
    if (!c.ok) return c;
    if (!contando(c.value.estado)) return err(domainError('TRANSICION_INVALIDA', `El conteo ${c.value.numero} ya no está en conteo`));
    const ronda = c.value.estado === 'EN_CONTEO' ? 1 : 2;
    const l = await this.repo.linea(id, lineaId);
    if (!l) return err(domainError('NO_ENCONTRADO', 'La línea no pertenece al conteo'));
    const v = validarRegistro(l, d.cantidadBase, d.series);
    if (!v.ok) return v;
    if (ronda === 2) {
      const rc = validarReconteo(s.usuarioId, l);
      if (!rc.ok) return rc;
    }
    const previo = ronda === 1 ? l.conteo1PorId : l.conteo2PorId;
    if (previo && previo !== s.usuarioId) return err(domainError('DUPLICADO', `${l.sku} ya lo contó otra persona en esta ronda`));
    if (d.series.length) {
      const sv = validarSeriesContadas(l.sku, d.series, await this.repo.seriesConocidas(l.productoId, d.series), c.value.bodegaId);
      if (!sv.ok) return sv;
    }
    return this.repo.registrar(id, lineaId, ronda, s.usuarioId, d.cantidadBase, d.series, this.reloj.ahora());
  }

  /** Producto encontrado en la bodega que no estaba en la lista. */
  async agregar(s: SesionUsuario, id: string, productoId: string, ip: string): AsyncResult<LineaConteoCreada, DomainError> {
    const c = await this.abierto(s, id);
    if (!c.ok) return c;
    if (c.value.estado !== 'EN_CONTEO') return err(domainError('TRANSICION_INVALIDA', 'Solo se agregan productos durante el primer conteo'));
    const p = await this.repo.productoAgregable(productoId);
    if (!p) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));
    if (!p.activo) return err(domainError('VALIDACION', `${p.sku} está inactivo`));
    if (p.esKit) return err(domainError('VALIDACION', `${p.sku} es un kit: cuente sus componentes`));
    const r = await this.repo.agregarLinea(id, productoId);
    if (r.ok) await this.auditar(s, ip, 'AGREGAR_LINEA_CONTEO', id, c.value.numero, null, { sku: p.sku });
    return r;
  }

  /** Cierra la ronda en curso: lo que excede la tolerancia va a reconteo; lo demás queda por aprobar. */
  async terminar(s: SesionUsuario, id: string, ip: string): AsyncResult<RondaTerminada, DomainError> {
    const c = await this.abierto(s, id);
    if (!c.ok) return c;
    if (!contando(c.value.estado)) return err(domainError('TRANSICION_INVALIDA', `El conteo ${c.value.numero} ya no está en conteo`));
    const desde = c.value.estado as 'EN_CONTEO' | 'EN_RECONTEO';
    const e = evaluarRonda(desde === 'EN_CONTEO' ? 1 : 2, await this.repo.lineasEvaluables(id));
    if (!e.ok) return e;
    const r = await this.repo.aplicarEvaluacion(id, desde, e.value.estado, e.value.evaluaciones, s.usuarioId);
    if (!r.ok) return r;
    await this.auditar(s, ip, 'TERMINAR_RONDA_CONTEO', id, c.value.numero, { estado: desde }, { estado: e.value.estado, aReconteo: e.value.aReconteo });
    return ok({ estado: e.value.estado, aReconteo: e.value.aReconteo });
  }

  /** Aprobación administrativa: un ajuste por motivo, directo al Kardex, en una transacción. */
  async aprobar(s: SesionUsuario, id: string, d: AprobacionConteoValidada, ip: string): AsyncResult<void, DomainError> {
    const c = await this.abierto(s, id);
    if (!c.ok) return c;
    const conteo = c.value;
    if (conteo.estado !== 'PENDIENTE_APROBACION') return err(domainError('TRANSICION_INVALIDA', `El conteo ${conteo.numero} no está por aprobar`));
    if (conteo.creadoPorId === s.usuarioId) return err(domainError('SOD', 'Quien programó el conteo no lo aprueba'));
    if (conteo.contadoresIds.includes(s.usuarioId)) return err(domainError('SOD', 'Quien contó no aprueba el conteo'));
    if (d.costos.length > 0 && !tieneCapacidad(s, 'campo:ver_costos')) return err(domainError('PROHIBIDO', 'Su rol no asigna costos'));

    const lineas = await this.repo.lineasConDiferencia(id);
    const motivos = asignarMotivos(lineas, new Map(d.motivos.map((m) => [m.lineaId, m.motivo])));
    if (!motivos.ok) return motivos;
    const grupos = planAjustes(lineas, motivos.value, new Map(d.costos.map((x) => [x.productoId, x.costoUnitario])));
    if (!grupos.ok) return grupos;

    const ahora = this.reloj.ahora();
    const r = await this.repo.aprobar({
      conteoId: id,
      numero: conteo.numero,
      bodegaId: conteo.bodegaId,
      urgente: conteo.urgente,
      solicitanteId: conteo.creadoPorId,
      aprobadorId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      justificacion: d.justificacion,
      motivos: motivos.value,
      grupos: grupos.value,
      fechaContable: fechaContable(ahora, this.entorno.ZONA_HORARIA),
      ahora,
    });
    if (!r.ok) return r;
    await this.auditar(s, ip, 'APROBAR_CONTEO', id, conteo.numero, { estado: 'PENDIENTE_APROBACION' }, { estado: 'APROBADO', ajustes: r.value.ajustes.map((a) => a.numero) });
    return ok(undefined);
  }

  async anular(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<void, DomainError> {
    const c = await this.abierto(s, id);
    if (!c.ok) return c;
    if (c.value.estado === 'APROBADO' || c.value.estado === 'ANULADO') return err(domainError('TRANSICION_INVALIDA', `El conteo ${c.value.numero} ya fue cerrado`));
    if (!(await this.repo.anular(id, motivo))) return err(domainError('TRANSICION_INVALIDA', `El conteo ${c.value.numero} cambió de estado: recargue`));
    await this.auditar(s, ip, 'ANULAR_CONTEO', id, c.value.numero, { estado: c.value.estado }, { estado: 'ANULADO', motivo });
    return ok(undefined);
  }

  async listar(s: SesionUsuario, f: Pick<FiltroConteos, 'estado' | 'bodegaId' | 'q'>): Promise<ListaConteos> {
    const r = await this.repo.listar(f, sucursalesDe(s), LIMITE);
    return { elementos: r.filas.map((x) => resumen(s, x)), hayMas: r.hayMas };
  }

  async resumen(s: SesionUsuario): Promise<ResumenConteos> {
    return this.repo.resumen(sucursalesDe(s));
  }

  async detalle(s: SesionUsuario, id: string): AsyncResult<ConteoDetalle, DomainError> {
    const d = await this.repo.detalle(id);
    if (!d || !operaSucursal(s, d.cabecera.sucursalId)) return err(NO_VISIBLE);
    const ciega = esCiega(s, d.cabecera.estado);
    const valor = (l: FilaLineaConteo) => (l.diferencia === null ? null : dinero(dec(l.diferencia).times(dec(l.costoUnitario ?? l.cpp))));
    const lineasDetalle = d.lineas.map((l): LineaConteoCiclico => {
      const comun = {
        id: l.id,
        producto: l.producto,
        ubicacion: l.ubicacion,
        clase: l.clase,
        agregada: l.agregada,
        requiereReconteo: l.requiereReconteo,
        conteo2: l.conteo2,
        conteo2Por: l.conteo2Por,
        series2: l.series2,
      };
      if (ciega) {
        // Quien recuenta no ve el primer conteo de lo que debe recontar
        return l.requiereReconteo ? comun : { ...comun, conteo1: l.conteo1, conteo1Por: l.conteo1Por, series1: l.series1 };
      }
      const v = valor(l);
      return {
        ...comun,
        conteo1: l.conteo1,
        conteo1Por: l.conteo1Por,
        series1: l.series1,
        congelado: l.congelado,
        teorico1: l.teorico1,
        teorico2: l.teorico2,
        tolerancia: l.tolerancia,
        diferencia: l.diferencia,
        exacta: l.exacta,
        seriesFaltantes: l.seriesFaltantes,
        seriesSobrantes: l.seriesSobrantes,
        motivo: l.motivo,
        costoUnitario: l.costoUnitario ?? (l.diferencia !== null ? l.cpp : null),
        valorDiferencia: v === null ? null : v.toString(),
      };
    });
    const valores = d.lineas.map(valor).filter((v) => v !== null);
    const sumar = (signo: 1 | -1) => valores.filter((v) => (signo > 0 ? v.gt(0) : v.isNegative())).reduce((t, v) => t.plus(v), dec(0)).toFixed(2);
    return ok({
      ...resumen(s, d.cabecera),
      ciega,
      creadoPorId: d.creadoPorId,
      terminadoPor: d.terminadoPor,
      aprobadoPor: d.aprobadoPor,
      contadoresIds: [...new Set(d.lineas.flatMap((l) => [l.conteo1Por?.id, l.conteo2Por?.id]).filter((x): x is string => Boolean(x)))],
      justificacion: d.justificacion,
      observacion: d.observacion,
      lineasDetalle,
      ajustes: [...d.ajustes],
      ...(ciega ? {} : { valorSobrantes: sumar(1), valorFaltantes: dec(sumar(-1)).abs().toFixed(2) }),
      cuentas: cuentasDe(await this.repo.cuentas()),
    });
  }

  /** IRA del periodo: conteos aprobados, exactitud por clase ABC y valorización de diferencias. */
  async informe(s: SesionUsuario, f: { bodegaId?: string | undefined; desde?: string | undefined; hasta?: string | undefined }): AsyncResult<InformeIra, DomainError> {
    const hoy = fechaContable(this.reloj.ahora(), this.entorno.ZONA_HORARIA);
    const hasta = f.hasta ?? hoy;
    const desde = f.desde ?? `${hasta.slice(0, 8)}01`;
    if (desde > hasta) return err(domainError('VALIDACION', 'La fecha inicial no puede ser posterior a la final', { campo: 'desde' }));
    const rango = { desde: new Date(`${desde}T00:00:00Z`), hasta: new Date(`${hasta}T23:59:59.999Z`) };
    const [lista, clases] = await Promise.all([
      this.repo.listar({ estado: 'APROBADO', bodegaId: f.bodegaId, aprobadoDesde: rango.desde, aprobadoHasta: rango.hasta }, sucursalesDe(s), 500),
      this.repo.exactitudPorClase({ bodegaId: f.bodegaId, ...rango }, sucursalesDe(s)),
    ]);
    const exactitud = (lineas: number, exactas: number) => ({ lineas, exactas, ira: lineas ? dec(exactas).times(100).div(lineas).toFixed(2) : null });
    const total = clases.reduce((t, c) => ({ lineas: t.lineas + c.lineas, exactas: t.exactas + c.exactas }), { lineas: 0, exactas: 0 });
    const sobrantes = clases.reduce((t, c) => t.plus(dec(c.sobrantes)), dec(0));
    const faltantes = clases.reduce((t, c) => t.plus(dec(c.faltantes)), dec(0));
    return ok({
      desde,
      hasta,
      conteos: lista.filas.length,
      ...exactitud(total.lineas, total.exactas),
      porClase: clases.map((c) => ({ clase: c.clase, ...exactitud(c.lineas, c.exactas) })),
      valorSobrantes: sobrantes.toFixed(2),
      valorFaltantes: faltantes.toFixed(2),
      valorNeto: sobrantes.minus(faltantes).toFixed(2),
      filas: lista.filas.map((x) => resumen(s, x)),
    });
  }

  /** RF-11/RF-29 · Pareto ABC por costo de lo vendido en 90 días (sin ventas aún: valor del inventario). */
  async recalcularAbc(s: SesionUsuario, ip: string): Promise<ResultadoAbc> {
    const desde = new Date(this.reloj.ahora().getTime() - DIAS_ABC * 86_400_000);
    const v = await this.repo.valoresAbc(desde);
    const clases = clasificarAbc(v.items);
    await this.repo.guardarAbc(clases);
    const r = { A: 0, B: 0, C: 0 };
    for (const c of clases.values()) r[c] += 1;
    await this.auditar(s, ip, 'RECALCULAR_ABC', null, null, null, { ...r, base: v.base });
    return { ...r, base: v.base };
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, id: string | null, documento: string | null, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown> | null) {
    return this.auditoria.registrar({
      modulo: 'INVENTARIO',
      accion,
      entidad: 'conteo_ciclico',
      entidadId: id,
      documento,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }
}