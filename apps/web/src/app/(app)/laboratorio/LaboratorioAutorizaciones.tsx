'use client';

import { useState } from 'react';
import { FlaskConical, ShieldCheck } from 'lucide-react';
import { ACCIONES_SUPERVISADAS, type AprobacionEmitida, type CodigoAccionSupervisada } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card } from '@nohemi/ui';
import type { PeticionAutorizacion } from '@/components/autorizacion/ModalAutorizacion';
import { useAutorizacionSupervisor } from '@/lib/autorizacion/AutorizacionProvider';

/** Peticiones de ejemplo como las enviarán las pantallas de Ventas, Caja y Cartera. */
const EJEMPLOS: Record<CodigoAccionSupervisada, Omit<PeticionAutorizacion, 'accion'>> = {
  'factura:anular': { recursoTipo: 'factura', recursoId: 'FE-10234', contexto: { total: 452300 }, resumen: 'Total $ 452.300 · aún no transmitida a la DIAN' },
  'factura:reimprimir': { recursoTipo: 'factura', recursoId: 'FE-10230', contexto: { copia: 2 }, motivo: 'Cliente perdió la tirilla' },
  'venta:descuento_extra': { contexto: { descuentoPct: 18, subtotal: 980000 }, resumen: 'Descuento de 18 % (máximo del cajero: 5 %)' },
  'cliente:liberar_cupo': { recursoTipo: 'cliente', recursoId: 'NIT 900123456', contexto: { excedente: 1250000 }, resumen: 'Excede el cupo en $ 1.250.000' },
  'devolucion:aprobar': { recursoTipo: 'factura', recursoId: 'FE-10101', contexto: { lineas: 2 }, resumen: '2 líneas · mercancía inspeccionada' },
  'caja:abrir_cajon': { contexto: {}, motivo: 'Cambio de sencillo para cliente' },
  'caja:entregar_base': { recursoTipo: 'terminal', recursoId: 'CAJA-01', contexto: { baseInicial: '200000.00' }, resumen: 'Base de $ 200.000 para abrir la caja' },
};

export function LaboratorioAutorizaciones() {
  const solicitar = useAutorizacionSupervisor();
  const [resultados, setResultados] = useState<{ momento: string; accion: string; aprobacion: AprobacionEmitida | null }[]>([]);

  const probar = async (accion: CodigoAccionSupervisada) => {
    const aprobacion = await solicitar({ accion, ...EJEMPLOS[accion] });
    setResultados((r) => [{ momento: new Date().toLocaleTimeString('es-CO'), accion: ACCIONES_SUPERVISADAS[accion].titulo, aprobacion }, ...r].slice(0, 10));
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-md bg-nh-active text-nh-primary-bright">
          <FlaskConical size={20} strokeWidth={1.75} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Laboratorio · Autorización de supervisor</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Solo en desarrollo. Las aprobaciones emitidas aquí son reales, vencen en 2 minutos y nunca se consumen.</p>
        </div>
        <Badge tono="alerta">Desarrollo</Badge>
      </header>

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {(Object.keys(ACCIONES_SUPERVISADAS) as CodigoAccionSupervisada[]).map((codigo) => (
          <li key={codigo}>
            <Card titulo={ACCIONES_SUPERVISADAS[codigo].titulo} descripcion={`Facultad requerida: ${ACCIONES_SUPERVISADAS[codigo].permiso}`} className="h-full">
              <Boton variante="secundario" icono={<ShieldCheck size={15} />} onClick={() => void probar(codigo)}>
                Solicitar autorización
              </Boton>
            </Card>
          </li>
        ))}
      </ul>

      {resultados.length > 0 && (
        <section aria-labelledby="titulo-resultados" className="space-y-2">
          <h2 id="titulo-resultados" className="text-sm font-semibold text-nh-strong">Resultados</h2>
          {resultados.map((r, i) =>
            r.aprobacion ? (
              <Alerta key={i} tono="exito">
                <span className="font-mono text-nh-muted">{r.momento}</span> · {r.accion}: autorizada por <strong>{r.aprobacion.aprobador.nombre}</strong> ·
                aprobación <span className="font-mono">{r.aprobacion.id.slice(0, 8)}…</span> válida hasta{' '}
                {new Date(r.aprobacion.expiraEn).toLocaleTimeString('es-CO')}
              </Alerta>
            ) : (
              <Alerta key={i} tono="info">
                <span className="font-mono text-nh-muted">{r.momento}</span> · {r.accion}: cancelada por el usuario
              </Alerta>
            ),
          )}
        </section>
      )}
    </div>
  );
}