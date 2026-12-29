# NoheMI — ERP + POS Ferretero

Monorepo (Turborepo + pnpm) del sistema integral ERP/POS para ferretería y centro de materiales
de construcción descrito en el SRS **NoheMI** (RF-01…RF-31, RNF-01…RNF-06, CB-01…CB-07).

## Estado

| Hito | Entregable | Estado |
|---|---|---|
| 1.1 | Monorepo, ERD completo (114 tablas, 7 módulos), invariantes en PostgreSQL, núcleo de dominio | ✅ |
| 1.2 | App Shell Next.js + Tailwind (Enterprise DevTools Dark UI) | ⏳ |
| 1.3 | Módulo 1 en NestJS: Auth Argon2id, RBAC + enmascaramiento, PIN supervisor, consecutivos, auditoría | ⏳ |

## Estructura

```
nohemi/
├─ apps/
│  ├─ api/                 # NestJS (Hito 1.3)
│  └─ web/                 # Next.js + PWA offline (Hito 1.2)
├─ packages/
│  ├─ domain-core/         # Dominio isomórfico (servidor + POS offline): ROP, Decimal, UM, CPP, kits, inventario 3D
│  ├─ db/                  # Prisma 7: schema, migraciones, invariantes SQL, pruebas contra PostgreSQL real
│  ├─ contracts/           # Esquemas Zod compartidos (Hito 1.3)
│  ├─ ui/                  # Design System Dark UI (Hito 1.2)
│  └─ config/              # tsconfig y preset de Jest (umbral de cobertura 80 %)
└─ docs/ERD.md             # Diagramas Mermaid por módulo
```

## Puesta en marcha

Requisitos: Node ≥ 22, pnpm 10, PostgreSQL 16 (con `pg_trgm` y `unaccent`), Redis 7 (desde el Hito 1.3).

```bash
pnpm install
cp .env.example packages/db/.env          # ajustar credenciales

# 1) Roles de base de datos (una vez, como superusuario)
psql "$DATABASE_ADMIN_URL" -f packages/db/sql/00_bootstrap_roles.sql
createdb -O nohemi_owner nohemi && createdb -O nohemi_owner nohemi_shadow

# 2) Migraciones (rol propietario) y cliente Prisma
pnpm --filter @nohemi/db migrate:deploy
pnpm --filter @nohemi/db generate

# 3) Verificar que las migraciones coinciden con el schema (debe salir con código 0)
pnpm --filter @nohemi/db check-drift

# 4) Pruebas
pnpm --filter @nohemi/domain-core test:cov
DATABASE_URL=postgresql://nohemi_app:...@localhost/nohemi \
DATABASE_ADMIN_URL=postgresql://postgres:...@localhost/nohemi \
  pnpm --filter @nohemi/db test
```

> **Migración `init`:** se generó desde el DMMF de Prisma siguiendo sus convenciones de nombres
> (`_pkey`, `_key`, `_idx`, `_fkey`, acciones referenciales por defecto). El paso 3 confirma que no
> hay deriva frente al schema. Si `check-drift` reporta diferencias, ejecute
> `pnpm --filter @nohemi/db migrate:dev --name alinear_init` para generar la migración correctiva.

## Decisiones de modelo

**Inventario tridimensional** (`inventario_saldo`, CHECK en base de datos):

```
existencia propia (Kardex, valorizada) = disponible + reservado
físico (estantería / patio)            = disponible + reservado + custodia
```

Al **facturar**, toda la cantidad pasa de *disponible* a *custodia*; la **salida física** (portería,
despacho o vale de retiro parcial) rebaja *custodia* y *físico*. Entrega inmediata, domicilio y
entrega parcial (RF-15) comparten un único modelo; la NC de cancelación de custodia (CB-06) devuelve
de *custodia* a *disponible* sin reingreso físico.

**Supuestos documentados** (SRS §4.3 del análisis):
- Tope de merma de corte (CB-05) = % sobre las salidas del mes del SKU; merma sin ventas ⇒ bloqueo.
- CPP por SKU a nivel empresa; Kardex por SKU × bodega. Devoluciones reingresan al costo de su salida.
- Precio < CPP ⇒ bloqueo duro; CPP ≤ precio < margen mínimo ⇒ requiere PIN de supervisor.

## Invariantes garantizadas por PostgreSQL

Migración `20261202000100_invariantes`. La API traduce los SQLSTATE `NHxxx` a errores de dominio
(`packages/domain-core/src/errors.ts`).

| Regla | Mecanismo | SQLSTATE |
|---|---|---|
| Sin inventario negativo, cuadre físico/disponible/custodia (CB-02) | CHECK | 23514 |
| Kardex, bitácora, eventos de cajón/carrito, arqueo: append-only | Triggers | NH020 / NH070 |
| Sin borrado físico de documentos (CB-03) | Triggers + sin privilegio DELETE | NH020 / 42501 |
| Factura: solo columnas de ciclo de vida mutables | Trigger lista blanca | NH020 |
| Anulación solo mismo turno, sin transmisión fiscal, con PIN de otra persona | Trigger | NH040 / NH010 |
| Periodo contable cerrado (RF-31) | Trigger por `fecha_contable` | NH030 |
| Consecutivos fiscales sin saltos (RF-03) | Trigger monótono +1 | NH080 |
| Turno: un abierto por terminal/cajero; cierre exige arqueo ciego | UNIQUE + triggers | 23505 / NH080 |
| Portería: QR de un solo uso; el cajero no libera la salida (CB-07) | Trigger | NH060 / NH010 |
| SoD: OC↔recepción, recepción↔discrepancia, proveedor↔pago, sangría doble firma | CHECK + triggers | NH010 |
| SoD estática entre permisos en conflicto | Constraint trigger diferido | NH010 |
| Merma de corte sobre el tope de la categoría (CB-05) | Trigger sobre Kardex | NH050 |
| Comprobante de transferencia no reutilizable (RF-18) | PK compuesta | 23505 |
| Bitácora con cadena SHA-256 verificable (`audit.verificar_cadena()`) | Trigger SECURITY DEFINER | — |
| Contraseñas y PIN solo Argon2id (RNF-03) | CHECK | 23514 |

|------------------------------------------------------------------------
| CONTRASENAS PRUEBA
|------------------------------------------------------------------------
✔ admin Pass: DanielP20201
✔ cajera1    CAJERO
✔ contador1  CONTADOR + supervisor
✔ bodega1    BODEGUERO
✔ gerente1   ADMIN + supervisor
✔ vendedor1  VENDEDOR
Contraseña de todos: Prueba#Ferre2026