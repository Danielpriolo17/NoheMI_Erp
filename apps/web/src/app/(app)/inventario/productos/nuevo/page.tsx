'use client';

import { AlertTriangle } from 'lucide-react';
import { MaestrosCatalogo } from '@nohemi/contracts';
import { Alerta } from '@nohemi/ui';
import { FichaProducto } from '@/components/catalogo/FichaProducto';
import { Cargando } from '@/components/comun/Cargando';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { useRecurso } from '@/hooks/useRecurso';

export default function PaginaNuevoProducto() {
  const maestros = useRecurso('/catalogo/maestros', MaestrosCatalogo);
  return (
    <ProtegerModulo slug="inventario" permiso="catalogo:crear">
      {maestros.error && (
        <Alerta tono="peligro" icono={<AlertTriangle size={15} />} className="mx-auto max-w-7xl">
          {maestros.error}
        </Alerta>
      )}
      {!maestros.datos && !maestros.error && <Cargando mensaje="Cargando maestros del catálogo…" />}
      {maestros.datos && <FichaProducto producto={null} maestros={maestros.datos} />}
    </ProtegerModulo>
  );
}