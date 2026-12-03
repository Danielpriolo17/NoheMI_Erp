import Link from 'next/link';

export default function NoEncontrado() {
  return (
    <main className="flex h-dvh flex-col items-center justify-center gap-3 text-center">
      <p className="font-mono text-sm text-nh-muted">404</p>
      <h1 className="text-xl font-semibold text-nh-strong">Página no encontrada</h1>
      <Link href="/" className="text-sm text-nh-primary-bright underline underline-offset-4">
        Volver al inicio
      </Link>
    </main>
  );
}