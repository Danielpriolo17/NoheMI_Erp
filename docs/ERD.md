# NoheMI · Modelo Entidad-Relación

Generado desde `packages/db/prisma/schema.prisma` (fuente de verdad). Un diagrama por módulo; las
entidades de otros módulos aparecen como referencia. Atributos completos y comentarios en el schema.

## MÓDULO 1 · CONFIGURACIÓN, SEGURIDAD Y PARÁMETROS  (RF-01 .. RF-04)

```mermaid
erDiagram
    Empresa {
        String id PK
    }
    Sucursal {
        String id PK
    }
    Bodega {
        String id PK
    }
    Ubicacion {
        String id PK
    }
    Usuario {
        String id PK
    }
    Rol {
        String id PK
    }
    Permiso {
        String id PK
    }
    ConflictoSod {
        String id PK
    }
    HorarioAcceso {
        String id PK
    }
    Terminal {
        String id PK
    }
    AprobacionSupervisor {
        String id PK
    }
    ResolucionFiscal {
        String id PK
    }
    Consecutivo {
        String id PK
    }
    Impuesto {
        String id PK
    }
    EventoCajon {
        String id PK
    }
    ParametroSistema {
        String clave PK
    }
    Bodega |o--o{ Terminal : "bodega_descarga"
    Bodega ||--o{ Ubicacion : "bodega"
    Permiso ||--o{ ConflictoSod : "permiso_a"
    Permiso ||--o{ ConflictoSod : "permiso_b"
    Permiso ||--o{ RolPermiso : "permiso"
    ResolucionFiscal |o--o{ Consecutivo : "resolucion"
    Rol ||--o{ HorarioAcceso : "rol"
    Rol ||--o{ RolPermiso : "rol"
    Rol ||--o{ UsuarioRol : "rol"
    Sucursal |o--o{ Consecutivo : "sucursal"
    Sucursal ||--o{ Bodega : "sucursal"
    Sucursal ||--o{ Terminal : "sucursal"
    Sucursal ||--o{ UsuarioSucursal : "sucursal"
    Terminal |o--o{ AprobacionSupervisor : "terminal"
    Terminal |o--o{ Consecutivo : "terminal"
    Terminal ||--o{ EventoCajon : "terminal"
    TurnoCaja |o--o{ EventoCajon : "turno"
    Usuario |o--o{ UsuarioRol : "asignado_por"
    Usuario ||--o{ AprobacionSupervisor : "aprobador"
    Usuario ||--o{ AprobacionSupervisor : "solicitante"
    Usuario ||--o{ EventoCajon : "usuario"
    Usuario ||--o{ UsuarioRol : "usuario"
    Usuario ||--o{ UsuarioSucursal : "usuario"
```

## MÓDULO 2 · INVENTARIO Y COMPRAS  (RF-05 .. RF-11)

```mermaid
erDiagram
    Marca {
        String id PK
    }
    Categoria {
        String id PK
    }
    UnidadMedida {
        String id PK
    }
    Producto {
        String id PK
    }
    ProductoUnidad {
        String id PK
    }
    CodigoBarras {
        String codigo PK
    }
    KardexMovimiento {
        BigInt id PK
    }
    CustodiaSaldo {
        String id PK
    }
    MovimientoCustodia {
        String id PK
    }
    Serie {
        String id PK
    }
    Tercero {
        String id PK
    }
    Proveedor {
        String id PK
    }
    OrdenCompra {
        String id PK
    }
    OrdenCompraLinea {
        String id PK
    }
    Recepcion {
        String id PK
    }
    RecepcionLinea {
        String id PK
    }
    ActaDiscrepancia {
        String id PK
    }
    Vehiculo {
        String id PK
    }
    Traslado {
        String id PK
    }
    TrasladoLinea {
        String id PK
    }
    CuentaInvestigacion {
        String id PK
    }
    ConteoCiclico {
        String id PK
    }
    ConteoLinea {
        String id PK
    }
    AjusteInventario {
        String id PK
    }
    AjusteLinea {
        String id PK
    }
    AjusteInventario ||--o{ AjusteLinea : "ajuste"
    Bodega |o--o{ Serie : "bodega"
    Bodega ||--o{ AjusteInventario : "bodega"
    Bodega ||--o{ ConteoCiclico : "bodega"
    Bodega ||--o{ CustodiaSaldo : "bodega"
    Bodega ||--o{ InventarioSaldo : "bodega"
    Bodega ||--o{ KardexMovimiento : "bodega"
    Bodega ||--o{ OrdenCompra : "bodega"
    Bodega ||--o{ Recepcion : "bodega"
    Bodega ||--o{ Traslado : "bodega_destino"
    Bodega ||--o{ Traslado : "bodega_origen"
    Bodega ||--o{ Traslado : "bodega_transito"
    Categoria |o--o{ Categoria : "padre"
    Categoria ||--o{ Producto : "categoria"
    Cliente ||--o{ CustodiaSaldo : "cliente"
    ConteoCiclico |o--o{ AjusteInventario : "conteo"
    ConteoCiclico ||--o{ ConteoLinea : "conteo"
    CustodiaSaldo ||--o{ MovimientoCustodia : "custodia_saldo"
    FacturaLinea |o--o{ Serie : "factura_linea"
    FacturaLinea ||--o| CustodiaSaldo : "factura_linea"
    Impuesto |o--o{ OrdenCompraLinea : "impuesto"
    Impuesto |o--o{ Producto : "impuesto"
    Marca |o--o{ Producto : "marca"
    NotaCredito |o--o{ MovimientoCustodia : "nota_credito"
    OrdenCompra ||--o{ OrdenCompraLinea : "orden_compra"
    OrdenCompra ||--o{ Recepcion : "orden_compra"
    OrdenCompraLinea |o--o{ RecepcionLinea : "orden_compra_linea"
    OrdenSalida |o--o{ Serie : "orden_salida"
    Producto ||--o{ ActaDiscrepancia : "producto"
    Producto ||--o{ AjusteLinea : "producto"
    Producto ||--o{ CodigoBarras : "producto"
    Producto ||--o{ ConteoLinea : "producto"
    Producto ||--o{ CuentaInvestigacion : "producto"
    Producto ||--o{ CustodiaSaldo : "producto"
    Producto ||--o{ InventarioSaldo : "producto"
    Producto ||--o{ KardexMovimiento : "producto"
    Producto ||--o{ KitComponente : "componente"
    Producto ||--o{ KitComponente : "kit"
    Producto ||--o{ MermaMensual : "producto"
    Producto ||--o{ OrdenCompraLinea : "producto"
    Producto ||--o{ ProductoRelacion : "producto"
    Producto ||--o{ ProductoRelacion : "relacionado"
    Producto ||--o{ ProductoUbicacion : "producto"
    Producto ||--o{ ProductoUnidad : "producto"
    Producto ||--o{ ProveedorProducto : "producto"
    Producto ||--o{ RecepcionLinea : "producto"
    Producto ||--o{ Serie : "producto"
    Producto ||--o{ TrasladoLinea : "producto"
    ProductoUnidad ||--o{ CodigoBarras : "producto_unidad"
    ProductoUnidad ||--o{ OrdenCompraLinea : "producto_unidad"
    Proveedor ||--o{ OrdenCompra : "proveedor"
    Proveedor ||--o{ ProveedorProducto : "proveedor"
    Recepcion ||--o{ ActaDiscrepancia : "recepcion"
    Recepcion ||--o{ RecepcionLinea : "recepcion"
    RecepcionLinea |o--o{ ActaDiscrepancia : "recepcion_linea"
    RecepcionLinea |o--o{ Serie : "recepcion_linea"
    Sucursal ||--o{ OrdenCompra : "sucursal"
    Tercero |o--o{ Vehiculo : "transportador"
    Tercero ||--o| Proveedor : "tercero"
    Terminal |o--o{ KardexMovimiento : "terminal"
    Traslado ||--o{ CuentaInvestigacion : "traslado"
    Traslado ||--o{ TrasladoLinea : "traslado"
    Ubicacion |o--o{ ConteoLinea : "ubicacion"
    Ubicacion |o--o{ RecepcionLinea : "ubicacion"
    Ubicacion ||--o{ ProductoUbicacion : "ubicacion"
    UnidadMedida ||--o{ Producto : "unidad_base"
    UnidadMedida ||--o{ ProductoUnidad : "unidad"
    Usuario |o--o{ ActaDiscrepancia : "aprobada_por"
    Usuario |o--o{ AjusteInventario : "aprobado_por"
    Usuario |o--o{ ConteoCiclico : "aprobado_por"
    Usuario |o--o{ ConteoLinea : "conteo_1_por"
    Usuario |o--o{ ConteoLinea : "conteo_2_por"
    Usuario |o--o{ OrdenCompra : "aprobada_por"
    Usuario |o--o{ Recepcion : "aprobada_por"
    Usuario |o--o{ Traslado : "recibido_por"
    Usuario ||--o{ AjusteInventario : "solicitado_por"
    Usuario ||--o{ ConteoCiclico : "creado_por"
    Usuario ||--o{ CuentaInvestigacion : "responsable"
    Usuario ||--o{ KardexMovimiento : "usuario"
    Usuario ||--o{ MovimientoCustodia : "usuario"
    Usuario ||--o{ OrdenCompra : "creada_por"
    Usuario ||--o{ Proveedor : "creado_por"
    Usuario ||--o{ Recepcion : "recibido_por"
    Usuario ||--o{ Tercero : "creado_por"
    Usuario ||--o{ Traslado : "despachado_por"
    Usuario ||--o{ Traslado : "responsable_transporte"
    ValeRetiro |o--o{ MovimientoCustodia : "vale_retiro"
    Vehiculo |o--o{ Traslado : "vehiculo"
```

## MÓDULO 3 · VENTAS, POS, CUSTODIA Y LOGÍSTICA  (RF-12 .. RF-17)

```mermaid
erDiagram
    ListaPrecio {
        String id PK
    }
    EscalaDescuento {
        String id PK
    }
    Cliente {
        String id PK
    }
    Zona {
        String id PK
    }
    ClienteDireccion {
        String id PK
    }
    PersonaAutorizada {
        String id PK
    }
    Cotizacion {
        String id PK
    }
    CotizacionLinea {
        String id PK
    }
    Preventa {
        String id PK
    }
    PreventaLinea {
        String id PK
    }
    Factura {
        String id PK
    }
    FacturaLinea {
        String id PK
    }
    EventoCarrito {
        String id PK
    }
    NotaCredito {
        String id PK
    }
    NotaCreditoLinea {
        String id PK
    }
    OrdenAlistamiento {
        String id PK
    }
    OrdenAlistamientoLinea {
        String id PK
    }
    ValeRetiro {
        String id PK
    }
    Ruta {
        String id PK
    }
    OrdenSalida {
        String id PK
    }
    OrdenSalidaLinea {
        String id PK
    }
    PruebaEntrega {
        String id PK
    }
    LiquidacionFlete {
        String id PK
    }
    AprobacionSupervisor |o--o| Factura : "aprobacion_anulacion"
    AprobacionSupervisor |o--o| NotaCredito : "aprobacion"
    Bodega |o--o{ CotizacionLinea : "bodega"
    Bodega ||--o{ FacturaLinea : "bodega"
    Bodega ||--o{ OrdenAlistamiento : "bodega"
    Bodega ||--o{ PreventaLinea : "bodega"
    Categoria |o--o{ EscalaDescuento : "categoria"
    Cliente |o--o{ Preventa : "cliente"
    Cliente ||--o{ ClienteDireccion : "cliente"
    Cliente ||--o{ Cotizacion : "cliente"
    Cliente ||--o{ Factura : "cliente"
    Cliente ||--o{ PersonaAutorizada : "cliente"
    ClienteDireccion |o--o{ Cotizacion : "direccion"
    ClienteDireccion |o--o{ Factura : "direccion"
    ClienteDireccion |o--o{ OrdenSalida : "direccion"
    Consecutivo |o--o{ NotaCredito : "consecutivo"
    Consecutivo ||--o{ Factura : "consecutivo"
    Cotizacion |o--o{ Factura : "cotizacion"
    Cotizacion |o--o{ Preventa : "cotizacion"
    Cotizacion ||--o{ CotizacionLinea : "cotizacion"
    Factura ||--o{ FacturaLinea : "factura"
    Factura ||--o{ NotaCredito : "factura"
    Factura ||--o{ OrdenAlistamiento : "factura"
    Factura ||--o{ OrdenSalida : "factura"
    Factura ||--o{ ValeRetiro : "factura"
    FacturaLinea |o--o{ FacturaLinea : "kit_linea_padre"
    FacturaLinea ||--o{ NotaCreditoLinea : "factura_linea"
    FacturaLinea ||--o{ OrdenAlistamientoLinea : "factura_linea"
    FacturaLinea ||--o{ OrdenSalidaLinea : "factura_linea"
    Impuesto |o--o{ FacturaLinea : "impuesto"
    ListaPrecio ||--o{ Cliente : "lista_precio"
    ListaPrecio ||--o{ EscalaDescuento : "lista_precio"
    ListaPrecio ||--o{ ListaPrecioItem : "lista_precio"
    NotaCredito ||--o{ NotaCreditoLinea : "nota_credito"
    OrdenAlistamiento |o--o{ OrdenSalida : "orden_alistamiento"
    OrdenAlistamiento ||--o{ OrdenAlistamientoLinea : "orden"
    OrdenSalida ||--o{ OrdenSalidaLinea : "orden_salida"
    OrdenSalida ||--o| PruebaEntrega : "orden_salida"
    PersonaAutorizada ||--o{ ValeRetiro : "persona_autorizada"
    Preventa |o--o| Factura : "preventa"
    Preventa ||--o{ PreventaLinea : "preventa"
    Producto |o--o{ EscalaDescuento : "producto"
    Producto ||--o{ CotizacionLinea : "producto"
    Producto ||--o{ EventoCarrito : "producto"
    Producto ||--o{ FacturaLinea : "producto"
    Producto ||--o{ OrdenAlistamientoLinea : "producto"
    Producto ||--o{ PreventaLinea : "producto"
    ProductoUnidad ||--o{ CotizacionLinea : "producto_unidad"
    ProductoUnidad ||--o{ FacturaLinea : "producto_unidad"
    ProductoUnidad ||--o{ ListaPrecioItem : "producto_unidad"
    ProductoUnidad ||--o{ PreventaLinea : "producto_unidad"
    Ruta |o--o{ OrdenSalida : "ruta"
    Ruta ||--o| LiquidacionFlete : "ruta"
    Sucursal ||--o{ Cotizacion : "sucursal"
    Sucursal ||--o{ Factura : "sucursal"
    Sucursal ||--o{ Zona : "sucursal"
    Tercero |o--o{ LiquidacionFlete : "transportador"
    Tercero ||--o| Cliente : "tercero"
    Terminal ||--o{ EventoCarrito : "terminal"
    Terminal ||--o{ Factura : "terminal"
    Terminal ||--o{ Preventa : "terminal"
    TurnoCaja |o--o{ EventoCarrito : "turno"
    TurnoCaja ||--o{ Factura : "turno_caja"
    Ubicacion |o--o{ OrdenAlistamientoLinea : "ubicacion"
    Usuario |o--o{ Cliente : "vendedor"
    Usuario |o--o{ Factura : "vendedor"
    Usuario |o--o{ LiquidacionFlete : "aprobado_por"
    Usuario |o--o{ NotaCredito : "aprobada_por"
    Usuario |o--o{ NotaCredito : "inspeccionada_por"
    Usuario |o--o{ OrdenAlistamiento : "asignado_a"
    Usuario |o--o{ OrdenSalida : "porteria_usuario"
    Usuario ||--o{ Cotizacion : "vendedor"
    Usuario ||--o{ EventoCarrito : "usuario"
    Usuario ||--o{ Factura : "cajero"
    Usuario ||--o{ NotaCredito : "solicitada_por"
    Usuario ||--o{ Preventa : "vendedor"
    Usuario ||--o{ PruebaEntrega : "registrado_por"
    Usuario ||--o{ Ruta : "conductor"
    Usuario ||--o{ Ruta : "creada_por"
    Usuario ||--o{ ValeRetiro : "emitido_por"
    ValeRetiro |o--o| OrdenSalida : "vale_retiro"
    Vehiculo ||--o{ Ruta : "vehiculo"
    Zona |o--o{ ClienteDireccion : "zona"
    Zona |o--o{ Ruta : "zona"
```

## MÓDULO 4 · CAJA Y TESORERÍA  (RF-18 .. RF-21)

```mermaid
erDiagram
    TurnoCaja {
        String id PK
    }
    Pago {
        String id PK
    }
    Sangria {
        String id PK
    }
    ArqueoCaja {
        String id PK
    }
    ReciboCaja {
        String id PK
    }
    SaldoFavor {
        String id PK
    }
    ArqueoCaja ||--o{ ArqueoDetalle : "arqueo"
    Cliente ||--o{ ReciboCaja : "cliente"
    Cliente ||--o{ SaldoFavor : "cliente"
    Factura |o--o{ Pago : "factura"
    NotaCredito |o--o| SaldoFavor : "nota_credito"
    ReciboCaja |o--o{ Pago : "recibo_caja"
    ReciboCaja |o--o| SaldoFavor : "recibo_caja"
    ReferenciaTransferencia |o--o| Pago : "transferencia"
    SaldoFavor |o--o{ Pago : "saldo_favor"
    Sucursal ||--o{ TurnoCaja : "sucursal"
    Terminal ||--o{ TurnoCaja : "terminal"
    TurnoCaja |o--o{ Pago : "turno_caja"
    TurnoCaja |o--o{ ReciboCaja : "turno_caja"
    TurnoCaja ||--o{ Sangria : "turno_caja"
    TurnoCaja ||--o| ArqueoCaja : "turno_caja"
    Usuario |o--o{ Pago : "confirmado_por"
    Usuario ||--o{ ArqueoCaja : "confirmado_por"
    Usuario ||--o{ ReciboCaja : "registrado_por"
    Usuario ||--o{ Sangria : "entregado_por"
    Usuario ||--o{ Sangria : "recibido_por"
    Usuario ||--o{ TurnoCaja : "base_entregada_por"
    Usuario ||--o{ TurnoCaja : "cajero"
```

## MÓDULO 5 · CARTERA, CxP, GASTOS Y FLUJO  (RF-22 .. RF-24)

```mermaid
erDiagram
    CuentaPorCobrar {
        String id PK
    }
    AplicacionRecibo {
        String id PK
    }
    GestionCobro {
        String id PK
    }
    CuentaBancaria {
        String id PK
    }
    FacturaProveedor {
        String id PK
    }
    NotaCreditoProveedor {
        String id PK
    }
    PagoProveedor {
        String id PK
    }
    PagoProveedorAplicacion {
        String id PK
    }
    CategoriaGasto {
        String id PK
    }
    CentroCosto {
        String id PK
    }
    CajaMenor {
        String id PK
    }
    Gasto {
        String id PK
    }
    ReposicionCajaMenor {
        String id PK
    }
    CajaMenor |o--o{ Gasto : "caja_menor"
    CajaMenor ||--o{ ReposicionCajaMenor : "caja_menor"
    CategoriaGasto ||--o{ Gasto : "categoria"
    CentroCosto ||--o{ Gasto : "centro_costo"
    Cliente ||--o{ CuentaPorCobrar : "cliente"
    Cliente ||--o{ GestionCobro : "cliente"
    CuentaBancaria |o--o{ Gasto : "cuenta_bancaria"
    CuentaBancaria |o--o{ PagoProveedor : "cuenta_bancaria"
    CuentaPorCobrar ||--o{ AplicacionRecibo : "cxc"
    Factura ||--o| CuentaPorCobrar : "factura"
    FacturaProveedor |o--o{ NotaCreditoProveedor : "factura_proveedor"
    FacturaProveedor ||--o{ PagoProveedorAplicacion : "factura_proveedor"
    PagoProveedor ||--o{ PagoProveedorAplicacion : "pago_proveedor"
    Proveedor ||--o{ FacturaProveedor : "proveedor"
    Proveedor ||--o{ NotaCreditoProveedor : "proveedor"
    Proveedor ||--o{ PagoProveedor : "proveedor"
    Recepcion |o--o{ FacturaProveedor : "recepcion"
    ReciboCaja ||--o{ AplicacionRecibo : "recibo_caja"
    Sucursal ||--o{ CajaMenor : "sucursal"
    Sucursal ||--o{ CentroCosto : "sucursal"
    Tercero ||--o{ Gasto : "tercero"
    Usuario |o--o{ PagoProveedor : "aprobado_por"
    Usuario |o--o{ ReposicionCajaMenor : "aprobado_por"
    Usuario ||--o{ CajaMenor : "responsable"
    Usuario ||--o{ Gasto : "registrado_por"
    Usuario ||--o{ GestionCobro : "usuario"
    Usuario ||--o{ PagoProveedor : "creado_por"
```

## MÓDULO 6 · NÓMINA, ASISTENCIA Y COMISIONES  (RF-25 .. RF-27)

```mermaid
erDiagram
    Empleado {
        String id PK
    }
    HorarioEmpleado {
        String id PK
    }
    Marcacion {
        String id PK
    }
    Novedad {
        String id PK
    }
    ReglaComision {
        String id PK
    }
    PeriodoNomina {
        String id PK
    }
    LiquidacionComision {
        String id PK
    }
    LiquidacionComisionDetalle {
        String id PK
    }
    Prestamo {
        String id PK
    }
    NominaLiquidacion {
        String id PK
    }
    NominaConcepto {
        String id PK
    }
    Empleado ||--o{ HorarioEmpleado : "empleado"
    Empleado ||--o{ LiquidacionComision : "empleado"
    Empleado ||--o{ Marcacion : "empleado"
    Empleado ||--o{ NominaLiquidacion : "empleado"
    Empleado ||--o{ Novedad : "empleado"
    Empleado ||--o{ Prestamo : "empleado"
    Factura |o--o{ LiquidacionComisionDetalle : "factura"
    LiquidacionComision ||--o{ LiquidacionComisionDetalle : "liquidacion"
    NominaLiquidacion ||--o{ NominaConcepto : "liquidacion"
    NotaCredito |o--o{ LiquidacionComisionDetalle : "nota_credito"
    PeriodoNomina ||--o{ LiquidacionComision : "periodo_nomina"
    PeriodoNomina ||--o{ NominaLiquidacion : "periodo_nomina"
    Prestamo |o--o{ NominaConcepto : "prestamo"
    ReciboCaja |o--o{ LiquidacionComisionDetalle : "recibo_caja"
    ReglaComision ||--o{ LiquidacionComision : "regla"
    Sucursal ||--o{ Empleado : "sucursal"
    Terminal |o--o{ Marcacion : "terminal"
    Usuario |o--o{ Novedad : "aprobado_por"
    Usuario |o--o{ PeriodoNomina : "cerrado_por"
    Usuario |o--o| Empleado : "usuario"
    Usuario ||--o{ Prestamo : "aprobado_por"
```

## MÓDULO 7 · BI, AUDITORÍA Y CIERRE  (RF-28 .. RF-31)

```mermaid
erDiagram
    PresupuestoVenta {
        String id PK
    }
    AlertaAntifraude {
        String id PK
    }
    Categoria |o--o{ PresupuestoVenta : "categoria"
    Sucursal |o--o{ AlertaAntifraude : "sucursal"
    Sucursal ||--o{ PresupuestoVenta : "sucursal"
    Usuario |o--o{ AlertaAntifraude : "revisada_por"
    Usuario |o--o{ AlertaAntifraude : "usuario_sujeto"
    Usuario |o--o{ PeriodoContable : "cerrado_por"
    Usuario ||--o{ ExportacionContable : "generado_por"
```

## Infraestructura: outbox transaccional y cola de sincronización offline

```mermaid
erDiagram
    OutboxEvento {
        BigInt id PK
    }
    SyncTransaccion {
        String id PK
    }
    Terminal ||--o{ SyncTransaccion : "terminal"
```

## Esquema `audit` — bitácora append-only con cadena de hashes (RF-30)

```mermaid
erDiagram
    EventoAuditoria {
        BigInt id PK
    }
    CadenaAuditoria {
        Int id PK
    }
```
