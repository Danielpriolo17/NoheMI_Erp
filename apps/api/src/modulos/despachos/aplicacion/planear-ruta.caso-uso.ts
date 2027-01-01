import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  CambioRutaValidado, FiltroPendientesValidado, FiltroRutasValidado, ListaRutas, ManifiestoRuta, NuevaRutaValidada, PendientesDespacho, RutaDetalle,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { QR_SALIDA, type GeneradorQrSalida } from '../../entregas/aplicacion/validar-porteria.caso-uso';
import { codigoSalida } from '../../entregas/dominio/entregas';
import { fechaLocal } from '../../fiscal/dominio/numeracion';
import { type SesionUsuario, tienePermiso } from '../../identidad/dominio/sesion';
import { cambioEntregas, permisosRuta, sumarCarga, validarCapacidad, validarFechaRuta, veTodasLasRutas } from '../dominio/despachos';
import { type AlcanceDespachos, DESPACHOS, type DespachosRepositorio, type RutaBruta } from './puertos';

const NO_EXISTE = domainError('NO_ENCONTRADO', 'La ruta no existe');

/**
 * RF-16 · Planilla de reparto: agrupa los domicilios alistados por zona y capacidad del vehículo,
 * asigna conductor, confirma el cargue (manifiesto con el QR de cada entrega para portería) y
 * permite devolverla a planeación o anularla mientras nada haya salido.
 */
@Injectable()
export class PlanearRutas {
  private readonly log = new Logger(PlanearRutas.name);

  constructor(
    @Inject(DESPACHOS) private readonly repo: DespachosRepositorio,
    @Inject(QR_SALIDA) private readonly qr: GeneradorQrSalida,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  private planea = (s: SesionUsuario) => tienePermiso(s, 'despachos:crear');
  private sedes = (s: SesionUsuario) => (s.sucursales.length ? s.sucursales : null);
  private alcance = (s: SesionUsuario): AlcanceDespachos => ({
    sucursales: this.sedes(s),
    conductorId: veTodasLasRutas(this.planea(s), s.permisos['despachos:leer']) ? null : s.usuarioId,
  });
  private codigo = (salidaId: string, numero: string) => codigoSalida(this.entorno.CLAVE_CIFRADO_SECRETOS, salidaId, numero);

  private async visible(s: SesionUsuario, id: string): AsyncResult<RutaBruta, DomainError> {
    const r = await this.repo.ruta(id);
    const a = this.alcance(s);
    if (!r || (a.sucursales && !a.sucursales.includes(r.sucursal.id)) || (a.conductorId && r.conductorId !== a.conductorId)) return err(NO_EXISTE);
    return ok(r);
  }

  private vista(s: SesionUsuario, { conductorId: _c, ...r }: RutaBruta): RutaDetalle {
    return { ...r, permisos: permisosRuta(r, this.planea(s)) };
  }

  async pendientes(s: SesionUsuario, f: FiltroPendientesValidado): Promise<PendientesDespacho> {
    // Domicilios que quedaron alistados antes de existir las rutas
    const creadas = await this.repo.regularizarDomicilios(this.codigo).catch((e: Error) => {
      this.log.warn(`No se regularizaron domicilios alistados: ${e.message}`);
      return 0;
    });
    if (creadas) this.log.log(`Se crearon ${creadas} órdenes de salida de domicilios ya alistados`);
    return this.repo.pendientes(f, this.sedes(s));
  }

  listar(s: SesionUsuario, f: FiltroRutasValidado): Promise<ListaRutas> {
    return this.repo.listarRutas(f, this.alcance(s));
  }

  async detalle(s: SesionUsuario, id: string): AsyncResult<RutaDetalle, DomainError> {
    const r = await this.visible(s, id);
    return r.ok ? ok(this.vista(s, r.value)) : r;
  }

  /** Planilla y manifiesto imprimibles: el QR de cada entrega solo mientras la ruta está en cargue. */
  async manifiesto(s: SesionUsuario, id: string): AsyncResult<ManifiestoRuta, DomainError> {
    const r = await this.visible(s, id);
    if (!r.ok) return r;
    const enCargue = r.value.estado === 'EN_CARGUE';
    const codigos = enCargue
      ? await Promise.all(
          r.value.entregasDetalle
            .filter((e) => !e.porteria)
            .map(async (e) => {
              const codigo = this.codigo(e.salidaId, e.numero);
              return { salidaId: e.salidaId, codigo, qr: await this.qr.generar(codigo) };
            }),
        )
      : [];
    return ok({ ...this.vista(s, r.value), codigos, carga: await this.repo.cargaConsolidada(id) });
  }

  /** Vehículo, conductor, fecha, sede y entregas libres que caben: lo común a crear y cambiar. */
  private async validarPlan(
    s: SesionUsuario,
    d: { sucursalId: string; fecha: string; vehiculoId: string; conductorId: string; salidaIds: readonly string[] },
    rutaId: string | null,
  ): AsyncResult<true, DomainError> {
    if (s.sucursales.length > 0 && !s.sucursales.includes(d.sucursalId)) return err(domainError('PROHIBIDO', 'No opera en esa sede', { campo: 'sucursalId' }));
    const fecha = validarFechaRuta(d.fecha, fechaLocal(this.reloj.ahora(), this.entorno.ZONA_HORARIA));
    if (!fecha.ok) return fecha;
    const vehiculo = await this.repo.vehiculo(d.vehiculoId);
    if (!vehiculo || vehiculo.estado !== 'ACTIVO') return err(domainError('VALIDACION', 'Elija un vehículo activo', { campo: 'vehiculoId' }));
    const conductor = await this.repo.conductor(d.conductorId);
    if (!conductor) return err(domainError('VALIDACION', 'Elija un conductor activo con rol de conductor', { campo: 'conductorId' }));
    const ids = [...new Set(d.salidaIds)];
    const entregas = await this.repo.entregas(ids);
    const faltan = ids.filter((x) => !entregas.some((e) => e.id === x));
    if (faltan.length) return err(domainError('VALIDACION', 'Alguna entrega no existe o no es un domicilio', { campo: 'salidaIds' }));
    const ajena = entregas.find((e) => e.sucursalId !== d.sucursalId);
    if (ajena) return err(domainError('VALIDACION', `La entrega ${ajena.numero} es de otra sede`, { campo: 'salidaIds' }));
    const ocupada = entregas.find((e) => !e.disponible || (e.rutaId !== null && e.rutaId !== rutaId));
    if (ocupada) return err(domainError('TRANSICION_INVALIDA', `La entrega ${ocupada.numero} ya no está disponible: otra ruta la tomó o ya salió`));
    return validarCapacidad(sumarCarga(entregas), { placa: vehiculo.placa, capacidadKg: vehiculo.capacidadKg, capacidadM3: vehiculo.capacidadM3 });
  }

  async crear(s: SesionUsuario, d: NuevaRutaValidada, ip: string): AsyncResult<RutaDetalle, DomainError> {
    const v = await this.validarPlan(s, d, null);
    if (!v.ok) return v;
    const r = await this.repo.crearRuta(d, s.usuarioId);
    if (!r.ok) return r;
    await this.auditar(s, ip, 'CREAR_RUTA', r.value.id, r.value.numero, null, { fecha: d.fecha, vehiculoId: d.vehiculoId, conductorId: d.conductorId, entregas: d.salidaIds.length });
    return this.detalle(s, r.value.id);
  }

  async cambiar(s: SesionUsuario, id: string, d: CambioRutaValidado, ip: string): AsyncResult<RutaDetalle, DomainError> {
    const actual = await this.visible(s, id);
    if (!actual.ok) return actual;
    if (!permisosRuta(actual.value, this.planea(s)).editar) return err(domainError('TRANSICION_INVALIDA', `La ruta ${actual.value.numero} ya no está planeada: devuélvala a planeación para cambiarla`));
    const v = await this.validarPlan(s, { ...d, sucursalId: actual.value.sucursal.id }, id);
    if (!v.ok) return v;
    const r = await this.repo.cambiarRuta(id, d);
    if (!r.ok) return r;
    const cambio = cambioEntregas(actual.value.entregasDetalle.map((e) => e.salidaId), d.salidaIds);
    await this.auditar(s, ip, 'EDITAR_RUTA', id, actual.value.numero, {
      fecha: actual.value.fecha, vehiculo: actual.value.vehiculo.placa, conductor: actual.value.conductor.nombre, entregas: actual.value.entregas,
    }, { fecha: d.fecha, vehiculoId: d.vehiculoId, conductorId: d.conductorId, salen: cambio.salen.length, entran: cambio.entran.length });
    return this.detalle(s, id);
  }

  /** PLANEADA → EN_CARGUE: el vehículo y el conductor quedan ocupados y se imprime el manifiesto. */
  async confirmarCargue(s: SesionUsuario, id: string, ip: string): AsyncResult<RutaDetalle, DomainError> {
    const r = await this.visible(s, id);
    if (!r.ok) return r;
    if (!permisosRuta(r.value, this.planea(s)).cargar) return err(domainError('TRANSICION_INVALIDA', `La ruta ${r.value.numero} no se puede cargar (${r.value.estado.toLowerCase().replace('_', ' ')})`));
    const ocupado = await this.repo.ocupacion(r.value.vehiculo.id, r.value.conductorId, id);
    if (ocupado.vehiculo) return err(domainError('TRANSICION_INVALIDA', `El vehículo ${r.value.vehiculo.placa} está en la ruta ${ocupado.vehiculo}`));
    if (ocupado.conductor) return err(domainError('TRANSICION_INVALIDA', `${r.value.conductor.nombre} está en la ruta ${ocupado.conductor}`));
    const c = await this.repo.cambiarEstado(id, 'PLANEADA', 'EN_CARGUE', s.usuarioId, this.reloj.ahora());
    if (!c.ok) return c;
    await this.auditar(s, ip, 'CARGUE_RUTA', id, r.value.numero, { estado: 'PLANEADA' }, { estado: 'EN_CARGUE', pesoKg: r.value.pesoKg, volumenM3: r.value.volumenM3 });
    return this.detalle(s, id);
  }

  /** EN_CARGUE → PLANEADA mientras nada haya pasado portería (los QR impresos dejan de servir). */
  async volverAPlanear(s: SesionUsuario, id: string, ip: string): AsyncResult<RutaDetalle, DomainError> {
    const r = await this.visible(s, id);
    if (!r.ok) return r;
    if (!permisosRuta(r.value, this.planea(s)).volverAPlanear) return err(domainError('TRANSICION_INVALIDA', `La ruta ${r.value.numero} no se puede devolver a planeación`));
    const c = await this.repo.cambiarEstado(id, 'EN_CARGUE', 'PLANEADA', s.usuarioId, this.reloj.ahora());
    if (!c.ok) return c;
    await this.auditar(s, ip, 'REPLANEAR_RUTA', id, r.value.numero, { estado: 'EN_CARGUE' }, { estado: 'PLANEADA' });
    return this.detalle(s, id);
  }

  /** Anula la planilla y libera sus entregas para otra ruta. */
  async anular(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<RutaDetalle, DomainError> {
    const r = await this.visible(s, id);
    if (!r.ok) return r;
    if (!permisosRuta(r.value, this.planea(s)).anular) return err(domainError('TRANSICION_INVALIDA', `La ruta ${r.value.numero} ya salió o está cerrada: no se puede anular`));
    const a = await this.repo.anularRuta(id, motivo, s.usuarioId, this.reloj.ahora());
    if (!a.ok) return a;
    await this.auditar(s, ip, 'ANULAR_RUTA', id, r.value.numero, { estado: r.value.estado, entregas: r.value.entregas }, { estado: 'ANULADA', motivo, liberadas: a.value.liberadas });
    return this.detalle(s, id);
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, id: string, numero: string, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown>) {
    return this.auditoria.registrar({
      modulo: 'DESPACHOS',
      accion,
      entidad: 'ruta',
      entidadId: id,
      documento: numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }
}