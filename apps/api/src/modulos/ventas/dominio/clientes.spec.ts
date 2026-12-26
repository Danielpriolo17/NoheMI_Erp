import { type DatosCredito, evaluarCredito, listaParaSegmento, permisosSobreCliente, validarPedidoCredito } from './clientes';

const base: DatosCredito = {
  activo: true,
  cupo: '5000000',
  plazoDias: 30,
  diasGracia: 5,
  bloqueoManual: null,
  utilizado: '0',
  vencido: { facturas: 0, saldo: '0', diasMoraMax: 0 },
};

describe('evaluarCredito (RF-12, RF-23)', () => {
  it('con cupo libre puede comprar a crédito y calcula el disponible', () => {
    const c = evaluarCredito({ ...base, utilizado: '1250000.50' });
    expect(c).toMatchObject({ estado: 'DISPONIBLE', cupo: '5000000.00', utilizado: '1250000.50', disponible: '3749999.50', puedeVenderCredito: true, motivo: null, alerta: null });
  });

  it('avisa sin bloquear cuando el cupo usado llega al 80 %', () => {
    const c = evaluarCredito({ ...base, utilizado: '4100000' });
    expect(c.estado).toBe('DISPONIBLE');
    expect(c.alerta).toBe('Ha usado el 82 % del cupo');
  });

  it('el cupo usado por completo (o excedido) queda agotado y el disponible nunca es negativo', () => {
    const c = evaluarCredito({ ...base, utilizado: '5300000' });
    expect(c).toMatchObject({ estado: 'AGOTADO', disponible: '0.00', puedeVenderCredito: false });
    expect(c.motivo).toContain('Cupo agotado');
  });

  it('sin cupo el cliente es de contado', () => {
    const c = evaluarCredito({ ...base, cupo: '0', plazoDias: 0, diasGracia: 0 });
    expect(c).toMatchObject({ estado: 'CONTADO', puedeVenderCredito: false });
  });

  it('las facturas vencidas dentro de los días de gracia solo generan alerta', () => {
    const c = evaluarCredito({ ...base, utilizado: '800000', vencido: { facturas: 1, saldo: '800000', diasMoraMax: 5 } });
    expect(c.estado).toBe('DISPONIBLE');
    expect(c.puedeVenderCredito).toBe(true);
    expect(c.alerta).toContain('1 factura vencida');
    expect(c.alerta).toContain('se bloquea en 1 día');
  });

  it('la mora por encima de los días de gracia bloquea la venta a crédito aunque haya cupo', () => {
    const c = evaluarCredito({ ...base, utilizado: '900000', vencido: { facturas: 2, saldo: '900000', diasMoraMax: 6 } });
    expect(c).toMatchObject({ estado: 'BLOQUEADO_MORA', puedeVenderCredito: false, disponible: '4100000.00', alerta: null });
    expect(c.motivo).toContain('2 facturas vencidas');
    expect(c.motivo).toContain('6 días de mora (gracia: 5 días)');
  });

  it('el bloqueo de cartera prevalece sobre la mora y el cupo; inactivo prevalece sobre todo', () => {
    const moroso = { ...base, vencido: { facturas: 1, saldo: '10', diasMoraMax: 90 } };
    expect(evaluarCredito({ ...moroso, bloqueoManual: 'Cheque devuelto' })).toMatchObject({ estado: 'BLOQUEADO_MANUAL', motivo: 'Crédito suspendido por cartera: Cheque devuelto' });
    expect(evaluarCredito({ ...moroso, bloqueoManual: 'Cheque devuelto', activo: false }).estado).toBe('INACTIVO');
  });
});

describe('validarPedidoCredito', () => {
  it('aprueba hasta el disponible y rechaza lo que lo supera con el motivo', () => {
    const c = evaluarCredito({ ...base, utilizado: '4000000' });
    expect(validarPedidoCredito(c, '1000000')).toEqual({ aprobado: true, motivo: null });
    const r = validarPedidoCredito(c, '1000000.01');
    expect(r.aprobado).toBe(false);
    expect(r.motivo).toContain('supera el cupo disponible');
  });

  it('un cliente bloqueado no compra a crédito por ningún valor', () => {
    const c = evaluarCredito({ ...base, bloqueoManual: 'Acuerdo de pago incumplido' });
    expect(validarPedidoCredito(c, '1')).toEqual({ aprobado: false, motivo: 'Crédito suspendido por cartera: Acuerdo de pago incumplido' });
  });
});

describe('permisosSobreCliente (matriz RBAC)', () => {
  const cliente = { vendedorId: 'v1', creadoPorId: 'c1' };
  it('cartera (contador) gestiona ficha y condiciones; levanta bloqueos con finanzas:aprobar', () => {
    const p = permisosSobreCliente({ usuarioId: 'x', permisos: { 'finanzas:editar': 'GLOBAL', 'finanzas:aprobar': 'GLOBAL' } }, cliente);
    expect(p).toEqual({ editarFicha: true, editarCondiciones: true, bloquear: true, desbloquear: true });
  });

  it('el vendedor (E*) edita solo la ficha de sus clientes, nunca las condiciones', () => {
    const permisos = { 'cotizaciones:editar': 'PROPIO', 'finanzas:leer': 'PROPIO' } as const;
    expect(permisosSobreCliente({ usuarioId: 'v1', permisos }, cliente)).toEqual({ editarFicha: true, editarCondiciones: false, bloquear: false, desbloquear: false });
    expect(permisosSobreCliente({ usuarioId: 'otro', permisos }, cliente).editarFicha).toBe(false);
  });

  it('el cajero edita la ficha solo de los clientes que él creó', () => {
    const permisos = { 'facturacion:crear': 'GLOBAL' } as const;
    expect(permisosSobreCliente({ usuarioId: 'c1', permisos }, cliente).editarFicha).toBe(true);
    expect(permisosSobreCliente({ usuarioId: 'v1', permisos }, cliente).editarFicha).toBe(false);
  });
});

describe('listaParaSegmento', () => {
  const listas = [
    { id: 'm', codigo: 'MOSTRADOR', segmento: 'MOSTRADOR' as const, predeterminada: true },
    { id: 'c2', codigo: 'CONTRATISTA_B', segmento: 'CONTRATISTA' as const, predeterminada: false },
    { id: 'c1', codigo: 'CONTRATISTA', segmento: 'CONTRATISTA' as const, predeterminada: false },
  ];
  it('sugiere la lista del segmento y, si no hay, la predeterminada', () => {
    expect(listaParaSegmento('CONTRATISTA', listas)?.id).toBe('c1');
    expect(listaParaSegmento('INSTITUCIONAL', listas)?.id).toBe('m');
  });
});