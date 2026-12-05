'use client';

import { useState } from 'react';
import { AlertTriangle, Barcode, Monitor, Plus, Printer, RefreshCw, Scale, Vault } from 'lucide-react';
import { ListaSucursales, ListaTerminales, TIPOS_TERMINAL, type Terminal } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Casilla, IconButton, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { FormTerminal } from '@/components/terminales/FormTerminal';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPesos } from '@/lib/formato';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';

function Perifericos({ t }: { t: Terminal }) {
  const p = t.perifericos;
  const items = [
    p.impresoraTirillas && { icono: Printer, texto: `${p.impresoraTirillas} · ${p.anchoTirillaMm} mm` },
    p.impresoraDocumentos && { icono: Printer, texto: p.impresoraDocumentos },
    p.cajonMonedero && { icono: Vault, texto: 'Cajón monedero' },
    p.lectorCodigoBarras && { icono: Barcode, texto: 'Lector de códigos' },
    p.bascula && { icono: Scale, texto: `Báscula ${p.bascula.puerto} · ${p.bascula.baudios}` },
  ].filter((x): x is { icono: typeof Printer; texto: string } => Boolean(x));
  if (items.length === 0) return <span className="text-nh-muted">—</span>;
  return (
    <ul className="space-y-0.5">
      {items.map((i) => (
        <li key={i.texto} className="flex items-center gap-1.5">
          <i.icono size={12} className="shrink-0 text-nh-muted" aria-hidden />
          <span className="truncate">{i.texto}</span>
        </li>
      ))}
    </ul>
  );
}

/** RF-04 · Configuración centralizada de cajas y estaciones. */
export function PanelTerminales() {
  const { tienePermiso } = useSesion();
  const terminales = useRecurso('/terminales', ListaTerminales);
  const sucursales = useRecurso('/sucursales', ListaSucursales);
  const [editando, setEditando] = useState<Terminal | 'nueva' | null>(null);
  const [verInactivas, setVerInactivas] = useState(false);
  const lista = (terminales.datos?.elementos ?? []).filter((t) => verInactivas || t.estado === 'ACTIVO');
  const puedeCrear = tienePermiso('seguridad:crear');
  const puedeEditar = tienePermiso('seguridad:editar');

  const terminar = () => {
    setEditando(null);
    void terminales.recargar();
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Seguridad y Parámetros', href: '/seguridad' }, { titulo: 'Terminales y cajas' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Terminales y cajas</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Estaciones POS, vendedores, colectores y portería con sus periféricos (RF-04).</p>
        </div>
        <Casilla etiqueta="Mostrar inactivas" checked={verInactivas} onChange={(e) => setVerInactivas(e.target.checked)} className="mb-1.5" />
        <IconButton etiqueta="Actualizar" onClick={() => void terminales.recargar()} disabled={terminales.cargando} className="text-nh-text hover:bg-white/5">
          <RefreshCw size={16} className={terminales.cargando ? 'animate-spin' : undefined} />
        </IconButton>
      </header>

      {(terminales.error ?? sucursales.error) && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{terminales.error ?? sucursales.error}</Alerta>}

      <Card
        icono={<Monitor size={20} strokeWidth={1.75} />}
        titulo="Estaciones registradas"
        descripcion="El código de la terminal es el que se escribe al iniciar sesión en cada equipo."
        extra={
          puedeCrear && (
            <Boton variante="secundario" icono={<Plus size={15} />} onClick={() => setEditando('nueva')} disabled={!sucursales.datos}>
              Nueva terminal
            </Boton>
          )
        }
      >
        {terminales.datos && lista.length === 0 && (
          <p className="py-6 text-center text-[13px] text-nh-muted">No hay terminales {verInactivas ? 'registradas' : 'activas'}.</p>
        )}
        {lista.length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-1000px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Terminal</th>
                  <th scope="col" className={th}>Sucursal y bodega</th>
                  <th scope="col" className={th}>Tope efectivo</th>
                  <th scope="col" className={th}>Inactividad</th>
                  <th scope="col" className={th}>Periféricos</th>
                  <th scope="col" className={th}>Numeración</th>
                  <th scope="col" className={th}>Estado</th>
                  {puedeEditar && <th scope="col" className={th}><span className="sr-only">Acciones</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {lista.map((t) => (
                  <tr key={t.id} className={cn('text-nh-text', t.estado === 'INACTIVO' && 'opacity-50')}>
                    <td className={td}>
                      <p className="font-mono font-semibold text-nh-strong">{t.codigo}</p>
                      <p>{t.nombre}</p>
                      <p className="text-[11px] text-nh-muted">{TIPOS_TERMINAL[t.tipo]}</p>
                    </td>
                    <td className={td}>
                      <p>{t.sucursal.nombre}</p>
                      <p className="text-[11px] text-nh-muted">{t.bodegaDescarga ? `${t.bodegaDescarga.codigo} · ${t.bodegaDescarga.nombre}` : 'Sin bodega'}</p>
                    </td>
                    <td className={cn(td, 'whitespace-nowrap font-mono')}>{t.topeEfectivo ? formatoPesos(t.topeEfectivo) : '—'}</td>
                    <td className={cn(td, 'whitespace-nowrap font-mono')}>{t.inactividadMinutos} min</td>
                    <td className={cn(td, 'max-w-220px')}>
                      <Perifericos t={t} />
                    </td>
                    <td className={td}>
                      <div className="flex max-w-200px flex-wrap gap-1">
                        {t.consecutivos.length === 0 && <span className="text-nh-muted">—</span>}
                        {t.consecutivos.map((c) => (
                          <Badge key={c.id} tono="neutro">
                            {c.prefijo}
                          </Badge>
                        ))}
                      </div>
                      {t.advertencias.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5 text-[11px] text-nh-warning">
                          {t.advertencias.map((a) => (
                            <li key={a} className="flex gap-1">
                              <AlertTriangle size={11} className="mt-0.5 shrink-0" aria-hidden />
                              {a}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className={td}>
                      <Badge tono={t.estado === 'ACTIVO' ? 'exito' : 'neutro'}>{t.estado === 'ACTIVO' ? 'Activa' : 'Inactiva'}</Badge>
                    </td>
                    {puedeEditar && (
                      <td className={cn(td, 'text-right')}>
                        <Boton variante="fantasma" className="h-7 px-2 text-[12px]" onClick={() => setEditando(t)} disabled={!sucursales.datos}>
                          Editar
                        </Boton>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editando && sucursales.datos && (
        <FormTerminal
          terminal={editando === 'nueva' ? null : editando}
          sucursales={sucursales.datos.elementos}
          onGuardada={terminar}
          onCancelar={() => setEditando(null)}
        />
      )}
    </div>
  );
}