import Link from 'next/link';
import { Fragment } from 'react';

/** Ruta de navegación: los elementos con `href` son enlaces; el último es la página actual. */
export function Migas({ items }: { items: readonly { readonly titulo: string; readonly href?: string }[] }) {
  return (
    <nav aria-label="Ruta de navegación" className="text-[12px] text-nh-muted">
      {items.map((i, n) => (
        <Fragment key={i.titulo}>
          {n > 0 && <span className="mx-1.5" aria-hidden>/</span>}
          {i.href ? (
            <Link href={i.href} className="hover:text-nh-text">
              {i.titulo}
            </Link>
          ) : (
            <span className="text-nh-text" aria-current="page">
              {i.titulo}
            </span>
          )}
        </Fragment>
      ))}
    </nav>
  );
}