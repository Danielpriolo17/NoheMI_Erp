'use client';

import { type FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, BadgeCheck, Building2, CheckCircle2, Handshake, Landmark, Save } from 'lucide-react';
import {
  type ClienteDetalle, EdicionCliente, IdClienteCreado, NOMBRES_REGIMEN, NOMBRES_SEGMENTO, NOMBRES_TIPO_IDENTIFICACION, NuevoCliente, OpcionesClientes,
  RESPONSABILIDADES_FISCALES, type RegimenTributario, type SegmentoCliente, type TipoIdentificacion,
} from '@nohemi/contracts';
import { Alerta, Boton, Campo, Card, Casilla, Kbd, Selector } from '@nohemi/ui';
import { useAtajos } from '@/hooks/UseAtajos';
import { useRecurso } from '@/hooks/useRecurso';
import { ErrorApi, api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { digitoVerificacion } from '@/lib/compras';
import { normalizarMonto } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

interface Valores {
  tipoIdentificacion: TipoIdentificacion;
  numeroIdentificacion: string;
  razonSocial: string;
  email: string;
  telefono: string;
  direccion: string;
  ciudad: string;
  regimen: RegimenTributario | '';
  responsabilidadesFiscales: string[];
  estado: 'ACTIVO' | 'INACTIVO';
}

/** Condiciones al crear (solo cartera). */
interface ValoresCondiciones {
  segmento: SegmentoCliente;
  listaPrecioId: string;
  cupoCredito: string;
  plazoDias: string;
  diasGracia: string;
  vendedorId: string;
}

const VACIO: Valores = {
  tipoIdentificacion: 'NIT',
  numeroIdentificacion: '',
  razonSocial: '',
  email: '',
  telefono: '',
  direccion: '',
  ciudad: '',
  regimen: '',
  responsabilidadesFiscales: [],
  estado: 'ACTIVO',
};

const desdeDetalle = (c: ClienteDetalle): Valores => ({
  tipoIdentificacion: c.tipoIdentificacion,
  numeroIdentificacion: c.numeroIdentificacion,
  razonSocial: c.razonSocial,
  email: c.email ?? '',
  telefono: c.telefono ?? '',
  direccion: c.direccion ?? '',
  ciudad: c.ciudad ?? '',
  regimen: c.regimen ?? '',
  responsabilidadesFiscales: c.responsabilidadesFiscales,
  estado: c.estado,
});

/** Lista sugerida para el segmento (la misma regla que aplica la API). */
export function listaSugerida(segmento: SegmentoCliente, listas: OpcionesClientes['listas']): string {
  const del = listas.filter((l) => l.segmento === segmento).sort((a, b) => Number(b.predeterminada) - Number(a.predeterminada) || a.codigo.localeCompare(b.codigo));
  return (del[0] ?? listas.find((l) => l.predeterminada))?.id ?? '';
}

/**
 * RF-12 · Alta del cliente y edición de su ficha. La identificación no se edita: el tercero es
 * único por ella y puede ser también proveedor. Las condiciones comerciales solo se fijan aquí
 * al crear y solo con permiso de cartera; después se editan en su propia tarjeta.
 */
export function FormCliente({ cliente, soloLectura = false, onGuardado }: { cliente?: ClienteDetalle; soloLectura?: boolean; onGuardado?: () => void }) {
  const router = useRouter();
  const nuevo = !cliente;
  const opciones = useRecurso(nuevo ? '/ventas/clientes/opciones' : null, OpcionesClientes);
  const [v, setV] = useState<Valores>(() => (cliente ? desdeDetalle(cliente) : VACIO));
  const [cond, setCond] = useState<ValoresCondiciones>({ segmento: 'MOSTRADOR', listaPrecioId: '', cupoCredito: '0', plazoDias: '0', diasGracia: '0', vendedorId: '' });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [existente, setExistente] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const fija = nuevo && opciones.datos?.fijaCondiciones === true;

  useEffect(() => {
    if (opciones.datos && !cond.listaPrecioId) setCond((c) => ({ ...c, listaPrecioId: listaSugerida(c.segmento, opciones.datos?.listas ?? []) }));
  }, [opciones.datos, cond.listaPrecioId]);

  const cambiar = <K extends keyof Valores>(k: K, valor: Valores[K]) => {
    setV((x) => ({ ...x, [k]: valor }));
    setGuardado(false);
  };
  const cambiarCond = <K extends keyof ValoresCondiciones>(k: K, valor: ValoresCondiciones[K]) => setCond((x) => ({ ...x, [k]: valor }));

  const esNit = v.tipoIdentificacion === 'NIT';
  const [nitBase, dvEscrito] = v.numeroIdentificacion.split('-');
  const dv = esNit ? digitoVerificacion(nitBase ?? '') : null;
  // Aviso inmediato si el DV escrito tras el guion no corresponde (el servidor lo vuelve a validar)
  const dvErrado = esNit && nuevo && dv !== null && dvEscrito !== undefined && dvEscrito.trim() !== '' && dvEscrito.trim() !== dv;

  const guardar = async (e?: FormEvent) => {
    e?.preventDefault();
    if (enviando || soloLectura) return;
    setGeneral(null);
    setExistente(null);
    const comunes = {
      razonSocial: v.razonSocial,
      email: v.email,
      telefono: v.telefono,
      direccion: v.direccion,
      ciudad: v.ciudad,
      regimen: v.regimen || null,
      responsabilidadesFiscales: v.responsabilidadesFiscales,
    };
    const condiciones = fija
      ? {
          segmento: cond.segmento,
          listaPrecioId: cond.listaPrecioId,
          cupoCredito: normalizarMonto(cond.cupoCredito) || '0',
          plazoDias: cond.plazoDias || '0',
          diasGracia: cond.diasGracia || '0',
          vendedorId: cond.vendedorId || null,
        }
      : null;
    const datos = nuevo
      ? NuevoCliente.safeParse({ ...comunes, tipoIdentificacion: v.tipoIdentificacion, numeroIdentificacion: v.numeroIdentificacion, condiciones })
      : EdicionCliente.safeParse({ ...comunes, estado: v.estado });
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      setGeneral('Revise los campos marcados.');
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      if (nuevo) {
        const r = await api('/ventas/clientes', { metodo: 'POST', cuerpo: datos.data, esquema: IdClienteCreado });
        router.push(`/ventas/clientes/${r.id}?creado=1`);
        return;
      }
      await api(`/ventas/clientes/${cliente.id}`, { metodo: 'PUT', cuerpo: datos.data });
      setGuardado(true);
      onGuardado?.();
    } catch (err) {
      const r = erroresDeApi(err);
      // Los errores de las condiciones llegan como «condiciones.campo»
      setErrores(Object.fromEntries(Object.entries(r.campos).map(([k, m]) => [k.replace(/^condiciones\./, ''), m])));
      setGeneral(r.general ?? 'Revise los campos marcados.');
      if (err instanceof ErrorApi && err.codigo === 'DUPLICADO' && typeof err.detalle?.clienteId === 'string') setExistente(err.detalle.clienteId);
    }
    setEnviando(false);
  };

  useAtajos({ 'ctrl+s': () => void guardar() });
  const numeros = (k: keyof ValoresCondiciones) => (e: { target: { value: string } }) => cambiarCond(k, e.target.value.replace(/\D/g, ''));
  const listas = opciones.datos?.listas ?? [];

  return (
    <form onSubmit={(e) => void guardar(e)} noValidate className="space-y-5">
      {general && (
        <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>
          {general}
          {existente && (
            <>
              {' '}
              <Link href={`/ventas/clientes/${existente}`} className="font-semibold underline">
                Ver el cliente
              </Link>
            </>
          )}
        </Alerta>
      )}
      {guardado && <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>Cambios guardados.</Alerta>}
      {cliente?.esProveedor && !soloLectura && (
        <Alerta tono="info" icono={<Building2 size={15} />}>
          Este tercero también es proveedor: la razón social, el contacto y la información tributaria son compartidos.
        </Alerta>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card
          icono={<BadgeCheck size={20} strokeWidth={1.75} />}
          titulo="Identificación tributaria"
          descripcion={nuevo ? 'Única por tercero. El DV del NIT se calcula y se verifica.' : 'No se edita: identifica al tercero en la facturación electrónica.'}
        >
          <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
            <Selector
              etiqueta="Tipo"
              opciones={(Object.keys(NOMBRES_TIPO_IDENTIFICACION) as TipoIdentificacion[]).map((t) => ({ valor: t, etiqueta: NOMBRES_TIPO_IDENTIFICACION[t] }))}
              value={v.tipoIdentificacion}
              disabled={!nuevo}
              onChange={(e) => cambiar('tipoIdentificacion', e.target.value as TipoIdentificacion)}
            />
            <Campo
              etiqueta={esNit ? 'NIT (sin DV)' : 'Número'}
              value={v.numeroIdentificacion}
              disabled={!nuevo}
              autoFocus={nuevo}
              autoComplete="off"
              inputMode={esNit || v.tipoIdentificacion === 'CC' ? 'numeric' : 'text'}
              error={errores.numeroIdentificacion ?? errores.dv ?? (dvErrado ? `El DV escrito no corresponde: para este NIT es ${dv}` : undefined)}
              ayuda={esNit && nuevo ? (dv !== null ? `Dígito de verificación: ${dv}` : 'Entre 6 y 15 dígitos') : undefined}
              onChange={(e) => cambiar('numeroIdentificacion', e.target.value)}
              className="[&_input]:font-mono"
            />
          </div>
        </Card>

        <Card icono={<Building2 size={20} strokeWidth={1.75} />} titulo="Nombre y contacto" descripcion="El correo recibe las facturas electrónicas.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo
              etiqueta={esNit || v.tipoIdentificacion === 'NIT_EXTRANJERO' ? 'Razón social' : 'Nombre completo'}
              value={v.razonSocial}
              error={errores.razonSocial}
              disabled={soloLectura}
              className="sm:col-span-2"
              onChange={(e) => cambiar('razonSocial', e.target.value)}
            />
            <Campo etiqueta="Correo para facturas" type="email" value={v.email} error={errores.email} disabled={soloLectura} onChange={(e) => cambiar('email', e.target.value)} />
            <Campo etiqueta="Teléfono" value={v.telefono} error={errores.telefono} disabled={soloLectura} onChange={(e) => cambiar('telefono', e.target.value)} />
            <Campo etiqueta="Dirección principal" value={v.direccion} error={errores.direccion} disabled={soloLectura} onChange={(e) => cambiar('direccion', e.target.value)} />
            <Campo etiqueta="Ciudad" value={v.ciudad} error={errores.ciudad} disabled={soloLectura} onChange={(e) => cambiar('ciudad', e.target.value)} />
            {!nuevo && (
              <Casilla
                etiqueta="Cliente activo (puede comprar)"
                checked={v.estado === 'ACTIVO'}
                disabled={soloLectura}
                error={errores.estado}
                onChange={(e) => cambiar('estado', e.target.checked ? 'ACTIVO' : 'INACTIVO')}
                className="sm:col-span-2"
              />
            )}
          </div>
        </Card>

        <Card icono={<Landmark size={20} strokeWidth={1.75} />} titulo="Información tributaria" descripcion="Según el RUT del cliente: la usa la facturación electrónica.">
          <div className="space-y-4">
            <Selector
              etiqueta="Régimen"
              vacia="Sin definir"
              opciones={(Object.keys(NOMBRES_REGIMEN) as RegimenTributario[]).map((r) => ({ valor: r, etiqueta: NOMBRES_REGIMEN[r] }))}
              value={v.regimen}
              disabled={soloLectura}
              onChange={(e) => cambiar('regimen', e.target.value as RegimenTributario | '')}
            />
            <fieldset>
              <legend className="mb-2 text-[12px] font-medium text-nh-text">Responsabilidades fiscales</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {Object.entries(RESPONSABILIDADES_FISCALES).map(([codigo, nombre]) => (
                  <Casilla
                    key={codigo}
                    etiqueta={`${codigo} · ${nombre}`}
                    checked={v.responsabilidadesFiscales.includes(codigo)}
                    disabled={soloLectura}
                    onChange={(e) =>
                      cambiar('responsabilidadesFiscales', e.target.checked ? [...v.responsabilidadesFiscales, codigo] : v.responsabilidadesFiscales.filter((x) => x !== codigo))
                    }
                  />
                ))}
              </div>
            </fieldset>
          </div>
        </Card>

        {nuevo && (
          <Card
            icono={<Handshake size={20} strokeWidth={1.75} />}
            titulo="Condiciones comerciales"
            descripcion={fija ? 'Segmento, lista de precios y crédito. Sin cupo, el cliente es de contado.' : 'Las fija cartera.'}
          >
            {!fija ? (
              <p className="text-[13px] text-nh-text">
                El cliente se crea de <strong className="text-nh-strong">contado</strong>, en el segmento mostrador y con la lista de precios predeterminada. Cartera le asignará segmento, lista y
                cupo de crédito si corresponde.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Selector
                  etiqueta="Segmento"
                  opciones={(Object.keys(NOMBRES_SEGMENTO) as SegmentoCliente[]).map((x) => ({ valor: x, etiqueta: NOMBRES_SEGMENTO[x] }))}
                  value={cond.segmento}
                  onChange={(e) => {
                    const segmento = e.target.value as SegmentoCliente;
                    setCond((c) => ({ ...c, segmento, listaPrecioId: listaSugerida(segmento, listas) }));
                  }}
                />
                <Selector
                  etiqueta="Lista de precios"
                  opciones={listas.map((l) => ({ valor: l.id, etiqueta: `${l.nombre}${l.predeterminada ? ' (predeterminada)' : ''}` }))}
                  value={cond.listaPrecioId}
                  error={errores.listaPrecioId}
                  onChange={(e) => cambiarCond('listaPrecioId', e.target.value)}
                />
                <Campo etiqueta="Cupo de crédito ($)" inputMode="decimal" value={cond.cupoCredito} error={errores.cupoCredito} onChange={(e) => cambiarCond('cupoCredito', e.target.value)} className="[&_input]:font-mono" />
                <div className="grid grid-cols-2 gap-3">
                  <Campo etiqueta="Plazo (días)" inputMode="numeric" value={cond.plazoDias} error={errores.plazoDias} onChange={numeros('plazoDias')} className="[&_input]:font-mono" />
                  <Campo etiqueta="Gracia (días)" inputMode="numeric" value={cond.diasGracia} error={errores.diasGracia} onChange={numeros('diasGracia')} className="[&_input]:font-mono" />
                </div>
                <Selector
                  etiqueta="Vendedor asignado"
                  vacia="Sin vendedor asignado"
                  opciones={(opciones.datos?.vendedores ?? []).map((u) => ({ valor: u.id, etiqueta: u.nombre }))}
                  value={cond.vendedorId}
                  error={errores.vendedorId}
                  onChange={(e) => cambiarCond('vendedorId', e.target.value)}
                  className="sm:col-span-2"
                />
              </div>
            )}
          </Card>
        )}
      </div>

      {!soloLectura && (
        <div className="flex justify-end">
          <Boton type="submit" icono={<Save size={15} />} cargando={enviando}>
            {nuevo ? 'Crear cliente' : 'Guardar cambios'}
            <Kbd className="ml-1 hidden border-white/30 bg-white/10 text-white sm:inline-flex">{etiquetaCombo('ctrl+s')}</Kbd>
          </Boton>
        </div>
      )}
    </form>
  );
}