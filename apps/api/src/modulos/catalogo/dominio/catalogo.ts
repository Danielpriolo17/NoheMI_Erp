import { NIVELES_CATEGORIA, type PresentacionEntrada } from '@nohemi/contracts';
import { type DomainError, type Result, domainError, err, ok } from '@nohemi/domain-core';

/** RF-05 / RF-06 · Reglas del catálogo ferretero: árbol de categorías, códigos y presentaciones. */

// — Categorías —

export interface NodoCategoria {
  readonly id: string;
  readonly nombre: string;
  readonly padreId: string | null;
}

/** Ruta legible y nivel (1 = raíz) de cada categoría. */
export function rutasCategorias(nodos: readonly NodoCategoria[]): Map<string, { ruta: string; nivel: number }> {
  const porId = new Map(nodos.map((n) => [n.id, n]));
  const resultado = new Map<string, { ruta: string; nivel: number }>();
  for (const n of nodos) {
    const nombres: string[] = [];
    let actual: NodoCategoria | undefined = n;
    // El límite protege de un ciclo en datos corruptos
    for (let i = 0; actual && i < 10; i++) {
      nombres.unshift(actual.nombre);
      actual = actual.padreId ? porId.get(actual.padreId) : undefined;
    }
    resultado.set(n.id, { ruta: nombres.join(' › '), nivel: nombres.length });
  }
  return resultado;
}

/** Ids de todas las subcategorías (a cualquier profundidad) de `id`. */
export function descendientes(id: string, nodos: readonly NodoCategoria[]): Set<string> {
  const hijos = new Map<string, string[]>();
  for (const n of nodos) if (n.padreId) hijos.set(n.padreId, [...(hijos.get(n.padreId) ?? []), n.id]);
  const res = new Set<string>();
  const pendientes = [...(hijos.get(id) ?? [])];
  while (pendientes.length) {
    const h = pendientes.pop() as string;
    if (res.has(h)) continue;
    res.add(h);
    pendientes.push(...(hijos.get(h) ?? []));
  }
  return res;
}

export function validarUbicacionCategoria(
  padreId: string | null,
  nodos: readonly (NodoCategoria & { readonly activa: boolean })[],
  idPropio: string | null,
): Result<void, DomainError> {
  if (!padreId) return ok(undefined);
  const padre = nodos.find((n) => n.id === padreId);
  if (!padre) return err(domainError('NO_ENCONTRADO', 'La categoría superior no existe'));
  if (!padre.activa) return err(domainError('VALIDACION', 'La categoría superior está inactiva'));
  if (idPropio && (padreId === idPropio || descendientes(idPropio, nodos).has(padreId))) {
    return err(domainError('VALIDACION', 'Una categoría no puede quedar dentro de sí misma ni de sus subcategorías'));
  }
  const nivelPadre = rutasCategorias(nodos).get(padreId)?.nivel ?? 1;
  // La categoría (y sus subcategorías, si se mueve) no puede superar NIVELES_CATEGORIA
  const profundidadPropia = idPropio ? Math.max(0, ...[...descendientes(idPropio, nodos)].map((d) => profundidad(d, idPropio, nodos))) : 0;
  if (nivelPadre + 1 + profundidadPropia > NIVELES_CATEGORIA) {
    return err(domainError('VALIDACION', `El árbol admite máximo ${NIVELES_CATEGORIA} niveles (categoría › subcategoría › línea)`));
  }
  return ok(undefined);
}

/** Niveles de `id` por debajo de `raiz`. */
function profundidad(id: string, raiz: string, nodos: readonly NodoCategoria[]): number {
  const porId = new Map(nodos.map((n) => [n.id, n]));
  let d = 0;
  let actual = porId.get(id);
  while (actual && actual.id !== raiz && d < 10) {
    d++;
    actual = actual.padreId ? porId.get(actual.padreId) : undefined;
  }
  return d;
}

// — Productos —

export interface ContextoProducto {
  readonly categoria: { readonly activa: boolean } | null;
  /** undefined = el producto no tiene marca. */
  readonly marca: { readonly activa: boolean } | null | undefined;
  readonly impuesto: { readonly activo: boolean } | null;
  readonly unidadesExistentes: ReadonlySet<string>;
  /** Códigos enviados que ya pertenecen a OTRO producto (código → SKU del dueño). */
  readonly codigosAjenos: ReadonlyMap<string, string>;
  /** Códigos enviados que coinciden con el SKU de otro producto (lectura ambigua en el escáner). */
  readonly codigosComoSkuAjeno: readonly string[];
  /** El SKU del producto coincide con un código de barras de otro producto. */
  readonly skuEsCodigoAjeno?: boolean;
}

export function validarProducto(
  d: { readonly presentaciones: readonly Pick<PresentacionEntrada, 'unidadId'>[]; readonly controlaSerie: boolean; readonly esKit?: boolean },
  ctx: ContextoProducto,
): Result<void, DomainError> {
  if (!ctx.categoria) return err(domainError('NO_ENCONTRADO', 'La categoría no existe'));
  if (!ctx.categoria.activa) return err(domainError('VALIDACION', 'La categoría está inactiva'));
  if (ctx.marca === null) return err(domainError('NO_ENCONTRADO', 'La marca no existe'));
  if (ctx.marca && !ctx.marca.activa) return err(domainError('VALIDACION', 'La marca está inactiva'));
  if (!ctx.impuesto) return err(domainError('NO_ENCONTRADO', 'El impuesto no existe'));
  if (!ctx.impuesto.activo) return err(domainError('VALIDACION', 'El impuesto está inactivo'));
  if (d.presentaciones.some((p) => !ctx.unidadesExistentes.has(p.unidadId))) {
    return err(domainError('NO_ENCONTRADO', 'Una de las unidades de medida no existe'));
  }
  if (d.esKit && d.controlaSerie) return err(domainError('VALIDACION', 'Un kit no controla número de serie: lo controlan sus componentes'));
  const [codigo, dueno] = [...ctx.codigosAjenos.entries()][0] ?? [];
  if (codigo) return err(domainError('DUPLICADO', `El código ${codigo} ya pertenece al producto ${dueno}`, { codigo }));
  const comoSku = ctx.codigosComoSkuAjeno[0];
  if (comoSku) return err(domainError('DUPLICADO', `El código ${comoSku} es el SKU de otro producto: el escáner no podría distinguirlos`, { codigo: comoSku }));
  if (ctx.skuEsCodigoAjeno) return err(domainError('DUPLICADO', 'El SKU coincide con el código de barras de otro producto'));
  return ok(undefined);
}

// — Edición de presentaciones —

export interface PresentacionActual {
  readonly id: string;
  readonly unidadId: string;
  readonly factor: string;
  readonly esBase: boolean;
  readonly enUso: boolean;
  readonly codigos: readonly string[];
}

export interface PlanPresentaciones {
  readonly crear: readonly PresentacionEntradaNormalizada[];
  readonly actualizar: readonly (PresentacionEntradaNormalizada & { readonly id: string })[];
  /** Las que no vienen en la edición se inactivan (nunca se borran). */
  readonly inactivar: readonly string[];
  readonly codigosEliminar: readonly string[];
  readonly codigosCrear: readonly { readonly codigo: string; readonly presentacionId: string | null; readonly indice: number }[];
}

export type PresentacionEntradaNormalizada = Omit<Required<PresentacionEntrada>, 'id' | 'codigos' | 'estado'> & {
  readonly id?: string;
  readonly estado: 'ACTIVO' | 'INACTIVO';
  readonly codigos: readonly string[];
};

const mismoNumero = (a: string, b: string) => Number(a) === Number(b);

/**
 * Compara las presentaciones actuales con las enviadas: la base no se inactiva ni
 * cambia su factor, y una presentación ya usada en documentos no cambia de factor.
 */
export function planificarPresentaciones(
  actuales: readonly PresentacionActual[],
  nuevas: readonly PresentacionEntradaNormalizada[],
): Result<PlanPresentaciones, DomainError> {
  const porId = new Map(actuales.map((a) => [a.id, a]));
  const actualizar: (PresentacionEntradaNormalizada & { id: string })[] = [];
  const crear: PresentacionEntradaNormalizada[] = [];
  for (const n of nuevas) {
    if (!n.id) {
      if (actuales.some((a) => a.unidadId === n.unidadId)) {
        return err(domainError('VALIDACION', 'Esa unidad ya tiene una presentación (actívela en lugar de crear otra)'));
      }
      crear.push(n);
      continue;
    }
    const a = porId.get(n.id);
    if (!a) return err(domainError('NO_ENCONTRADO', 'Una de las presentaciones no pertenece al producto'));
    if (a.unidadId !== n.unidadId) return err(domainError('VALIDACION', 'No se puede cambiar la unidad de una presentación existente'));
    if (a.esBase && (n.estado !== 'ACTIVO' || !mismoNumero(n.factor, '1'))) {
      return err(domainError('VALIDACION', 'La presentación de la unidad base no se puede inactivar ni cambiar de factor'));
    }
    if (a.enUso && !mismoNumero(a.factor, n.factor)) {
      return err(domainError('VALIDACION', 'Esa presentación ya se usó en documentos: su factor no se puede cambiar'));
    }
    actualizar.push({ ...n, id: n.id });
  }
  const enviadas = new Set(nuevas.flatMap((n) => (n.id ? [n.id] : [])));
  const omitidas = actuales.filter((a) => !enviadas.has(a.id));
  if (omitidas.some((a) => a.esBase)) return err(domainError('VALIDACION', 'La presentación de la unidad base no se puede quitar'));

  const codigosActuales = new Map(actuales.flatMap((a) => a.codigos.map((c) => [c, a.id] as const)));
  const codigosNuevos = new Map<string, { presentacionId: string | null; indice: number }>();
  nuevas.forEach((n, indice) => n.codigos.forEach((c) => codigosNuevos.set(c, { presentacionId: n.id ?? null, indice })));
  // Un código que cambia de presentación se elimina y se vuelve a crear
  const codigosEliminar = [...codigosActuales.entries()].filter(([c, p]) => codigosNuevos.get(c)?.presentacionId !== p).map(([c]) => c);
  const codigosCrear = [...codigosNuevos.entries()]
    .filter(([c, n]) => codigosActuales.get(c) === undefined || codigosActuales.get(c) !== n.presentacionId)
    .map(([codigo, n]) => ({ codigo, ...n }));

  return ok({ crear, actualizar, inactivar: omitidas.map((o) => o.id), codigosEliminar, codigosCrear });
}

// — Edición restringida (matriz RBAC: catalogo "E*" del bodeguero) —

export interface VistaEditable {
  readonly nombre: string;
  readonly descripcion: string | null;
  readonly referenciaFabricante: string | null;
  readonly marcaId: string | null;
  readonly categoriaId: string;
  readonly impuestoId: string | null;
  readonly atributos: Readonly<Record<string, string>>;
  readonly controlaSerie: boolean;
  readonly garantiaDias: number;
  readonly estado: string;
  readonly presentaciones: readonly { readonly id?: string; readonly unidadId: string; readonly factor: string; readonly esCompra: boolean; readonly esVenta: boolean; readonly predeterminadaVenta: boolean; readonly estado: string }[];
}

const ETIQUETAS: Readonly<Record<keyof Omit<VistaEditable, 'presentaciones'>, string>> = {
  nombre: 'nombre',
  descripcion: 'descripción',
  referenciaFabricante: 'referencia del fabricante',
  marcaId: 'marca',
  categoriaId: 'categoría',
  impuestoId: 'impuesto',
  atributos: 'especificaciones técnicas',
  controlaSerie: 'control de serie',
  garantiaDias: 'garantía',
  estado: 'estado',
};

const firmaPresentacion = (p: VistaEditable['presentaciones'][number]) =>
  `${p.id ?? 'nueva'}|${p.unidadId}|${Number(p.factor)}|${p.esCompra}|${p.esVenta}|${p.predeterminadaVenta}|${p.estado}`;

/**
 * Con edición de alcance PROPIO solo se modifican datos logísticos: códigos de barras,
 * peso y volumen. Devuelve los campos comerciales que se intentó cambiar.
 */
export function camposComercialesModificados(actual: VistaEditable, nuevo: VistaEditable): string[] {
  const cambios = (Object.keys(ETIQUETAS) as (keyof typeof ETIQUETAS)[])
    .filter((k) => JSON.stringify(ordenar(actual[k])) !== JSON.stringify(ordenar(nuevo[k])))
    .map((k) => ETIQUETAS[k]);
  const pa = actual.presentaciones.map(firmaPresentacion).sort().join(';');
  const pn = nuevo.presentaciones.map(firmaPresentacion).sort().join(';');
  return pa === pn ? cambios : [...cambios, 'presentaciones'];
}

const ordenar = (v: unknown): unknown =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v;