'use client';

import { useState } from 'react';
import { AlertTriangle, MapPinned, Plus, Truck } from 'lucide-react';
import { ListaVehiculos, ListaZonas, type OpcionesDespacho, type Vehiculo, Vehiculo as EsquemaVehiculo, type Zona, Zona as EsquemaZona } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Campo, Card, Casilla, Dialogo, Selector, cn } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { decimalParaEditar, normalizarDecimal } from '@/lib/catalogo';
import { formatoKg, formatoM3 } from '@/lib/despachos';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';

/** RF-16 · Vehículos con su capacidad (toneladas y m³) y zonas de reparto con su tarifa de flete. */
export function MaestrosFlota({ opciones, onCambio }: { opciones: OpcionesDespacho; onCambio: () => void }) {
  const vehiculos = useRecurso('/despachos/vehiculos', ListaVehiculos);
  const zonas = useRecurso('/despachos/zonas', ListaZonas);
  const [verInactivos, setVerInactivos] = useState(false);
  const [vehiculo, setVehiculo] = useState<Vehiculo | 'nuevo' | null>(null);
  const [zona, setZona] = useState<Zona | 'nueva' | null>(null);
  const filtrar = <T extends { estado: string }>(l: readonly T[] | null) => (l ?? []).filter((x) => verInactivos || x.estado === 'ACTIVO');
  const guardado = () => {
    setVehiculo(null);
    setZona(null);
    void vehiculos.recargar();
    void zonas.recargar();
    onCambio();
  };

  return (
    <div className="space-y-4">
      <Casilla etiqueta="Mostrar inactivos" checked={verInactivos} onChange={(e) => setVerInactivos(e.target.checked)} />
      <Card
        icono={<Truck size={20} strokeWidth={1.75} />}
        titulo="Vehículos"
        descripcion="Propios o de transportadores. La planilla nunca supera su capacidad en peso ni en volumen."
        extra={
          <Boton variante="secundario" icono={<Plus size={14} />} onClick={() => setVehiculo('nuevo')}>
            Nuevo vehículo
          </Boton>
        }
      >
        {vehiculos.error && <Alerta tono="peligro">{vehiculos.error}</Alerta>}
        {vehiculos.datos && filtrar(vehiculos.datos).length === 0 && <p className="py-6 text-center text-[13px] text-nh-muted">Registre el primer vehículo para planear rutas.</p>}
        {filtrar(vehiculos.datos).length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-720px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Placa</th>
                  <th scope="col" className={th}>Tipo</th>
                  <th scope="col" className={cn(th, 'text-right')}>Capacidad</th>
                  <th scope="col" className={th}>Ocupado en</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filtrar(vehiculos.datos).map((v) => (
                  <tr key={v.id} onClick={() => setVehiculo(v)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                    <td className={td}>
                      <span className="font-mono font-semibold text-nh-strong">{v.placa}</span>
                      <span className="block text-[11px] text-nh-muted">{v.descripcion ?? '—'}</span>
                    </td>
                    <td className={td}>{v.tipo === 'TERCERO' ? `Tercero · ${v.transportador?.razonSocial ?? ''}` : 'Propio'}</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                      {formatoKg(v.capacidadKg)}
                      <span className="block text-[11px] text-nh-muted">{formatoM3(v.capacidadM3)}</span>
                    </td>
                    <td className={cn(td, 'font-mono')}>{v.enUso ?? <span className="text-nh-muted">—</span>}</td>
                    <td className={td}>
                      <Badge tono={v.estado === 'ACTIVO' ? 'exito' : 'neutro'}>{v.estado === 'ACTIVO' ? 'Activo' : 'Inactivo'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        icono={<MapPinned size={20} strokeWidth={1.75} />}
        titulo="Zonas de reparto"
        descripcion="Agrupan las obras para planear rutas. La tarifa es el costo de un viaje a la zona."
        extra={
          <Boton variante="secundario" icono={<Plus size={14} />} onClick={() => setZona('nueva')}>
            Nueva zona
          </Boton>
        }
      >
        {zonas.error && <Alerta tono="peligro">{zonas.error}</Alerta>}
        {zonas.datos && filtrar(zonas.datos).length === 0 && <p className="py-6 text-center text-[13px] text-nh-muted">Aún no hay zonas. Las obras se pueden asignar a una zona desde la ficha del cliente.</p>}
        {filtrar(zonas.datos).length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-600px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Zona</th>
                  <th scope="col" className={th}>Sede</th>
                  <th scope="col" className={cn(th, 'text-right')}>Tarifa por viaje</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filtrar(zonas.datos).map((z) => (
                  <tr key={z.id} onClick={() => setZona(z)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                    <td className={td}>
                      <span className="font-medium text-nh-strong">{z.nombre}</span>
                      <span className="block font-mono text-[11px] text-nh-muted">{z.codigo}</span>
                    </td>
                    <td className={td}>{z.sucursal.nombre}</td>
                    <td className={cn(td, 'text-right font-mono')}>{formatoPesos(z.tarifaFleteBase)}</td>
                    <td className={td}>
                      <Badge tono={z.estado === 'ACTIVO' ? 'exito' : 'neutro'}>{z.estado === 'ACTIVO' ? 'Activa' : 'Inactiva'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {vehiculo && <DialogoVehiculo vehiculo={vehiculo === 'nuevo' ? null : vehiculo} opciones={opciones} onCerrar={() => setVehiculo(null)} onGuardado={guardado} />}
      {zona && <DialogoZona zona={zona === 'nueva' ? null : zona} opciones={opciones} onCerrar={() => setZona(null)} onGuardado={guardado} />}
    </div>
  );
}

function DialogoVehiculo({ vehiculo, opciones, onCerrar, onGuardado }: { vehiculo: Vehiculo | null; opciones: OpcionesDespacho; onCerrar: () => void; onGuardado: () => void }) {
  const [f, setF] = useState({
    placa: vehiculo?.placa ?? '',
    descripcion: vehiculo?.descripcion ?? '',
    tipo: vehiculo?.tipo ?? 'PROPIO',
    transportadorId: vehiculo?.transportador?.id ?? '',
    capacidadKg: vehiculo ? decimalParaEditar(String(Number(vehiculo.capacidadKg))) : '',
    capacidadM3: vehiculo ? decimalParaEditar(String(Number(vehiculo.capacidadM3))) : '',
    activo: vehiculo ? vehiculo.estado === 'ACTIVO' : true,
  });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState(false);
  const cambiar = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const guardar = async () => {
    setEnCurso(true);
    setError(null);
    try {
      await api(vehiculo ? `/despachos/vehiculos/${vehiculo.id}` : '/despachos/vehiculos', {
        metodo: vehiculo ? 'PUT' : 'POST',
        cuerpo: {
          placa: f.placa,
          descripcion: f.descripcion,
          tipo: f.tipo,
          transportadorId: f.tipo === 'TERCERO' && f.transportadorId ? f.transportadorId : null,
          capacidadKg: normalizarDecimal(f.capacidadKg),
          capacidadM3: normalizarDecimal(f.capacidadM3),
          estado: f.activo ? 'ACTIVO' : 'INACTIVO',
        },
        esquema: EsquemaVehiculo,
      });
      onGuardado();
    } catch (e) {
      const er = erroresDeApi(e);
      setErrores(er.campos);
      setError(er.general);
    } finally {
      setEnCurso(false);
    }
  };

  return (
    <Dialogo
      icono={<Truck size={18} />}
      titulo={vehiculo ? `Vehículo ${vehiculo.placa}` : 'Nuevo vehículo'}
      onCerrar={onCerrar}
      bloqueado={enCurso}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enCurso}>
            Cancelar
          </Boton>
          <Boton cargando={enCurso} onClick={() => void guardar()}>
            Guardar
          </Boton>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Placa" data-autofocus placeholder="ABC123" value={f.placa} error={errores.placa} onChange={(e) => cambiar('placa', e.target.value.toUpperCase())} />
          <Campo etiqueta="Descripción" placeholder="NHR 1,5 t, furgón" value={f.descripcion} error={errores.descripcion} onChange={(e) => cambiar('descripcion', e.target.value)} />
          <Selector
            etiqueta="Tipo"
            opciones={[
              { valor: 'PROPIO', etiqueta: 'Propio' },
              { valor: 'TERCERO', etiqueta: 'Tercerizado' },
            ]}
            value={f.tipo}
            onChange={(e) => cambiar('tipo', e.target.value)}
          />
          {f.tipo === 'TERCERO' && (
            <Selector
              etiqueta="Transportador"
              vacia="Elija el proveedor"
              opciones={opciones.transportadores.map((t) => ({ valor: t.id, etiqueta: `${t.razonSocial} · ${t.identificacion}` }))}
              value={f.transportadorId}
              error={errores.transportadorId}
              onChange={(e) => cambiar('transportadorId', e.target.value)}
            />
          )}
          <Campo etiqueta="Capacidad (kg)" inputMode="decimal" placeholder="1500" value={f.capacidadKg} error={errores.capacidadKg} onChange={(e) => cambiar('capacidadKg', e.target.value)} />
          <Campo etiqueta="Capacidad (m³)" inputMode="decimal" placeholder="10,5" value={f.capacidadM3} error={errores.capacidadM3} onChange={(e) => cambiar('capacidadM3', e.target.value)} />
        </div>
        {vehiculo && <Casilla etiqueta="Activo" descripcion="Un vehículo inactivo no se ofrece al planear rutas." checked={f.activo} onChange={(e) => cambiar('activo', e.target.checked)} />}
      </div>
    </Dialogo>
  );
}

function DialogoZona({ zona, opciones, onCerrar, onGuardado }: { zona: Zona | null; opciones: OpcionesDespacho; onCerrar: () => void; onGuardado: () => void }) {
  const [f, setF] = useState({
    codigo: zona?.codigo ?? '',
    nombre: zona?.nombre ?? '',
    sucursalId: zona?.sucursal.id ?? opciones.sucursales[0]?.id ?? '',
    tarifaFleteBase: zona ? decimalParaEditar(String(Number(zona.tarifaFleteBase))) : '',
    activa: zona ? zona.estado === 'ACTIVO' : true,
  });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState(false);
  const cambiar = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const guardar = async () => {
    setEnCurso(true);
    setError(null);
    try {
      await api(zona ? `/despachos/zonas/${zona.id}` : '/despachos/zonas', {
        metodo: zona ? 'PUT' : 'POST',
        cuerpo: { codigo: f.codigo, nombre: f.nombre, sucursalId: f.sucursalId, tarifaFleteBase: normalizarDecimal(f.tarifaFleteBase), estado: f.activa ? 'ACTIVO' : 'INACTIVO' },
        esquema: EsquemaZona,
      });
      onGuardado();
    } catch (e) {
      const er = erroresDeApi(e);
      setErrores(er.campos);
      setError(er.general);
    } finally {
      setEnCurso(false);
    }
  };

  return (
    <Dialogo
      icono={<MapPinned size={18} />}
      titulo={zona ? `Zona ${zona.nombre}` : 'Nueva zona de reparto'}
      onCerrar={onCerrar}
      bloqueado={enCurso}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enCurso}>
            Cancelar
          </Boton>
          <Boton cargando={enCurso} onClick={() => void guardar()}>
            Guardar
          </Boton>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Código" data-autofocus placeholder="NORTE" value={f.codigo} error={errores.codigo} onChange={(e) => cambiar('codigo', e.target.value.toUpperCase())} />
          <Campo etiqueta="Nombre" placeholder="Norte de la ciudad" value={f.nombre} error={errores.nombre} onChange={(e) => cambiar('nombre', e.target.value)} />
          <Selector etiqueta="Sede" opciones={opciones.sucursales.map((s) => ({ valor: s.id, etiqueta: s.nombre }))} value={f.sucursalId} error={errores.sucursalId} onChange={(e) => cambiar('sucursalId', e.target.value)} />
          <Campo etiqueta="Tarifa de flete por viaje ($)" inputMode="decimal" placeholder="85000" value={f.tarifaFleteBase} error={errores.tarifaFleteBase} onChange={(e) => cambiar('tarifaFleteBase', e.target.value)} />
        </div>
        {zona && <Casilla etiqueta="Activa" descripcion="Una zona inactiva no se ofrece al planear ni al registrar obras." checked={f.activa} onChange={(e) => cambiar('activa', e.target.checked)} />}
      </div>
    </Dialogo>
  );
}