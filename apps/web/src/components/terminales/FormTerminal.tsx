'use client';

import { type FormEvent, useState } from 'react';
import { AlertTriangle, MonitorCog } from 'lucide-react';
import { BAUDIOS_BASCULA, EdicionTerminal, NuevaTerminal, type Sucursal, TIPOS_TERMINAL, type Terminal, type TipoTerminal } from '@nohemi/contracts';
import { Alerta, Boton, Campo, Casilla, Dialogo, Selector } from '@nohemi/ui';
import { api } from '@/lib/api';
import { normalizarMonto } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

interface Props {
  /** null = nueva terminal. */
  terminal: Terminal | null;
  sucursales: readonly Sucursal[];
  onGuardada: () => void;
  onCancelar: () => void;
}

const inicial = (t: Terminal | null, sucursales: readonly Sucursal[]) => ({
  codigo: t?.codigo ?? '',
  nombre: t?.nombre ?? '',
  tipo: (t?.tipo ?? 'POS') as TipoTerminal,
  sucursalId: t?.sucursal.id ?? sucursales[0]?.id ?? '',
  bodegaDescargaId: t?.bodegaDescarga?.id ?? '',
  topeEfectivo: t?.topeEfectivo ? String(Number(t.topeEfectivo)) : '',
  inactividadMinutos: String(t?.inactividadMinutos ?? 5),
  estado: t?.estado ?? 'ACTIVO',
  impresoraTirillas: t?.perifericos.impresoraTirillas ?? '',
  anchoTirillaMm: String(t?.perifericos.anchoTirillaMm ?? 80),
  impresoraDocumentos: t?.perifericos.impresoraDocumentos ?? '',
  cajonMonedero: t?.perifericos.cajonMonedero ?? false,
  lectorCodigoBarras: t?.perifericos.lectorCodigoBarras ?? true,
  conBascula: Boolean(t?.perifericos.bascula),
  basculaPuerto: t?.perifericos.bascula?.puerto ?? '',
  basculaBaudios: String(t?.perifericos.bascula?.baudios ?? 9600),
});

/** RF-04 · Alta y edición de una estación con sus periféricos. */
export function FormTerminal({ terminal, sucursales, onGuardada, onCancelar }: Props) {
  const [v, setV] = useState(() => inicial(terminal, sucursales));
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const bodegas = sucursales.find((s) => s.id === v.sucursalId)?.bodegas ?? [];

  const fijar = <K extends keyof typeof v>(k: K, valor: (typeof v)[K], ...limpiar: string[]) => {
    setV((x) => ({ ...x, [k]: valor, ...(k === 'sucursalId' ? { bodegaDescargaId: '' } : {}) }));
    setErrores((x) => Object.fromEntries(Object.entries(x).filter(([c]) => c !== k && !limpiar.includes(c))));
  };
  const texto = (k: 'codigo' | 'nombre' | 'topeEfectivo' | 'inactividadMinutos' | 'impresoraTirillas' | 'impresoraDocumentos' | 'basculaPuerto', ruta: string = k) => ({
    value: v[k],
    error: errores[ruta],
    onChange: (e: { target: { value: string } }) => fijar(k, e.target.value, ruta),
  });

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setGeneral(null);
    const cuerpo = {
      nombre: v.nombre,
      tipo: v.tipo,
      sucursalId: v.sucursalId,
      bodegaDescargaId: v.bodegaDescargaId || null,
      topeEfectivo: normalizarMonto(v.topeEfectivo) || null,
      inactividadMinutos: v.inactividadMinutos,
      perifericos: {
        ...(v.impresoraTirillas.trim() ? { impresoraTirillas: v.impresoraTirillas, anchoTirillaMm: Number(v.anchoTirillaMm) } : {}),
        ...(v.impresoraDocumentos.trim() ? { impresoraDocumentos: v.impresoraDocumentos } : {}),
        cajonMonedero: v.cajonMonedero,
        lectorCodigoBarras: v.lectorCodigoBarras,
        ...(v.conBascula ? { bascula: { puerto: v.basculaPuerto, baudios: Number(v.basculaBaudios) } } : {}),
      },
    };
    const datos = terminal ? EdicionTerminal.safeParse({ ...cuerpo, estado: v.estado }) : NuevaTerminal.safeParse({ ...cuerpo, codigo: v.codigo });
    if (!datos.success) return setErrores(erroresPorCampo(datos.error.issues));
    setEnviando(true);
    try {
      await api(terminal ? `/terminales/${terminal.id}` : '/terminales', { metodo: terminal ? 'PUT' : 'POST', cuerpo: datos.data });
      onGuardada();
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      setGeneral(r.general);
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      titulo={terminal ? `Editar terminal ${terminal.codigo}` : 'Nueva terminal'}
      descripcion="Estación de trabajo, bodega que descuenta inventario, tope de efectivo y periféricos."
      icono={<MonitorCog size={18} strokeWidth={1.75} />}
      onCerrar={onCancelar}
      bloqueado={enviando}
      className="sm:max-w-2xl"
      pie={
        <>
          <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" form="form-terminal" cargando={enviando}>
            {terminal ? 'Guardar cambios' : 'Registrar terminal'}
          </Boton>
        </>
      }
    >
      <form id="form-terminal" onSubmit={(e) => void enviar(e)} noValidate className="space-y-5">
        {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-[11px] font-medium uppercase tracking-wider text-nh-muted">Identificación</legend>
          {terminal ? (
            <Campo etiqueta="Código" value={terminal.codigo} disabled ayuda="El código no cambia: lo usan las sesiones y la contingencia." />
          ) : (
            <Campo etiqueta="Código" placeholder="CAJA-02" className="[&_input]:font-mono [&_input]:uppercase" data-autofocus {...texto('codigo')} />
          )}
          <Campo etiqueta="Nombre" placeholder="Caja 2 · Mostrador" {...texto('nombre')} {...(terminal ? { 'data-autofocus': true } : {})} />
          <Selector
            etiqueta="Tipo"
            opciones={(Object.keys(TIPOS_TERMINAL) as TipoTerminal[]).map((t) => ({ valor: t, etiqueta: TIPOS_TERMINAL[t] }))}
            value={v.tipo}
            error={errores.tipo}
            onChange={(e) => fijar('tipo', e.target.value as TipoTerminal, 'topeEfectivo')}
          />
          {terminal && (
            <Selector
              etiqueta="Estado"
              opciones={[
                { valor: 'ACTIVO', etiqueta: 'Activa' },
                { valor: 'INACTIVO', etiqueta: 'Inactiva (no admite inicios de sesión)' },
              ]}
              value={v.estado}
              onChange={(e) => fijar('estado', e.target.value as 'ACTIVO' | 'INACTIVO')}
            />
          )}
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-[11px] font-medium uppercase tracking-wider text-nh-muted">Operación</legend>
          <Selector
            etiqueta="Sucursal"
            vacia={sucursales.length ? undefined : 'No hay sucursales activas'}
            opciones={sucursales.map((s) => ({ valor: s.id, etiqueta: `${s.codigo} · ${s.nombre}` }))}
            value={v.sucursalId}
            error={errores.sucursalId}
            onChange={(e) => fijar('sucursalId', e.target.value, 'bodegaDescargaId')}
          />
          <Selector
            etiqueta="Bodega de descarga"
            vacia="Sin bodega"
            opciones={bodegas.map((b) => ({ valor: b.id, etiqueta: `${b.codigo} · ${b.nombre}${b.permiteFacturacion ? '' : ' (no factura)'}` }))}
            value={v.bodegaDescargaId}
            error={errores.bodegaDescargaId}
            onChange={(e) => fijar('bodegaDescargaId', e.target.value)}
          />
          <Campo
            etiqueta={v.tipo === 'POS' ? 'Tope de efectivo en cajón (COP)' : 'Tope de efectivo (opcional)'}
            inputMode="decimal"
            placeholder="1500000"
            ayuda="Al superarlo, la caja exige una sangría."
            {...texto('topeEfectivo')}
          />
          <Campo
            etiqueta="Cierre por inactividad (minutos)"
            inputMode="numeric"
            ayuda="Cajas POS: 3 a 5 minutos (RNF-03). Aplica desde el siguiente ingreso."
            {...texto('inactividadMinutos')}
          />
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-[11px] font-medium uppercase tracking-wider text-nh-muted">Periféricos</legend>
          <Campo etiqueta="Impresora de tirillas" placeholder="EPSON TM-T20III" {...texto('impresoraTirillas', 'perifericos.impresoraTirillas')} />
          <Selector
            etiqueta="Ancho del papel"
            opciones={[
              { valor: '80', etiqueta: '80 mm' },
              { valor: '58', etiqueta: '58 mm' },
            ]}
            value={v.anchoTirillaMm}
            error={errores['perifericos.anchoTirillaMm']}
            disabled={!v.impresoraTirillas.trim()}
            onChange={(e) => fijar('anchoTirillaMm', e.target.value, 'perifericos.anchoTirillaMm')}
          />
          <Campo
            etiqueta="Impresora de documentos (carta)"
            placeholder="HP LaserJet · remisiones"
            className="sm:col-span-2"
            {...texto('impresoraDocumentos', 'perifericos.impresoraDocumentos')}
          />
          <Casilla
            etiqueta="Cajón monedero"
            descripcion="Conectado a la impresora de tirillas. Cada apertura fuera de una venta queda auditada."
            checked={v.cajonMonedero}
            error={errores['perifericos.cajonMonedero']}
            onChange={(e) => fijar('cajonMonedero', e.target.checked, 'perifericos.cajonMonedero')}
          />
          <Casilla
            etiqueta="Lector de código de barras"
            descripcion="En modo teclado (USB HID)."
            checked={v.lectorCodigoBarras}
            onChange={(e) => fijar('lectorCodigoBarras', e.target.checked)}
          />
          <Casilla
            etiqueta="Báscula electrónica"
            descripcion="Puerto serial o USB-serial para pesar productos a granel."
            className="sm:col-span-2"
            checked={v.conBascula}
            onChange={(e) => fijar('conBascula', e.target.checked, 'perifericos.bascula.puerto')}
          />
          {v.conBascula && (
            <>
              <Campo etiqueta="Puerto de la báscula" placeholder="COM3" className="[&_input]:font-mono" {...texto('basculaPuerto', 'perifericos.bascula.puerto')} />
              <Selector
                etiqueta="Velocidad (baudios)"
                opciones={BAUDIOS_BASCULA.map((b) => ({ valor: String(b), etiqueta: String(b) }))}
                value={v.basculaBaudios}
                onChange={(e) => fijar('basculaBaudios', e.target.value)}
              />
            </>
          )}
        </fieldset>
      </form>
    </Dialogo>
  );
}