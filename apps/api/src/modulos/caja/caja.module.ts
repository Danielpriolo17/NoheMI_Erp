import { Module } from '@nestjs/common';
import { AutorizacionModule } from '../autorizacion/autorizacion.module';
import { FiscalModule } from '../fiscal/fiscal.module';
import { VentasModule } from '../ventas/ventas.module';
import { AdministrarTurnos } from './aplicacion/administrar-turnos.caso-uso';
import { CobrarVenta } from './aplicacion/cobrar-venta.caso-uso';
import { ConfirmarPagos } from './aplicacion/confirmar-pagos.caso-uso';
import { ConsultarVentas } from './aplicacion/consultar-ventas.caso-uso';
import { TURNOS } from './aplicacion/puertos';
import { COBROS } from './aplicacion/puertos-cobro';
import { PrismaCobrosRepositorio } from './infraestructura/prisma-cobros.repositorio';
import { PrismaTurnosRepositorio } from './infraestructura/prisma-turnos.repositorio';
import { CajaController } from './interfaz/caja.controller';
import { PosController } from './interfaz/pos.controller';

/** Módulo 4 · Caja y Tesorería: turno (RF-18), cobro POS (RF-14) y confirmación de pagos. */
@Module({
  imports: [AutorizacionModule, FiscalModule, VentasModule],
  controllers: [CajaController, PosController],
  providers: [
    AdministrarTurnos,
    CobrarVenta,
    ConsultarVentas,
    ConfirmarPagos,
    { provide: TURNOS, useClass: PrismaTurnosRepositorio },
    { provide: COBROS, useClass: PrismaCobrosRepositorio },
  ],
})
export class CajaModule {}