'use client';

import { useRef, useState } from 'react';
import { CheckCircle2, IdCard, OctagonX, ScanLine, ShieldCheck, Truck } from 'lucide-react';
import { SalidaAutorizada, VistaPorteria, type VistaPorteria as TipoVista } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Kbd, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useAtajos } from '@/hooks/UseAtajos';
import { api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { formatoCantidad } from '@/lib/catalogo';
import { ESTADOS_SALIDA, TIPOS_SALIDA, normalizarCodigoSalida, pareceCodigoSalida } from '@/lib/entregas';
import { erroresDeApi } from '@/lib/formularios';
import { formatoFechaHora } from '@/lib/inventario';

interface Liberada {
  readonly numero: string;
  readonly cliente: string;
  readonly en: string;
  /** Domicilio: avance de la ruta con la que salió. */
  readonly ruta: string | null;
}

/**
 * CB-07 (barrera 3) · Portería: el vigilante escanea el QR del comprobante, compara lo que sale
 * con la lista y libera la salida una única vez. Un comprobante ya usado se rechaza y queda en la
 * bitácora. Un domicilio sale en el vehículo de su ruta con el cargue confirmado (RF-16). No
 * muestra precios.
 */
export function PanelPorteria() {
  const [codigo, setCodigo] = useState('');
  const [vista, setVista] = useState<TipoVista | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState(false);
  const [liberadas, setLiberadas] = useState<Liberada[]>([]);
  const entrada = useRef<HTMLInputElement>(null);

  const limpiar = () => {
    setCodigo('');
    setTimeout(() => entrada.current?.focus(), 0);
  };

  const consultar = async () => {
    const c = normalizarCodigoSalida(codigo);
    if (!c) return;
    setVista(null);
    if (!pareceCodigoSalida(c)) {
      setError('Ese código no es de un comprobante de salida. Escanee el QR o digite el código impreso debajo.');
      limpiar();
      return;
    }
    setEnCurso(true);
    setError(null);
    try {
      setVista(await api('/entregas/porteria/consulta', { metodo: 'POST', cuerpo: { codigo: c }, esquema: VistaPorteria }));
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible consultar el comprobante');
      limpiar();
    } finally {
      setEnCurso(false);
    }
  };

  const autorizar = async () => {
    if (!vista?.puedeAutorizar) return;
    setEnCurso(true);
    setError(null);
    try {
      const r = await api('/entregas/porteria/salida', { metodo: 'POST', cuerpo: { codigo: normalizarCodigoSalida(codigo) }, esquema: SalidaAutorizada });
      const ruta = r.ruta ? `${r.ruta.numero}: ${r.ruta.validadas} de ${r.ruta.entregas}${r.ruta.enRuta ? ' · ruta en camino' : ''}` : null;
      setLiberadas((l) => [{ numero: r.numero, cliente: vista.salida.cliente.razonSocial, en: r.entregadoEn, ruta }, ...l].slice(0, 8));
      setVista(null);
      limpiar();
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible autorizar la salida');
      setVista(null);
      limpiar();
    } finally {
      setEnCurso(false);
    }
  };

  useAtajos({ f9: () => void autorizar(), escape: () => (setVista(null), setError(null), limpiar()) });
  const s = vista?.salida;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Portería' }]} />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">Portería · control de salida</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">Escanee el comprobante, compare lo que sale con la lista y autorice. Cada comprobante sirve una sola vez.</p>
      </header>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void consultar();
        }}
        className="relative"
      >
        <label htmlFor="codigo-salida" className="sr-only">
          Código del comprobante de salida
        </label>
        <ScanLine size={20} className="pointer-events-none absolute inset-y-0 left-4 my-auto text-nh-muted" aria-hidden />
        <input
          id="codigo-salida"
          ref={entrada}
          autoFocus
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          placeholder="Escanee el QR del comprobante…"
          autoComplete="off"
          spellCheck={false}
          className="h-14 w-full rounded-md border border-nh-border bg-nh-canvas pl-12 pr-4 font-mono text-lg uppercase text-nh-strong outline-none placeholder:font-sans placeholder:normal-case placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
        />
      </form>

      {error && (
        <Alerta tono="peligro" icono={<OctagonX size={16} />}>
          <span className="font-semibold">No deje salir mercancía.</span> {error}
        </Alerta>
      )}

      {s && (
        <section
          aria-live="polite"
          className={cn('rounded-md border-2 bg-nh-surface p-4', vista.puedeAutorizar ? 'border-nh-success/70' : 'border-nh-danger/70')}
        >
          <header className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-lg font-semibold text-nh-strong">
                <span className="font-mono">{s.numero}</span>
                <Badge tono={ESTADOS_SALIDA[s.estado].tono}>{ESTADOS_SALIDA[s.estado].etiqueta}</Badge>
                <Badge tono="neutro">{TIPOS_SALIDA[s.tipo]}</Badge>
              </p>
              <p className="mt-1 text-[13px] text-nh-text">
                {s.cliente.razonSocial} <span className="font-mono text-nh-muted">{s.cliente.identificacion}</span>
              </p>
              <p className="text-[12px] text-nh-muted">
                Factura <span className="font-mono">{s.factura.documento}</span> del {formatoFechaHora(s.factura.fechaEmision)} · {s.bodega}
                {s.alistamiento ? ` · ${s.alistamiento}` : ''}
              </p>
            </div>
            {vista.puedeAutorizar ? (
              <Boton icono={<ShieldCheck size={16} />} cargando={enCurso} onClick={() => void autorizar()} className="h-11 px-5 text-[14px]">
                Autorizar salida <Kbd className="ml-1">{etiquetaCombo('f9')}</Kbd>
              </Boton>
            ) : (
              <p className="flex items-center gap-2 rounded-md bg-nh-danger/15 px-3 py-2 text-[13px] font-semibold text-nh-danger">
                <OctagonX size={16} aria-hidden /> No autorizar
              </p>
            )}
          </header>

          {vista.motivo && (
            <Alerta tono="peligro" className="mt-3">
              {vista.motivo}
              {s.porteria && `. Salió el ${formatoFechaHora(s.porteria.en)}; este intento quedó registrado en la bitácora.`}
            </Alerta>
          )}
          {s.ruta && (
            <Alerta tono={vista.puedeAutorizar ? 'info' : 'alerta'} icono={<Truck size={15} />} className="mt-3">
              Domicilio de la ruta <span className="font-mono">{s.ruta.numero}</span>: debe salir en el vehículo <strong className="font-mono">{s.ruta.placa}</strong> con{' '}
              {s.ruta.conductor}. Entregas validadas: {s.ruta.validadas} de {s.ruta.entregas}.
            </Alerta>
          )}
          {s.vale && (
            <Alerta tono="alerta" icono={<IdCard size={15} />} className="mt-3">
              Retiro con vale <span className="font-mono">{s.vale.numero}</span>: solo puede llevarlo <strong>{s.vale.persona}</strong>, documento{' '}
              <span className="font-mono">{s.vale.identificacion}</span>. Verifique el documento.
            </Alerta>
          )}

          <table className="mt-4 w-full text-left text-[14px] tabular-nums">
            <thead className="border-b border-nh-border text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className="py-2 pr-2 font-medium">Producto</th>
                <th scope="col" className="py-2 text-right font-medium">Cantidad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {s.lineas.map((l) => (
                <tr key={l.sku}>
                  <td className="py-2 pr-2">
                    <span className="font-medium text-nh-strong">{l.nombre}</span>
                    <span className="block font-mono text-[11px] text-nh-muted">{l.sku}</span>
                  </td>
                  <td className="whitespace-nowrap py-2 text-right font-mono text-lg font-semibold text-nh-strong">
                    {formatoCantidad(l.cantidadBase)} <span className="text-[12px] font-normal text-nh-muted">{l.unidad}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[11px] text-nh-muted">
            <Kbd>{etiquetaCombo('escape')}</Kbd> descarta y vuelve al lector.
          </p>
        </section>
      )}

      <Card icono={<CheckCircle2 size={20} strokeWidth={1.75} />} titulo="Salidas autorizadas en este turno" descripcion={liberadas.length ? undefined : 'Aún no ha autorizado salidas desde esta pantalla.'}>
        {liberadas.length > 0 && (
          <ul className="divide-y divide-nh-border text-[12px] tabular-nums">
            {liberadas.map((l) => (
              <li key={l.numero} className="flex items-center gap-3 py-1.5">
                <CheckCircle2 size={14} className="text-nh-success" aria-hidden />
                <span className="font-mono font-semibold text-nh-strong">{l.numero}</span>
                              <span className="min-w-0 flex-1 truncate text-nh-text">
                  {l.cliente}
                  {l.ruta && <span className="ml-2 font-mono text-[11px] text-nh-muted">{l.ruta}</span>}
                </span>
                <span className="font-mono text-nh-muted">{formatoFechaHora(l.en)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}