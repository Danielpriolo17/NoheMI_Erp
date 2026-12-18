'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertOctagon, AlertTriangle, Bell, CheckCircle2, ClipboardCheck, PackageCheck, PackageX, Search, Siren, Truck } from 'lucide-react';
import { ListaAlertasFiscales, ListaRecepciones, ResumenAlertasStock, ResumenConteos, ResumenTraslados } from '@nohemi/contracts';
import { IconButton } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { EVENTO_ALERTAS } from '@/lib/alertas/eventos';
import { NIVELES_STOCK, formatoCantidadInv } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { useTelemetria } from '@/lib/telemetria';

/** Cada cuánto se reconsultan las alertas fiscales (además de al volver a la pestaña). */
const REFRESCO_MS = 5 * 60_000;

/** Campana del header: alertas fiscales (RF-03), de stock (RF-09), recepciones (RF-08), traslados (RF-10), conteos (RF-11) y antifraude (RF-31). */
export function CentroAlertas() {
  const { tienePermiso } = useSesion();
  const { alertasPendientes } = useTelemetria();
  const fiscales = useRecurso(tienePermiso('fiscal:leer') ? '/fiscal/alertas' : null, ListaAlertasFiscales);
  const stock = useRecurso(tienePermiso('compras:leer') ? '/inventario/alertas-stock' : null, ResumenAlertasStock);
  const recepciones = useRecurso(tienePermiso('recepcion:aprobar') ? '/compras/recepciones?estado=PENDIENTE_APROBACION' : null, ListaRecepciones);
  const traslados = useRecurso(tienePermiso('traslados:leer') ? '/inventario/traslados/resumen' : null, ResumenTraslados);
  const conteos = useRecurso(tienePermiso('conteos:leer') ? '/inventario/conteos/resumen' : null, ResumenConteos);
  const [abierto, setAbierto] = useState(false);
  const idPanel = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const { recargar: recargarFiscales } = fiscales;
  const { recargar: recargarStock } = stock;
  const { recargar: recargarRecepciones } = recepciones;
  const { recargar: recargarTraslados } = traslados;

  const { recargar: recargarConteos } = conteos;
  useEffect(() => {
    const recargar = () => Promise.all([recargarFiscales(), recargarStock(), recargarRecepciones(), recargarTraslados(), recargarConteos()]);
    const id = window.setInterval(() => void recargar(), REFRESCO_MS);
    const alVolver = () => document.visibilityState === 'visible' && void recargar();
    const alCambiar = () => void recargar();
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener(EVENTO_ALERTAS, alCambiar);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener(EVENTO_ALERTAS, alCambiar);
    };
  }, [recargarFiscales, recargarStock, recargarRecepciones, recargarTraslados, recargarConteos]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => !raiz.current?.contains(e.target as Node) && setAbierto(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAbierto(false);
    window.addEventListener('pointerdown', fuera);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', fuera);
      window.removeEventListener('keydown', esc);
    };
  }, [abierto]);

  const alertas = fiscales.datos?.elementos ?? [];
  const s = stock.datos;
  // La campana cuenta lo urgente: agotados y bajo el mínimo (reorden y excesos se ven en el tablero)
  const urgentesStock = s ? s.agotados + s.bajoMinimo : 0;
  const porAprobar = recepciones.datos?.elementos.length ?? 0;
  const vencidos = traslados.datos?.vencidos ?? 0;
  const enInvestigacion = traslados.datos?.investigacionesPendientes ?? 0;
  const conteosPorAprobar = tienePermiso('traslados:aprobar') ? (conteos.datos?.porAprobar ?? 0) : 0;
  const conteosUrgentes = conteos.datos?.urgentes ?? 0;
  const total = alertas.length + urgentesStock + porAprobar + vencidos + enInvestigacion + conteosPorAprobar + conteosUrgentes + alertasPendientes;
  const elementosStock = (s?.elementos ?? []).filter((a) => a.nivel !== 'SOBRE_MAXIMO').slice(0, 5);

  return (
    <div ref={raiz} className="relative">
      <IconButton etiqueta="Alertas" insignia={total} aria-expanded={abierto} aria-controls={idPanel} onClick={() => setAbierto((v) => !v)}>
        <Bell size={17} strokeWidth={1.75} />
      </IconButton>
      {abierto && (
        <div
          id={idPanel}
          role="region"
          aria-label="Alertas"
          className="absolute right-0 top-10 z-70 w-[min(22rem,calc(100vw-1rem))] overflow-hidden rounded-md border border-nh-border bg-nh-surface text-nh-text shadow-2xl shadow-black/50"
        >
          <p className="border-b border-nh-border px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wider text-nh-muted">Alertas</p>
          <div className="max-h-80 overflow-y-auto">
            {total === 0 && (
              <p className="flex items-center gap-2 px-4 py-6 text-[13px] text-nh-muted">
                <CheckCircle2 size={15} className="text-nh-success" aria-hidden /> Sin alertas pendientes.
              </p>
            )}
            {alertas.map((a) => (
              <Link
                key={a.clave}
                href="/seguridad/fiscal"
                onClick={() => setAbierto(false)}
                className="flex gap-2.5 border-b border-nh-border px-4 py-2.5 last:border-0 hover:bg-white/5"
              >
                {a.severidad === 'CRITICA' ? (
                  <AlertOctagon size={15} className="mt-0.5 shrink-0 text-nh-danger" aria-hidden />
                ) : (
                  <AlertTriangle size={15} className="mt-0.5 shrink-0 text-nh-warning" aria-hidden />
                )}
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-nh-strong">{a.titulo}</span>
                  <span className="block text-[12px] text-nh-muted">{a.detalle}</span>
                </span>
              </Link>
            ))}
            {porAprobar > 0 && (
              <Link
                href="/inventario/recepciones?estado=PENDIENTE_APROBACION"
                onClick={() => setAbierto(false)}
                className="flex gap-2.5 border-b border-nh-border px-4 py-2.5 hover:bg-white/5"
              >
                <PackageCheck size={15} className="mt-0.5 shrink-0 text-nh-warning" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-nh-strong">
                    {porAprobar} recepci{porAprobar === 1 ? 'ón' : 'ones'} por aprobar
                  </span>
                  <span className="block text-[12px] text-nh-muted">Actas de discrepancia o fletes que esperan su decisión</span>
                  </span>
              </Link>
            )}
            {conteosUrgentes > 0 && (
              <Link href="/inventario/conteos" onClick={() => setAbierto(false)} className="flex gap-2.5 border-b border-nh-border px-4 py-2.5 hover:bg-white/5">
                <Siren size={15} className="mt-0.5 shrink-0 text-nh-danger" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-nh-strong">
                    {conteosUrgentes} conteo{conteosUrgentes === 1 ? '' : 's'} urgente{conteosUrgentes === 1 ? '' : 's'} abierto{conteosUrgentes === 1 ? '' : 's'}
                  </span>
                  <span className="block text-[12px] text-nh-muted">Stock fantasma por verificar: el producto no se vende hasta aprobar el conteo</span>
                </span>
              </Link>
            )}
            {conteosPorAprobar > 0 && (
              <Link
                href="/inventario/conteos?estado=PENDIENTE_APROBACION"
                onClick={() => setAbierto(false)}
                className="flex gap-2.5 border-b border-nh-border px-4 py-2.5 hover:bg-white/5"
              >
                <ClipboardCheck size={15} className="mt-0.5 shrink-0 text-nh-warning" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-nh-strong">
                    {conteosPorAprobar} conteo{conteosPorAprobar === 1 ? '' : 's'} cíclico{conteosPorAprobar === 1 ? '' : 's'} por aprobar
                  </span>
                  <span className="block text-[12px] text-nh-muted">Revise las diferencias y asigne su motivo</span>
                </span>
              </Link>
            )}
            {vencidos > 0 && (
              <Link
                href="/inventario/traslados?estado=VENCIDOS"
                onClick={() => setAbierto(false)}
                className="flex gap-2.5 border-b border-nh-border px-4 py-2.5 hover:bg-white/5"
              >
                <Truck size={15} className="mt-0.5 shrink-0 text-nh-danger" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-nh-strong">
                    {vencidos} traslado{vencidos === 1 ? '' : 's'} sin confirmar a tiempo
                  </span>
                  <span className="block text-[12px] text-nh-muted">Mercancía en tránsito que el destino no ha contado</span>
                </span>
              </Link>
            )}
            {enInvestigacion > 0 && (
              <Link
                href="/inventario/traslados/investigaciones"
                onClick={() => setAbierto(false)}
                className="flex gap-2.5 border-b border-nh-border px-4 py-2.5 hover:bg-white/5"
              >
                <Search size={15} className="mt-0.5 shrink-0 text-nh-warning" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-nh-strong">
                    {enInvestigacion} faltante{enInvestigacion === 1 ? '' : 's'} de traslado en investigación
                  </span>
                  <span className="block text-[12px] text-nh-muted">Decida si apareció la mercancía o se carga al responsable</span>
                </span>
              </Link>
            )}
            {s && (urgentesStock > 0 || s.reorden > 0) && (
              <>
                <Link
                  href="/inventario/reposicion"
                  onClick={() => setAbierto(false)}
                  className="flex gap-2.5 border-b border-nh-border px-4 py-2.5 hover:bg-white/5"
                >
                  <PackageX size={15} className={urgentesStock > 0 ? 'mt-0.5 shrink-0 text-nh-danger' : 'mt-0.5 shrink-0 text-nh-warning'} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-nh-strong">Stock por reponer</span>
                    <span className="block text-[12px] text-nh-muted">
                      {[
                        s.agotados && `${s.agotados} agotado${s.agotados === 1 ? '' : 's'}`,
                        s.bajoMinimo && `${s.bajoMinimo} bajo el mínimo`,
                        s.reorden && `${s.reorden} en punto de reorden`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}{' '}
                      · Ver sugerencias de compra
                    </span>
                  </span>
                </Link>
                {elementosStock.map((a) => (
                  <Link
                    key={`${a.producto.id}|${a.bodega.id}`}
                    href={`/inventario/productos/${a.producto.id}`}
                    onClick={() => setAbierto(false)}
                    className="flex items-center gap-2 border-b border-nh-border py-1.5 pl-10 pr-4 text-[12px] hover:bg-white/5"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-mono text-nh-strong">{a.producto.sku}</span> <span className="text-nh-muted">{a.bodega.codigo}</span>
                    </span>
                    <span className={a.nivel === 'REORDEN' ? 'shrink-0 text-nh-warning' : 'shrink-0 text-nh-danger'}>{NIVELES_STOCK[a.nivel].etiqueta}</span>
                    <span className="w-16 shrink-0 text-right font-mono tabular-nums text-nh-muted">
                      {formatoCantidadInv(a.disponible)} {a.producto.unidadBase}
                    </span>
                  </Link>
                ))}
              </>
            )}
            {alertasPendientes > 0 && (
              <p className="flex items-center gap-2 px-4 py-2.5 text-[13px]">
                <AlertOctagon size={15} className="text-nh-danger" aria-hidden /> {alertasPendientes} alertas antifraude por revisar
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}