import { useMemo } from 'react'
import type { Agencia } from '../services/agenciaService'
import { BuscadorOpciones } from './BuscadorOpciones'

type Props = {
  /** Solo las agencias que se pueden elegir (activas). */
  agencias: Agencia[]
  value: string
  onChange: (idAgencia: string) => void
}

/**
 * Buscador de agencia: lista con el nombre y, debajo, la dirección.
 * Busca por nombre, dirección, código o zona. Se usa en Despachos de construcción y Coolers.
 */
export function AgenciaPicker({ agencias, value, onChange }: Props) {
  const opciones = useMemo(
    () => agencias.map((a) => ({ value: String(a.id_agencia), titulo: a.nombre, detalle: a.direccion ?? undefined })),
    [agencias]
  )
  return (
    <BuscadorOpciones
      opciones={opciones}
      value={value}
      onChange={onChange}
      placeholder="Buscar por nombre, dirección, código o zona"
      ariaLabel="Buscar agencia"
      singular="agencia"
      plural="agencias"
      textoCambiar="Cambiar agencia"
      sinDetalle="Sin dirección registrada"
    />
  )
}
