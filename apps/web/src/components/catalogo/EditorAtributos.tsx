'use client';

import { Plus, Trash2 } from 'lucide-react';
import { MAX_ATRIBUTOS } from '@nohemi/contracts';
import { Boton, IconButton, cn } from '@nohemi/ui';
import { claveNueva } from './EditorPresentaciones';

export interface FilaAtributo {
  readonly clave: string;
  readonly nombre: string;
  readonly valor: string;
}

interface Props {
  filas: readonly FilaAtributo[];
  onCambiar: (filas: FilaAtributo[]) => void;
  errores: Readonly<Record<string, string>>;
  disabled: boolean;
}

/** Sugerencias frecuentes en ferretería; el usuario puede escribir cualquier otra. */
const SUGERENCIAS = ['Calibre', 'Diámetro', 'Longitud', 'Ancho', 'Espesor', 'Material', 'Color', 'Acabado', 'Amperaje', 'Voltaje', 'Potencia', 'Presión', 'Rosca', 'Norma', 'Capacidad', 'Uso'];

const entrada =
  'h-9 w-full rounded-md border bg-nh-canvas px-3 text-[13px] text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright disabled:cursor-not-allowed disabled:opacity-60';

/** Errores locales: nombre repetido (sin distinguir mayúsculas) o fila incompleta. */
export function erroresAtributos(filas: readonly FilaAtributo[]): Record<string, string> {
  const r: Record<string, string> = {};
  const vistos = new Set<string>();
  for (const f of filas) {
    const nombre = f.nombre.trim().toLocaleLowerCase('es');
    if (!nombre && !f.valor.trim()) continue;
    if (!nombre) r[`${f.clave}.nombre`] = 'Escriba el nombre';
    else if (vistos.has(nombre)) r[`${f.clave}.nombre`] = 'Especificación repetida';
    if (!f.valor.trim()) r[`${f.clave}.valor`] = 'Escriba el valor';
    vistos.add(nombre);
  }
  return r;
}

/** Filas con contenido → { Nombre: valor } para la API. */
export const atributosDeFilas = (filas: readonly FilaAtributo[]): Record<string, string> =>
  Object.fromEntries(filas.filter((f) => f.nombre.trim() || f.valor.trim()).map((f) => [f.nombre.trim(), f.valor.trim()]));

/** RF-05 · Especificaciones técnicas buscables (calibre, diámetro, amperaje…). */
export function EditorAtributos({ filas, onCambiar, errores, disabled }: Props) {
  const cambiar = (i: number, parcial: Partial<FilaAtributo>) => onCambiar(filas.map((f, n) => (n === i ? { ...f, ...parcial } : f)));
  const errorDe = (f: FilaAtributo, campo: 'nombre' | 'valor') => errores[`${f.clave}.${campo}`] ?? (campo === 'valor' ? errores[`atributos.${f.nombre.trim()}`] : undefined);

  return (
    <div className="space-y-2">
      <datalist id="sugerencias-atributos">
        {SUGERENCIAS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {filas.length === 0 && <p className="text-[13px] text-nh-muted">{disabled ? 'Sin especificaciones técnicas.' : 'Agregue las especificaciones que el cliente usa para pedir el producto.'}</p>}
      {filas.length > 0 && (
        <ul className="space-y-2">
          {filas.map((f, i) => (
            <li key={f.clave} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-start gap-2">
              <div>
                <input
                  aria-label={`Especificación ${i + 1}`}
                  list="sugerencias-atributos"
                  value={f.nombre}
                  maxLength={40}
                  disabled={disabled}
                  placeholder="Calibre"
                  onChange={(e) => cambiar(i, { nombre: e.target.value })}
                  className={cn(entrada, errorDe(f, 'nombre') ? 'border-nh-danger' : 'border-nh-border')}
                />
                {errorDe(f, 'nombre') && <p className="mt-0.5 text-[11px] text-nh-danger">{errorDe(f, 'nombre')}</p>}
              </div>
              <div>
                <input
                  aria-label={`Valor de ${f.nombre || `la especificación ${i + 1}`}`}
                  value={f.valor}
                  maxLength={80}
                  disabled={disabled}
                  placeholder="12 AWG"
                  onChange={(e) => cambiar(i, { valor: e.target.value })}
                  className={cn(entrada, errorDe(f, 'valor') ? 'border-nh-danger' : 'border-nh-border')}
                />
                {errorDe(f, 'valor') && <p className="mt-0.5 text-[11px] text-nh-danger">{errorDe(f, 'valor')}</p>}
              </div>
              {!disabled && (
                <IconButton etiqueta={`Quitar ${f.nombre || 'especificación'}`} onClick={() => onCambiar(filas.filter((_, n) => n !== i))} className="text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                  <Trash2 size={15} />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {errores.atributos && <p className="text-[12px] text-nh-danger">{errores.atributos}</p>}
      {!disabled && (
        <Boton
          variante="secundario"
          icono={<Plus size={15} />}
          disabled={filas.length >= MAX_ATRIBUTOS}
          onClick={() => onCambiar([...filas, { clave: claveNueva(), nombre: '', valor: '' }])}
        >
          Agregar especificación
        </Boton>
      )}
    </div>
  );
}