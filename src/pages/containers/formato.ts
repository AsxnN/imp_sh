import type { ContainerRecord, ContainerStatus } from '../../types/containers'

export const ESTADO_CONTENEDOR: Record<ContainerStatus, { label: string; tono: string }> = {
  EN_PATIO: { label: 'En patio', tono: 'is-warning' },
  EN_DESCARGA: { label: 'En descarga', tono: 'is-brand' },
  DESCARGADO: { label: 'Descargado, falta la salida', tono: 'is-brand' },
  DESPACHADO: { label: 'Despachado', tono: 'is-success' }
}

export const enPatio = (c: ContainerRecord) => !c.hora_salida_contenedor && c.estado !== 'DESPACHADO'

const dos = (n: number) => String(n).padStart(2, '0')

/** Fecha local AAAA-MM-DD (toISOString daría el día siguiente después de las 7 p. m. en Lima) */
export const fechaLocal = (d: Date) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`
export const horaLocal = (d: Date) => `${dos(d.getHours())}:${dos(d.getMinutes())}`

export const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })
export const horaCorta = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false })

/** "45 min", "3 h 20 min", "2 d 4 h" */
export function duracion(desde: string | null | undefined, hasta: number): string {
  if (!desde) return '—'
  const min = Math.max(0, Math.floor((hasta - new Date(desde).getTime()) / 60000))
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`
  const d = Math.floor(h / 24)
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`
}

/** Horas con decimales para liquidar la cuadrilla, p. ej. "3.5" */
export const horasDecimales = (desde?: string | null, hasta?: string | null) =>
  desde && hasta
    ? (Math.max(0, new Date(hasta).getTime() - new Date(desde).getTime()) / 3_600_000).toLocaleString('es-PE', {
        maximumFractionDigits: 2
      })
    : null
