import {
  Boxes, ChartColumn, CircleHelp, Keyboard, Landmark, LayoutDashboard, type LucideIcon, Settings, ShieldCheck,
  ShoppingCart, Users, Wallet,
} from 'lucide-react';

export interface ModuloNav {
  /** Segmento de ruta: /inventario, /ventas… */
  readonly slug: string;
  readonly numero: number;
  readonly titulo: string;
  readonly descripcion: string;
  readonly icono: LucideIcon;
  readonly requerimientos: string;
  readonly hito: string;
  /** Atajo de navegación global (Alt + número). */
  readonly atajo: string;
  /** Recursos RBAC (prefijo `recurso:` del permiso) que dan acceso al módulo. */
  readonly recursos: readonly string[];
}

/** Los 7 módulos del SRS NoheMI (§3). */
export const MODULOS: readonly ModuloNav[] = [
  {
    slug: 'seguridad', numero: 1, titulo: 'Seguridad y Parámetros', icono: ShieldCheck, requerimientos: 'RF-01 – RF-04', hito: 'Hito 1.3', atajo: 'Alt+1',
    recursos: ['seguridad', 'fiscal'],
    descripcion: 'Usuarios, roles RBAC, PIN de supervisor, sedes, bodegas, consecutivos fiscales y terminales POS.',
  },
  {
    slug: 'inventario', numero: 2, titulo: 'Inventario y Compras', icono: Boxes, requerimientos: 'RF-05 – RF-11', hito: 'Hito 2', atajo: 'Alt+2',
    recursos: ['catalogo', 'costos', 'compras', 'recepcion', 'traslados', 'ajustes'],
    descripcion: 'Catálogo, unidades de medida, kits, órdenes de compra, recepción ciega, Kardex, traslados y conteos ABC.',
  },
  {
    slug: 'ventas', numero: 3, titulo: 'Ventas y POS', icono: ShoppingCart, requerimientos: 'RF-12 – RF-17', hito: 'Hito 3', atajo: 'Alt+3',
    recursos: ['cotizaciones', 'facturacion', 'despachos', 'devoluciones', 'porteria'],
    descripcion: 'Clientes y cupos, cotizaciones, preventa, facturación POS, custodia, despachos, portería y notas crédito.',
  },
  {
    slug: 'caja', numero: 4, titulo: 'Caja y Tesorería', icono: Wallet, requerimientos: 'RF-18 – RF-21', hito: 'Hito 4', atajo: 'Alt+4',
    recursos: ['caja', 'sangrias'],
    descripcion: 'Apertura de turno, pagos mixtos, sangrías, arqueo ciego y recaudos de cartera.',
  },
  {
    slug: 'cartera', numero: 5, titulo: 'Cartera y Egresos', icono: Landmark, requerimientos: 'RF-22 – RF-24', hito: 'Hito 4', atajo: 'Alt+5',
    recursos: ['finanzas'],
    descripcion: 'Gastos y caja menor, cuentas por cobrar por edades, cuentas por pagar y flujo de caja proyectado.',
  },
  {
    slug: 'nomina', numero: 6, titulo: 'Nómina y Comisiones', icono: Users, requerimientos: 'RF-25 – RF-27', hito: 'Hito 4', atajo: 'Alt+6',
    recursos: ['nomina'],
    descripcion: 'Personal, asistencia, motor de comisiones, préstamos y liquidación de nómina.',
  },
  {
    slug: 'bi', numero: 7, titulo: 'BI y Auditoría', icono: ChartColumn, requerimientos: 'RF-28 – RF-31', hito: 'Hito 4', atajo: 'Alt+7',
    recursos: ['bi', 'auditoria'],
    descripcion: 'Dashboard gerencial, rentabilidad ABC, bitácora inmutable, alertas antifraude y cierre contable.',
  },
];

export interface EnlaceUtilidad {
  readonly id: 'ayuda' | 'atajos' | 'configuracion';
  readonly titulo: string;
  readonly icono: LucideIcon;
}

export const INICIO = { href: '/', titulo: 'Inicio', icono: LayoutDashboard } as const;

export const UTILIDADES: readonly EnlaceUtilidad[] = [
  { id: 'atajos', titulo: 'Atajos de teclado', icono: Keyboard },
  { id: 'ayuda', titulo: 'Ayuda', icono: CircleHelp },
  { id: 'configuracion', titulo: 'Configuración', icono: Settings },
];

export const buscarModulo = (slug: string): ModuloNav | undefined => MODULOS.find((m) => m.slug === slug);