'use client';

import { type FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, BadgeCheck, Building2, CheckCircle2, Handshake, Landmark, Save } from 'lucide-react';
import {
  EdicionProveedor, IdProveedorCreado, NOMBRES_REGIMEN, NOMBRES_TIPO_IDENTIFICACION, NuevoProveedor, type ProveedorDetalle, RESPONSABILIDADES_FISCALES,
  type RegimenTributario, type TipoIdentificacion,
} from '@nohemi/contracts';
import { Alerta, Boton, Campo, Card, Casilla, Kbd, Selector } from '@nohemi/ui';
import { useAtajos } from '@/hooks/UseAtajos';
import { api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { digitoVerificacion } from '@/lib/compras';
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
  plazoDias: string;
  tiempoEntregaDias: string;
  descuentoPactadoPct: string;
  prontoPagoPct: string;
  prontoPagoDias: string;
  estado: 'ACTIVO' | 'INACTIVO';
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
  plazoDias: '0',
  tiempoEntregaDias: '0',
  descuentoPactadoPct: '0',
  prontoPagoPct: '0',
  prontoPagoDias: '0',
  estado: 'ACTIVO',
};

const desdeDetalle = (p: ProveedorDetalle): Valores => ({
  tipoIdentificacion: p.tipoIdentificacion,
  numeroIdentificacion: p.numeroIdentificacion,
  razonSocial: p.razonSocial,
  email: p.email ?? '',
  telefono: p.telefono ?? '',
  direccion: p.direccion ?? '',
  ciudad: p.ciudad ?? '',
  regimen: p.regimen ?? '',
  responsabilidadesFiscales: p.responsabilidadesFiscales,
  plazoDias: String(p.plazoDias),
  tiempoEntregaDias: String(p.tiempoEntregaDias),
  descuentoPactadoPct: p.descuentoPactadoPct,
  prontoPagoPct: p.prontoPagoPct,
  prontoPagoDias: String(p.prontoPagoDias),
  estado: p.estado,
});

const decimal = (v: string) => v.trim().replace(',', '.');

/** RF-08 · Alta y edición del proveedor. La identificación no se edita: el tercero es único por ella. */
export function FormProveedor({ proveedor, soloLectura = false, onGuardado }: { proveedor?: ProveedorDetalle; soloLectura?: boolean; onGuardado?: () => void }) {
  const router = useRouter();
  const nuevo = !proveedor;
  const [v, setV] = useState<Valores>(() => (proveedor ? desdeDetalle(proveedor) : VACIO));
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const cambiar = <K extends keyof Valores>(k: K, valor: Valores[K]) => {
    setV((x) => ({ ...x, [k]: valor }));
    setGuardado(false);
  };

  const esNit = v.tipoIdentificacion === 'NIT';
  const nitDigitado = v.numeroIdentificacion.split('-')[0] ?? '';
  const dv = esNit ? digitoVerificacion(nitDigitado) : null;

  const guardar = async (e?: FormEvent) => {
    e?.preventDefault();
    if (enviando || soloLectura) return;
    setGeneral(null);
    const comunes = {
      razonSocial: v.razonSocial,
      email: v.email,
      telefono: v.telefono,
      direccion: v.direccion,
      ciudad: v.ciudad,
      regimen: v.regimen || null,
      responsabilidadesFiscales: v.responsabilidadesFiscales,
      plazoDias: v.plazoDias || '0',
      tiempoEntregaDias: v.tiempoEntregaDias || '0',
      descuentoPactadoPct: decimal(v.descuentoPactadoPct) || '0',
      prontoPagoPct: decimal(v.prontoPagoPct) || '0',
      prontoPagoDias: v.prontoPagoDias || '0',
    };
    const datos = nuevo
      ? NuevoProveedor.safeParse({ ...comunes, tipoIdentificacion: v.tipoIdentificacion, numeroIdentificacion: v.numeroIdentificacion })
      : EdicionProveedor.safeParse({ ...comunes, estado: v.estado });
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      setGeneral('Revise los campos marcados.');
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      if (nuevo) {
        const r = await api('/compras/proveedores', { metodo: 'POST', cuerpo: datos.data, esquema: IdProveedorCreado });
        router.push(`/inventario/proveedores/${r.id}?creado=1`);
        return;
      }
      await api(`/compras/proveedores/${proveedor.id}`, { metodo: 'PUT', cuerpo: datos.data });
      setGuardado(true);
      onGuardado?.();
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      setGeneral(r.general ?? 'Revise los campos marcados.');
    }
    setEnviando(false);
  };

  useAtajos({ 'ctrl+s': () => void guardar() });
  const numeros = (k: keyof Valores) => (e: { target: { value: string } }) => cambiar(k, e.target.value.replace(/\D/g, '') as never);

  return (
    <form onSubmit={(e) => void guardar(e)} noValidate className="space-y-5">
      {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
      {guardado && <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>Cambios guardados.</Alerta>}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card icono={<BadgeCheck size={20} strokeWidth={1.75} />} titulo="Identificación tributaria" descripcion={nuevo ? 'Única por tercero. El DV del NIT se calcula y se verifica.' : 'No se edita: el tercero puede ser también cliente.'}>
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
              error={errores.numeroIdentificacion ?? errores.dv}
              ayuda={esNit ? (dv !== null ? `Dígito de verificación: ${dv}` : 'Entre 6 y 15 dígitos') : undefined}
              onChange={(e) => cambiar('numeroIdentificacion', e.target.value)}
              className="[&_input]:font-mono"
            />
          </div>
        </Card>

        <Card icono={<Building2 size={20} strokeWidth={1.75} />} titulo="Razón social y contacto">
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Razón social" value={v.razonSocial} error={errores.razonSocial} disabled={soloLectura} className="sm:col-span-2" onChange={(e) => cambiar('razonSocial', e.target.value)} />
            <Campo etiqueta="Correo de pedidos" type="email" value={v.email} error={errores.email} disabled={soloLectura} onChange={(e) => cambiar('email', e.target.value)} />
            <Campo etiqueta="Teléfono" value={v.telefono} error={errores.telefono} disabled={soloLectura} onChange={(e) => cambiar('telefono', e.target.value)} />
            <Campo etiqueta="Dirección" value={v.direccion} error={errores.direccion} disabled={soloLectura} onChange={(e) => cambiar('direccion', e.target.value)} />
            <Campo etiqueta="Ciudad" value={v.ciudad} error={errores.ciudad} disabled={soloLectura} onChange={(e) => cambiar('ciudad', e.target.value)} />
          </div>
        </Card>

        <Card icono={<Landmark size={20} strokeWidth={1.75} />} titulo="Información tributaria" descripcion="Según el RUT del proveedor. Se usará para retenciones en Cuentas por Pagar.">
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

        <Card icono={<Handshake size={20} strokeWidth={1.75} />} titulo="Condiciones comerciales" descripcion="El descuento pactado se propone en cada orden de compra.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo etiqueta="Plazo de pago (días)" inputMode="numeric" value={v.plazoDias} error={errores.plazoDias} disabled={soloLectura} onChange={numeros('plazoDias')} className="[&_input]:font-mono" />
            <Campo
              etiqueta="Tiempo de entrega (días)"
              inputMode="numeric"
              value={v.tiempoEntregaDias}
              error={errores.tiempoEntregaDias}
              ayuda="Fija la fecha esperada de la OC"
              disabled={soloLectura}
              onChange={numeros('tiempoEntregaDias')}
              className="[&_input]:font-mono"
            />
            <Campo
              etiqueta="Descuento pactado (%)"
              inputMode="decimal"
              value={v.descuentoPactadoPct}
              error={errores.descuentoPactadoPct}
              disabled={soloLectura}
              onChange={(e) => cambiar('descuentoPactadoPct', e.target.value)}
              className="[&_input]:font-mono"
            />
            <div className="grid grid-cols-2 gap-3">
              <Campo
                etiqueta="Pronto pago (%)"
                inputMode="decimal"
                value={v.prontoPagoPct}
                error={errores.prontoPagoPct}
                disabled={soloLectura}
                onChange={(e) => cambiar('prontoPagoPct', e.target.value)}
                className="[&_input]:font-mono"
              />
              <Campo
                etiqueta="Si paga en (días)"
                inputMode="numeric"
                value={v.prontoPagoDias}
                error={errores.prontoPagoDias}
                disabled={soloLectura}
                onChange={numeros('prontoPagoDias')}
                className="[&_input]:font-mono"
              />
            </div>
            {!nuevo && (
              <Casilla
                etiqueta="Proveedor activo (se le pueden emitir órdenes de compra)"
                checked={v.estado === 'ACTIVO'}
                disabled={soloLectura}
                onChange={(e) => cambiar('estado', e.target.checked ? 'ACTIVO' : 'INACTIVO')}
                className="sm:col-span-2"
              />
            )}
          </div>
        </Card>
      </div>

      {!soloLectura && (
        <div className="flex justify-end">
          <Boton type="submit" icono={<Save size={15} />} cargando={enviando}>
            {nuevo ? 'Crear proveedor' : 'Guardar cambios'}
            <Kbd className="ml-1 hidden border-white/30 bg-white/10 text-white sm:inline-flex">{etiquetaCombo('ctrl+s')}</Kbd>
          </Boton>
        </div>
      )}
    </form>
  );
}