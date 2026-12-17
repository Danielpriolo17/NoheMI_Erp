'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ChevronLeft, ChevronRight, Lock, RefreshCw, Scissors } from 'lucide-react';
import { ControlMermas } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Casilla, IconButton, KpiRow, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { rutaProducto } from '@/lib/catalogo';
import { formatoEntero } from '@/lib/formato';
import { formatoCantidadInv, nombrePeriodo, periodoAnterior, periodoSiguiente } from '@/lib/inventario';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';

/** CB-05 · Merma acumulada del mes por SKU frente al tope de su categoría (auditoría). */
export function PanelMermas() {
  const [periodo, setPeriodo] = useState<number | null>(null);
  const [soloExcedidas, setSoloExcedidas] = useState(false);
  const p = new URLSearchParams({ soloExcedidas: String(soloExcedidas) });
  if (periodo) p.set('periodo', String(periodo));
  const control = useRecurso(`/inventario/mermas?${p.toString()}`, ControlMermas);
  const actual = control.datos?.periodo ?? periodo;
  const filas = control.datos?.elementos ?? [];
  const bloqueados = filas.filter((f) => f.umbralSuperado).length;
  const cerca = filas.filter((f) => !f.umbralSuperado && Number(f.categoria.topeMermaPct) > 0 && Number(f.porcentaje) >= Number(f.categoria.topeMermaPct) * 0.8).length;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Control de mermas' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Control de mermas</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Merma de corte y apertura de empaques del mes sobre las salidas (ventas y mermas), frente al tope de cada categoría (CB-05).</p>
        </div>
        <IconButton etiqueta="Actualizar" onClick={() => void control.recargar()} disabled={control.cargando} className="text-nh-text hover:bg-white/5">
          <RefreshCw size={16} className={control.cargando ? 'animate-spin' : undefined} />
        </IconButton>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1 rounded-md border border-nh-border bg-nh-surface">
          <IconButton etiqueta="Mes anterior" disabled={!actual} onClick={() => actual && setPeriodo(periodoAnterior(actual))} className="text-nh-text hover:bg-white/5">
            <ChevronLeft size={16} />
          </IconButton>
          <span className="min-w-40 text-center text-[13px] font-medium text-nh-strong first-letter:uppercase">{actual ? nombrePeriodo(actual) : '…'}</span>
          <IconButton etiqueta="Mes siguiente" disabled={!actual || periodo === null} onClick={() => actual && setPeriodo(periodoSiguiente(actual))} className="text-nh-text hover:bg-white/5">
            <ChevronRight size={16} />
          </IconButton>
        </div>
        {periodo !== null && (
          <Boton variante="fantasma" onClick={() => setPeriodo(null)}>
            Mes actual
          </Boton>
        )}
        <Casilla etiqueta="Solo SKU bloqueados por exceso" checked={soloExcedidas} onChange={(e) => setSoloExcedidas(e.target.checked)} />
      </div>

      <KpiRow
        items={[
          { etiqueta: 'SKU con merma o ventas', valor: formatoEntero(filas.length) },
          { etiqueta: 'Bloqueados por exceso', valor: formatoEntero(bloqueados) },
          { etiqueta: 'Sobre el 80 % del tope', valor: formatoEntero(cerca) },
        ]}
      />

      {control.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{control.error}</Alerta>}

      <Card icono={<Scissors size={20} strokeWidth={1.75} />} titulo="Merma por SKU" descripcion="Un SKU que intentó superar su tope queda bloqueado para mermas automáticas hasta fin de mes; el resto va por ajuste con aprobación.">
        {control.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">Sin movimientos de merma para este mes.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', control.cargando && 'opacity-70')}>
            <table className="w-full min-w-820px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Producto</th>
                  <th scope="col" className={th}>Categoría</th>
                  <th scope="col" className={cn(th, 'text-right')}>Salidas</th>
                  <th scope="col" className={cn(th, 'text-right')}>Merma</th>
                  <th scope="col" className={cn(th, 'w-56')}>% del tope</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((f) => {
                  const tope = Number(f.categoria.topeMermaPct);
                  const uso = tope > 0 ? Math.min(100, (Number(f.porcentaje) / tope) * 100) : 100;
                  const color = f.umbralSuperado || uso >= 100 ? 'bg-nh-danger' : uso >= 80 ? 'bg-nh-warning' : 'bg-nh-success';
                  return (
                    <tr key={f.producto.id} className="text-nh-text">
                      <td className={cn(td, 'max-w-280px')}>
                        <Link href={rutaProducto(f.producto.id)} className="font-mono font-semibold text-nh-strong hover:underline">
                          {f.producto.sku}
                        </Link>
                        <p className="truncate text-[11px] text-nh-muted">{f.producto.nombre}</p>
                      </td>
                      <td className={td}>{f.categoria.nombre}</td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                        {formatoCantidadInv(f.salidas)} <span className="text-nh-muted">{f.producto.unidadBase}</span>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>{formatoCantidadInv(f.merma)}</td>
                      <td className={td}>
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-nh-border" role="img" aria-label={`${formatoCantidadInv(uso)} % del tope`}>
                            <div className={cn('h-full rounded-full', color)} style={{ width: `${uso}%` }} />
                          </div>
                          <span className="w-24 whitespace-nowrap text-right font-mono text-[11px]">
                            {formatoCantidadInv(f.porcentaje)} % / {formatoCantidadInv(tope)} %
                          </span>
                        </div>
                      </td>
                      <td className={td}>
                        {f.umbralSuperado ? (
                          <Badge tono="peligro">
                            <Lock size={10} aria-hidden /> Bloqueado
                          </Badge>
                        ) : uso >= 80 ? (
                          <Badge tono="alerta">Cerca del tope</Badge>
                        ) : (
                          <Badge tono="exito">Dentro del tope</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}