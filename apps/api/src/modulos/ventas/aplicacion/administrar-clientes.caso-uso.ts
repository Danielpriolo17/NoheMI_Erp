import { Inject, Injectable } from '@nestjs/common';
import type {
  ClienteDetalle, ClienteResumen, CondicionesClienteValidadas, EdicionAutorizadoValidado, EdicionClienteValidada, EdicionObraValidada, FiltroClientesValidado,
  IdClienteCreado, ListaClientes, NuevaObraValidada, NuevoAutorizadoValidado, NuevoClienteValidado, OpcionesClientes,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, domainError, err, formatoNit, normalizarIdentificacion, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { fechaLocal } from '../../fiscal/dominio/numeracion';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { evaluarCredito, fijaCondiciones, listaParaSegmento, permisosSobreCliente, pesos, veCartera } from '../dominio/clientes';
import { CLIENTES, type ClienteRef, type ClientesRepositorio, type FilaClienteBruta } from './puertos';

const LIMITE = 100;
const NO_EXISTE = domainError('NO_ENCONTRADO', 'El cliente no existe');
const SIN_PERMISO_FICHA = domainError('PROHIBIDO', 'Solo puede modificar los clientes que tiene asignados o que usted creó');

/** Estado del crédito de una fila (lista o detalle). */
export const creditoDe = (c: Pick<FilaClienteBruta, 'activo' | 'cupo' | 'plazoDias' | 'diasGracia' | 'bloqueoMotivo' | 'cartera'>) =>
  evaluarCredito({
    activo: c.activo,
    cupo: c.cupo,
    plazoDias: c.plazoDias,
    diasGracia: c.diasGracia,
    bloqueoManual: c.bloqueoMotivo,
    utilizado: c.cartera.utilizado,
    vencido: c.cartera.vencido,
  });

function resumen(c: FilaClienteBruta): ClienteResumen {
  const credito = creditoDe(c);
  return {
    id: c.id,
    tipoIdentificacion: c.tipoIdentificacion,
    numeroIdentificacion: c.numeroIdentificacion,
    dv: c.dv,
    identificacion: formatoNit(c.numeroIdentificacion, c.dv),
    razonSocial: c.razonSocial,
    ciudad: c.ciudad,
    telefono: c.telefono,
    email: c.email,
    segmento: c.segmento,
    lista: c.lista,
    cupoCredito: credito.cupo,
    plazoDias: c.plazoDias,
    utilizado: credito.utilizado,
    disponible: credito.disponible,
    estadoCredito: credito.estado,
    estado: c.activo ? 'ACTIVO' : 'INACTIVO',
  };
}

/**
 * RF-12 · Maestro de clientes: identificación tributaria validada (NIT con DV de la DIAN),
 * obras y direcciones de entrega, personas autorizadas para retirar material y condiciones
 * comerciales. Quien vende crea clientes de contado con la lista predeterminada; el segmento,
 * la lista, el cupo, el plazo y los bloqueos son decisiones de cartera y quedan en la bitácora.
 */
@Injectable()
export class AdministrarClientes {
  constructor(
    @Inject(CLIENTES) private readonly repo: ClientesRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  private hoy(): string {
    return fechaLocal(this.reloj.ahora(), this.entorno.ZONA_HORARIA);
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, ref: { id: string; identificacion?: string }, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown> | null) {
    return this.auditoria.registrar({
      modulo: 'VENTAS',
      accion,
      entidad: 'cliente',
      entidadId: ref.id,
      documento: ref.identificacion ?? null,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }

  /** Cliente que la sesión puede modificar (ficha, obras y autorizados). */
  private async editable(s: SesionUsuario, id: string): AsyncResult<ClienteRef, DomainError> {
    const ref = await this.repo.referencia(id);
    if (!ref) return err(NO_EXISTE);
    return permisosSobreCliente(s, ref).editarFicha ? ok(ref) : err(SIN_PERMISO_FICHA);
  }

  private async validarCondiciones(c: CondicionesClienteValidadas): AsyncResult<void, DomainError> {
    if (!(await this.repo.listaActiva(c.listaPrecioId))) {
      return err(domainError('VALIDACION', 'La lista de precios no existe o está inactiva', { campo: 'listaPrecioId' }));
    }
    if (c.vendedorId && !(await this.repo.esVendedorActivo(c.vendedorId))) {
      return err(domainError('VALIDACION', 'El vendedor no existe, está inactivo o no tiene permiso para vender', { campo: 'vendedorId' }));
    }
    return ok(undefined);
  }

  async opciones(s: SesionUsuario): Promise<OpcionesClientes> {
    return { ...(await this.repo.opciones()), fijaCondiciones: fijaCondiciones(s) };
  }

  async crear(s: SesionUsuario, d: NuevoClienteValidado, ip: string): AsyncResult<IdClienteCreado, DomainError> {
    // El NIT extranjero no tiene DV colombiano: se valida como documento alfanumérico
    const id = normalizarIdentificacion(d.tipoIdentificacion === 'NIT_EXTRANJERO' ? 'PASAPORTE' : d.tipoIdentificacion, d.numeroIdentificacion, d.dv);
    if (!id.ok) return id;
    const existente = await this.repo.terceroPorIdentificacion(d.tipoIdentificacion, id.value.numero);
    if (existente?.clienteId) {
      return err(domainError('DUPLICADO', `${existente.razonSocial} ya está registrado como cliente`, { clienteId: existente.clienteId }));
    }

    let condiciones = d.condiciones;
    if (condiciones && !fijaCondiciones(s)) {
      return err(domainError('PROHIBIDO', 'Su rol no fija segmento, lista ni crédito: cree el cliente de contado y cartera asignará sus condiciones'));
    }
    if (!condiciones) {
      const lista = listaParaSegmento('MOSTRADOR', (await this.repo.opciones()).listas.filter((l) => l.predeterminada));
      if (!lista) return err(domainError('VALIDACION', 'No hay lista de precios predeterminada'));
      condiciones = { segmento: 'MOSTRADOR', listaPrecioId: lista.id, cupoCredito: '0', plazoDias: 0, diasGracia: 0, vendedorId: null };
    }
    const v = await this.validarCondiciones(condiciones);
    if (!v.ok) return v;

    const { tipoIdentificacion, dv: _dv, numeroIdentificacion: _n, condiciones: _c, ...contacto } = d;
    const tercero = { tipoIdentificacion, numeroIdentificacion: id.value.numero, dv: id.value.dv, ...contacto };
    const r = await this.repo.crear({ terceroId: existente?.id ?? null, tercero, condiciones, creadoPorId: s.usuarioId });
    const identificacion = formatoNit(id.value.numero, id.value.dv);
    await this.auditar(s, ip, 'CREAR_CLIENTE', { id: r.id, identificacion }, existente ? { terceroExistente: existente.razonSocial } : null, { ...tercero, ...condiciones });
    return ok({ id: r.id, identificacion });
  }

  async editar(s: SesionUsuario, id: string, d: EdicionClienteValidada, ip: string): AsyncResult<void, DomainError> {
    const ref = await this.editable(s, id);
    if (!ref.ok) return ref;
    if (d.estado === 'INACTIVO' && ref.value.activo) {
      const cartera = await this.repo.cartera(id, this.hoy());
      if (dec(cartera.utilizado).gt(0)) {
        return err(domainError('VALIDACION', `El cliente tiene ${pesos(cartera.utilizado)} pendientes en cartera: no se puede inactivar`, { campo: 'estado' }));
      }
      const custodia = await this.repo.pendienteCustodia(id);
      if (dec(custodia).gt(0)) {
        return err(domainError('VALIDACION', 'El cliente tiene material facturado pendiente por retirar (custodia): no se puede inactivar', { campo: 'estado' }));
      }
    }
    const anterior = await this.repo.actualizarContacto(id, d);
    if (!anterior) return err(NO_EXISTE);
    await this.auditar(s, ip, 'EDITAR_CLIENTE', ref.value, anterior, { ...d });
    return ok(undefined);
  }

  async condiciones(s: SesionUsuario, id: string, c: CondicionesClienteValidadas, ip: string): AsyncResult<void, DomainError> {
    const ref = await this.repo.referencia(id);
    if (!ref) return err(NO_EXISTE);
    if (!permisosSobreCliente(s, ref).editarCondiciones) return err(domainError('PROHIBIDO', 'Las condiciones comerciales las fija cartera'));
    const v = await this.validarCondiciones(c);
    if (!v.ok) return v;
    await this.repo.actualizarCondiciones(id, c);
    await this.auditar(
      s,
      ip,
      'CONDICIONES_CLIENTE',
      ref,
      { segmento: ref.segmento, listaPrecioId: ref.listaPrecioId, cupoCredito: ref.cupo, plazoDias: ref.plazoDias, diasGracia: ref.diasGracia, vendedorId: ref.vendedorId },
      { ...c },
    );
    return ok(undefined);
  }

  async bloquear(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<void, DomainError> {
    const ref = await this.repo.referencia(id);
    if (!ref) return err(NO_EXISTE);
    if (!permisosSobreCliente(s, ref).bloquear) return err(domainError('PROHIBIDO', 'El bloqueo de crédito lo decide cartera'));
    if (ref.bloqueoMotivo !== null) return err(domainError('VALIDACION', 'El crédito del cliente ya está bloqueado'));
    await this.repo.bloquear(id, motivo, s.usuarioId);
    await this.auditar(s, ip, 'BLOQUEAR_CREDITO', ref, null, { motivo });
    return ok(undefined);
  }

  async desbloquear(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<void, DomainError> {
    const ref = await this.repo.referencia(id);
    if (!ref) return err(NO_EXISTE);
    if (!permisosSobreCliente(s, ref).desbloquear) return err(domainError('PROHIBIDO', 'Levantar un bloqueo de crédito requiere aprobación de cartera'));
    if (ref.bloqueoMotivo === null) return err(domainError('VALIDACION', 'El crédito del cliente no está bloqueado'));
    await this.repo.desbloquear(id);
    await this.auditar(s, ip, 'DESBLOQUEAR_CREDITO', ref, { motivo: ref.bloqueoMotivo }, { motivo });
    return ok(undefined);
  }

  async listar(f: FiltroClientesValidado): Promise<ListaClientes> {
    const limite = Math.min(f.limite, LIMITE);
    const filas = await this.repo.listar(f, this.hoy(), limite + 1);
    return { elementos: filas.slice(0, limite).map(resumen), hayMas: filas.length > limite };
  }

  async detalle(s: SesionUsuario, id: string): AsyncResult<ClienteDetalle, DomainError> {
    const hoy = this.hoy();
    const c = await this.repo.detalle(id, hoy);
    if (!c) return err(NO_EXISTE);
    const cartera = veCartera(s) ? await this.repo.cuentasAbiertas(id, hoy) : undefined;
    return ok({
      ...resumen(c),
      direccion: c.direccion,
      regimen: c.regimen,
      responsabilidadesFiscales: [...c.responsabilidadesFiscales],
      diasGracia: c.diasGracia,
      vendedor: c.vendedor,
      creadoPor: c.creadoPor,
      creadoEn: c.creadoEn,
      esProveedor: c.esProveedor,
      bloqueo: c.bloqueo,
      credito: creditoDe(c),
      obras: [...c.obras],
      autorizados: [...c.autorizados],
      ...(cartera ? { cartera } : {}),
      permisos: permisosSobreCliente(s, { vendedorId: c.vendedor?.id ?? null, creadoPorId: c.creadoPorId }),
    });
  }

  // — Obras y direcciones de entrega —

  async crearObra(s: SesionUsuario, clienteId: string, d: NuevaObraValidada, ip: string): AsyncResult<{ id: string }, DomainError> {
    const ref = await this.editable(s, clienteId);
    if (!ref.ok) return ref;
    if (d.zonaId && !(await this.repo.existeZona(d.zonaId))) return err(domainError('VALIDACION', 'La zona de despacho no existe', { campo: 'zonaId' }));
    const r = await this.repo.crearObra(clienteId, d);
    if (r.ok) await this.auditar(s, ip, 'CREAR_OBRA_CLIENTE', ref.value, null, { obraId: r.value.id, ...d });
    return r;
  }

  async editarObra(s: SesionUsuario, clienteId: string, obraId: string, d: EdicionObraValidada, ip: string): AsyncResult<void, DomainError> {
    const ref = await this.editable(s, clienteId);
    if (!ref.ok) return ref;
    if (d.zonaId && !(await this.repo.existeZona(d.zonaId))) return err(domainError('VALIDACION', 'La zona de despacho no existe', { campo: 'zonaId' }));
    const r = await this.repo.editarObra(clienteId, obraId, d);
    if (!r.ok) return r;
    if (!r.value) return err(domainError('NO_ENCONTRADO', 'La obra no existe'));
    await this.auditar(s, ip, 'EDITAR_OBRA_CLIENTE', ref.value, { ...r.value }, { obraId, ...d });
    return ok(undefined);
  }

  // — Personas autorizadas para retirar material —

  async crearAutorizado(s: SesionUsuario, clienteId: string, d: NuevoAutorizadoValidado, ip: string): AsyncResult<{ id: string }, DomainError> {
    const ref = await this.editable(s, clienteId);
    if (!ref.ok) return ref;
    const r = await this.repo.crearAutorizado(clienteId, d);
    if (!r.ok) return r;
    await this.auditar(s, ip, r.value.reactivado ? 'REACTIVAR_AUTORIZADO_CLIENTE' : 'CREAR_AUTORIZADO_CLIENTE', ref.value, null, { autorizadoId: r.value.id, ...d });
    return ok({ id: r.value.id });
  }

  async editarAutorizado(s: SesionUsuario, clienteId: string, id: string, d: EdicionAutorizadoValidado, ip: string): AsyncResult<void, DomainError> {
    const ref = await this.editable(s, clienteId);
    if (!ref.ok) return ref;
    const r = await this.repo.editarAutorizado(clienteId, id, d);
    if (!r.ok) return r;
    if (!r.value) return err(domainError('NO_ENCONTRADO', 'La persona autorizada no existe'));
    await this.auditar(s, ip, 'EDITAR_AUTORIZADO_CLIENTE', ref.value, { ...r.value }, { autorizadoId: id, ...d });
    return ok(undefined);
  }
}