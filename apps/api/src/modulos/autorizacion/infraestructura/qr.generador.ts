import { Injectable } from '@nestjs/common';
import { toDataURL } from 'qrcode';
import type { GeneradorQr } from '../aplicacion/puertos';

/** QR en PNG (data URL) generado en el servidor: el secreto no pasa por servicios externos. */
@Injectable()
export class QrGenerador implements GeneradorQr {
  generar(contenido: string): Promise<string> {
    return toDataURL(contenido, { errorCorrectionLevel: 'M', margin: 2, width: 220, color: { dark: '#0B214A', light: '#FFFFFF' } });
  }
}