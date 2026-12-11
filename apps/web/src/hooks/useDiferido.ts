'use client';

import { useEffect, useState } from 'react';

/** Devuelve `valor` después de `ms` sin cambios (búsquedas mientras se escribe). */
export function useDiferido<T>(valor: T, ms = 250): T {
  const [diferido, setDiferido] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setDiferido(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return diferido;
}