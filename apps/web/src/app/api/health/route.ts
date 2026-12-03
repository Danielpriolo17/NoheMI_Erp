/** Sonda de salud usada por la barra de estado para medir latencia. */
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(
    { estado: 'ok', servicio: 'nohemi-web', instante: new Date().toISOString() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}