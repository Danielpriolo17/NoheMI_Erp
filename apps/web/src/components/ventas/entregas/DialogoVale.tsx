'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, FileSignature } from 'lucide-react';
import { type EstadoCustodia, ValeEmitido } from '@nohemi/contracts';
import { Alerta, AreaTexto, Boton, Casilla, Dialogo, Kbd, Selector, cn } from '@nohemi/ui';
import { api } from '@/lib/api';
import { comboDesdeEvento, etiquetaCombo } from '@/lib/atajos';
import { formatoCantidad, normalizarDecimal } from '@/lib/catalogo';
import { erroresDeApi } from '@/lib/formularios';
import { FirmaDigital } from './FirmaDigital';

type Factura = EstadoCustodia['facturas'][number];
const CANTIDAD = /^\d{1,10}(\.\d{1,4})?$/;

interface Props {
  estado: EstadoCustodia;
  factura: Factura;
  onCerrar: () => void;
  onEmitido: (v: ValeEmitido) => void;
}

/**
 * RF-15 · Vale de retiro parcial: quién retira (persona autorizada del cliente, con documento
 * verificado), qué se lleva de lo pendiente en custodia y su firma. Genera la orden de
 * alistamiento en la bodega donde está la mercancía.
 */
export function DialogoVale({ estado, factura, onCerrar, onEmitido }: Props) {
  const disponibles = factura.lineas.filter((l) => Number(l.pendiente) > 0);
  const bodegas = [...new Map(disponibles.map((l) => [l.bodega.id, l.bodega.nombre])).entries()];
  const [bodegaId, setBodegaId] = useState(bodegas[0]?.[0] ?? '');
  const [personaId, setPersonaId] = useState(estado.autorizados.length === 1 ? (estado.autorizados[0]?.id ?? '') : '');
  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const [firmaFisica, setFirmaFisica] = useState(false);
  const [trazo, setTrazo] = useState('');
  const [verificada, setVerificada] = useState(false);
  const [observaciones, setObservaciones] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState(false);

  // Un vale sale de una sola bodega: si la factura tiene varias, se elige cuál
  const lineas = useMemo(
    () =>
      disponibles
        .filter((l) => l.bodega.id === bodegaId)
        .map((l) => {
          const texto = normalizarDecimal(cantidades[l.facturaLineaId] ?? '');
          const valida = texto === '' || (CANTIDAD.test(texto) && Number(texto) <= Number(l.pendiente));
          return { ...l, texto, valida };
        }),
    [disponibles, bodegaId, cantidades],
  );
  const pedidas = lineas.filter((l) => l.valida && Number(l.texto) > 0);
  const persona = estado.autorizados.find((p) => p.id === personaId);

  const emitir = async () => {
    const e: Record<string, string> = {};
    if (!personaId) e.persona = 'Elija quién retira';
    if (lineas.some((l) => !l.valida)) e.lineas = 'Hay cantidades mayores a lo pendiente';
    else if (pedidas.length === 0) e.lineas = 'Indique qué se lleva';
    if (!firmaFisica && !trazo) e.firma = 'Firme en el recuadro o marque firma en papel';
    if (!verificada) e.verificada = 'Verifique el documento de quien retira';
    setErrores(e);
    if (Object.keys(e).length) return;
    setEnCurso(true);
    setError(null);
    try {
      const v = await api('/entregas/vales', {
        metodo: 'POST',
        cuerpo: {
          facturaId: factura.id,
          personaAutorizadaId: personaId,
          lineas: pedidas.map((l) => ({ facturaLineaId: l.facturaLineaId, cantidad: l.texto })),
          firma: firmaFisica ? { tipo: 'FISICA' } : { tipo: 'DIGITAL', trazo },
          identificacionVerificada: true,
          observaciones,
        },
        esquema: ValeEmitido,
      });
      onEmitido(v);
    } catch (x) {
      setError(erroresDeApi(x).general ?? 'No fue posible emitir el vale');
    } finally {
      setEnCurso(false);
    }
  };

  return (
    <Dialogo
      icono={<FileSignature size={18} />}
      titulo={`Vale de retiro · ${factura.documento}`}
      descripcion={`${estado.cliente.razonSocial}. Lo que se lleve sale de la custodia; el resto sigue pendiente.`}
      onCerrar={onCerrar}
      bloqueado={enCurso}
      className="sm:max-w-2xl"
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enCurso}>
            Cancelar
          </Boton>
          <Boton icono={<FileSignature size={15} />} cargando={enCurso} disabled={estado.autorizados.length === 0} onClick={() => void emitir()}>
            Emitir vale <Kbd className="ml-1">{etiquetaCombo('f9')}</Kbd>
          </Boton>
        </>
      }
    >
      {/* El diálogo detiene la propagación de teclas: el atajo se atiende aquí */}
      <div
        className="space-y-4"
        onKeyDown={(e) => {
          if (comboDesdeEvento(e) === 'f9') {
            e.preventDefault();
            void emitir();
          }
        }}
      >
        {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
        {estado.autorizados.length === 0 ? (
          <Alerta tono="alerta">
            El cliente no tiene personas autorizadas para retirar. Regístrelas en la{' '}
            <Link href={`/ventas/clientes/${estado.cliente.id}`} className="underline">
              ficha del cliente
            </Link>
            .
          </Alerta>
        ) : (
          <div className={cn('grid gap-3', bodegas.length > 1 && 'sm:grid-cols-2')}>
            <Selector
              etiqueta="Quién retira"
              vacia="Elija la persona autorizada"
              data-autofocus
              opciones={estado.autorizados.map((p) => ({ valor: p.id, etiqueta: `${p.nombre} · ${p.identificacion}${p.cargo ? ` (${p.cargo})` : ''}` }))}
              value={personaId}
              error={errores.persona}
              onChange={(e) => setPersonaId(e.target.value)}
            />
            {bodegas.length > 1 && (
              <Selector etiqueta="Bodega de retiro" opciones={bodegas.map(([valor, etiqueta]) => ({ valor, etiqueta }))} value={bodegaId} onChange={(e) => setBodegaId(e.target.value)} />
            )}
          </div>
        )}

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[12px] font-medium text-nh-text">Qué se lleva</span>
            <button
              type="button"
              onClick={() => setCantidades((c) => ({ ...c, ...Object.fromEntries(lineas.map((l) => [l.facturaLineaId, l.pendiente])) }))}
              className="rounded px-1.5 py-0.5 text-[11px] text-nh-primary-bright hover:bg-white/5"
            >
              Todo lo pendiente
            </button>
          </div>
          <table className="w-full text-left text-[12px] tabular-nums">
            <thead className="border-y border-nh-border text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className="py-1.5 pr-2 font-medium">Producto</th>
                <th scope="col" className="py-1.5 text-right font-medium">Pendiente</th>
                <th scope="col" className="py-1.5 pl-2 text-right font-medium">Se lleva</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {lineas.map((l) => (
                <tr key={l.facturaLineaId}>
                  <td className="max-w-280px py-1.5 pr-2">
                    <span className="block truncate text-nh-strong">{l.nombre}</span>
                    <span className="font-mono text-[11px] text-nh-muted">{l.sku}</span>
                  </td>
                  <td className="whitespace-nowrap py-1.5 text-right font-mono">
                    {formatoCantidad(l.pendiente)} <span className="text-nh-muted">{l.unidad}</span>
                  </td>
                  <td className="py-1.5 pl-2 text-right">
                    <input
                      aria-label={`Cantidad de ${l.sku} que se lleva`}
                      aria-invalid={!l.valida}
                      inputMode="decimal"
                      placeholder="0"
                      value={cantidades[l.facturaLineaId] ?? ''}
                      onChange={(e) => setCantidades((c) => ({ ...c, [l.facturaLineaId]: e.target.value }))}
                      className={cn(
                        'h-8 w-24 rounded-md border bg-nh-canvas px-2 text-right font-mono text-[13px] text-nh-strong outline-none focus:ring-1',
                        l.valida ? 'border-nh-border focus:border-nh-primary-bright focus:ring-nh-primary-bright' : 'border-nh-danger focus:ring-nh-danger',
                      )}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {errores.lineas && <p className="mt-1 text-[11px] text-nh-danger">{errores.lineas}</p>}
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
          <FirmaDigital onCambio={setTrazo} deshabilitada={firmaFisica} error={firmaFisica ? undefined : errores.firma} />
          <div className="space-y-3 pt-5">
            <Casilla etiqueta="Firmará el vale impreso" descripcion="Sin tableta de firma: se imprime para firmar en papel." checked={firmaFisica} onChange={(e) => setFirmaFisica(e.target.checked)} />
            <Casilla
              etiqueta="Verifiqué el documento"
              descripcion={persona ? `${persona.nombre}, documento ${persona.identificacion}.` : 'Compare el documento con la persona autorizada.'}
              checked={verificada}
              error={errores.verificada}
              onChange={(e) => setVerificada(e.target.checked)}
            />
          </div>
        </div>
        <AreaTexto etiqueta="Observaciones" rows={2} maxLength={250} value={observaciones} placeholder="Ej.: retira en camión placa ABC123" onChange={(e) => setObservaciones(e.target.value)} />
      </div>
    </Dialogo>
  );
}