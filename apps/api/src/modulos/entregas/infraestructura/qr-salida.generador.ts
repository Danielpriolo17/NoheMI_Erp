import { Injectable } from '@nestjs/common';
import { toDataURL } from 'qrcode';
import type { GeneradorQrSalida } from '../aplicacion/validar-porteria.caso-uso';

/** QR del comprobante de salida, generado en el servidor (el código no pasa por terceros). */
@Injectable()
export class QrSalidaGenerador implements GeneradorQrSalida {
  generar(contenido: string): Promise<string> {
    return toDataURL(contenido, { errorCorrectionLevel: 'M', margin: 1, width: 240, color: { dark: '#000000', light: '#FFFFFF' } });
  }
}