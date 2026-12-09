import {
  type PresentacionActual, type PresentacionEntradaNormalizada, type VistaEditable, camposComercialesModificados, descendientes, planificarPresentaciones,
  rutasCategorias, validarProducto, validarUbicacionCategoria,
} from './catalogo';

const codigo = (r: { ok: boolean; error?: { codigo: string } }) => (r.ok ? 'OK' : r.error?.codigo);

describe('Árbol de categorías', () => {
  const nodos = [
    { id: 'ele', nombre: 'Eléctricos', padreId: null, activa: true },
    { id: 'cab', nombre: 'Cables', padreId: 'ele', activa: true },
    { id: 'enc', nombre: 'Encauchetados', padreId: 'cab', activa: true },
    { id: 'pin', nombre: 'Pinturas', padreId: null, activa: false },
    { id: 'her', nombre: 'Herramientas', padreId: null, activa: true },
    { id: 'man', nombre: 'Manuales', padreId: 'her', activa: true },
  ];

  it('calcula ruta y nivel', () => {
    const r = rutasCategorias(nodos);
    expect(r.get('enc')).toEqual({ ruta: 'Eléctricos › Cables › Encauchetados', nivel: 3 });
    expect(r.get('ele')?.nivel).toBe(1);
    expect([...descendientes('ele', nodos)].sort()).toEqual(['cab', 'enc']);
  });

  it('limita a 3 niveles, exige padre activo y evita ciclos', () => {
    expect(codigo(validarUbicacionCategoria(null, nodos, null))).toBe('OK');
    expect(codigo(validarUbicacionCategoria('cab', nodos, null))).toBe('OK');
    expect(codigo(validarUbicacionCategoria('enc', nodos, null))).toBe('VALIDACION');
    expect(codigo(validarUbicacionCategoria('pin', nodos, null))).toBe('VALIDACION');
    expect(codigo(validarUbicacionCategoria('nada', nodos, null))).toBe('NO_ENCONTRADO');
    expect(codigo(validarUbicacionCategoria('enc', nodos, 'ele'))).toBe('VALIDACION');
    expect(codigo(validarUbicacionCategoria('cab', nodos, 'cab'))).toBe('VALIDACION');
    // Mover "Herramientas" (con un nivel debajo) bajo "Cables" dejaría 4 niveles
    expect(codigo(validarUbicacionCategoria('cab', nodos, 'her'))).toBe('VALIDACION');
    expect(codigo(validarUbicacionCategoria('ele', nodos, 'her'))).toBe('OK');
  });
});

describe('Validación de productos', () => {
  const ctx = {
    categoria: { activa: true },
    marca: undefined,
    impuesto: { activo: true },
    unidadesExistentes: new Set(['M', 'ROLLO']),
    codigosAjenos: new Map<string, string>(),
    codigosComoSkuAjeno: [],
  };
  const datos = { presentaciones: [{ unidadId: 'M' }, { unidadId: 'ROLLO' }], controlaSerie: false };

  it('acepta un producto coherente', () => {
    expect(codigo(validarProducto(datos, ctx))).toBe('OK');
    expect(codigo(validarProducto(datos, { ...ctx, marca: { activa: true } }))).toBe('OK');
  });

  it('rechaza maestros inexistentes o inactivos', () => {
    expect(codigo(validarProducto(datos, { ...ctx, categoria: null }))).toBe('NO_ENCONTRADO');
    expect(codigo(validarProducto(datos, { ...ctx, categoria: { activa: false } }))).toBe('VALIDACION');
    expect(codigo(validarProducto(datos, { ...ctx, marca: null }))).toBe('NO_ENCONTRADO');
    expect(codigo(validarProducto(datos, { ...ctx, marca: { activa: false } }))).toBe('VALIDACION');
    expect(codigo(validarProducto(datos, { ...ctx, impuesto: null }))).toBe('NO_ENCONTRADO');
    expect(codigo(validarProducto(datos, { ...ctx, impuesto: { activo: false } }))).toBe('VALIDACION');
    expect(codigo(validarProducto({ ...datos, presentaciones: [{ unidadId: 'X' }] }, ctx))).toBe('NO_ENCONTRADO');
    expect(codigo(validarProducto({ ...datos, controlaSerie: true, esKit: true }, ctx))).toBe('VALIDACION');
  });

  it('garantiza códigos inequívocos para el escáner', () => {
    const ajeno = validarProducto(datos, { ...ctx, codigosAjenos: new Map([['7702004000019', 'CAB-10']]) });
    expect(!ajeno.ok && ajeno.error).toMatchObject({ codigo: 'DUPLICADO', mensaje: expect.stringContaining('CAB-10') });
    expect(codigo(validarProducto(datos, { ...ctx, codigosComoSkuAjeno: ['TOR-01'] }))).toBe('DUPLICADO');
    expect(codigo(validarProducto(datos, { ...ctx, skuEsCodigoAjeno: true }))).toBe('DUPLICADO');
  });
});

describe('Edición de presentaciones (RF-06)', () => {
  const base: PresentacionActual = { id: 'p-m', unidadId: 'M', factor: '1', esBase: true, enUso: false, codigos: ['CAB12'] };
  const rollo: PresentacionActual = { id: 'p-r', unidadId: 'ROLLO', factor: '100', esBase: false, enUso: true, codigos: ['7702004000019'] };
  const n = (p: Partial<PresentacionEntradaNormalizada>): PresentacionEntradaNormalizada => ({
    unidadId: 'M',
    factor: '1',
    esCompra: false,
    esVenta: true,
    predeterminadaVenta: false,
    estado: 'ACTIVO',
    codigos: [],
    ...p,
  });

  it('crea, actualiza, inactiva las omitidas y mueve códigos entre presentaciones', () => {
    const r = planificarPresentaciones(
      [base, { ...rollo, enUso: false }],
      [n({ id: 'p-m', codigos: ['CAB12', '7702004000019'] }), n({ unidadId: 'CAJA', factor: '500', codigos: ['CAJA500'] })],
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.inactivar).toEqual(['p-r']);
    expect(r.value.crear.map((c) => c.unidadId)).toEqual(['CAJA']);
    expect(r.value.codigosEliminar).toEqual(['7702004000019']);
    expect(r.value.codigosCrear).toEqual([
      { codigo: '7702004000019', presentacionId: 'p-m', indice: 0 },
      { codigo: 'CAJA500', presentacionId: null, indice: 1 },
    ]);
  });

  it('protege la presentación base y el factor de las ya usadas', () => {
    expect(codigo(planificarPresentaciones([base, rollo], [n({ id: 'p-m', estado: 'INACTIVO' }), n({ id: 'p-r', unidadId: 'ROLLO', factor: '100' })]))).toBe('VALIDACION');
    expect(codigo(planificarPresentaciones([base, rollo], [n({ id: 'p-m', factor: '2' }), n({ id: 'p-r', unidadId: 'ROLLO', factor: '100' })]))).toBe('VALIDACION');
    expect(codigo(planificarPresentaciones([base, rollo], [n({ id: 'p-r', unidadId: 'ROLLO', factor: '100' })]))).toBe('VALIDACION');
    expect(codigo(planificarPresentaciones([base, rollo], [n({ id: 'p-m' }), n({ id: 'p-r', unidadId: 'ROLLO', factor: '50' })]))).toBe('VALIDACION');
    expect(codigo(planificarPresentaciones([base, rollo], [n({ id: 'p-m' }), n({ id: 'p-r', unidadId: 'ROLLO', factor: '100.000' })]))).toBe('OK');
    expect(codigo(planificarPresentaciones([base, rollo], [n({ id: 'p-m' }), n({ id: 'p-r', unidadId: 'CAJA', factor: '100' })]))).toBe('VALIDACION');
    expect(codigo(planificarPresentaciones([base, rollo], [n({ id: 'p-m' }), n({ id: 'p-r', unidadId: 'ROLLO', factor: '100' }), n({ unidadId: 'ROLLO', factor: '50' })]))).toBe('VALIDACION');
    expect(codigo(planificarPresentaciones([base], [n({ id: 'otra' })]))).toBe('NO_ENCONTRADO');
  });
});

describe('Edición restringida a datos logísticos', () => {
  const vista: VistaEditable = {
    nombre: 'Cable encauchetado 3x12',
    descripcion: null,
    referenciaFabricante: 'CE-312',
    marcaId: 'm1',
    categoriaId: 'c1',
    impuestoId: 'i1',
    atributos: { Calibre: '12 AWG', Hilos: '3' },
    controlaSerie: false,
    garantiaDias: 0,
    estado: 'ACTIVO',
    presentaciones: [{ id: 'p-m', unidadId: 'M', factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, estado: 'ACTIVO' }],
  };

  it('permite cambios logísticos y detecta los comerciales', () => {
    expect(camposComercialesModificados(vista, { ...vista, atributos: { Hilos: '3', Calibre: '12 AWG' } })).toEqual([]);
    expect(camposComercialesModificados(vista, { ...vista, nombre: 'Otro', impuestoId: 'i2' })).toEqual(['nombre', 'impuesto']);
    const otraPresentacion = { ...vista, presentaciones: [...vista.presentaciones, { unidadId: 'ROLLO', factor: '100', esCompra: true, esVenta: false, predeterminadaVenta: false, estado: 'ACTIVO' }] };
    expect(camposComercialesModificados(vista, otraPresentacion)).toEqual(['presentaciones']);
  });
});