import type { MovementLog, TipoSalida } from './types'

/** Tipos de salida fuera de la empresa, con su nombre para mostrar */
export const TIPOS_SALIDA: { value: TipoSalida; label: string }[] = [
  { value: 'VENTA_CLIENTE', label: 'Venta a cliente final' },
  { value: 'DISTRIBUCION_EXTERNA', label: 'Entrega a transportista o tercero' },
  { value: 'MERMA_EXTERNA', label: 'Merma o desecho' },
  { value: 'DEVOLUCION_PROVEEDOR', label: 'Devolución a proveedor' },
  { value: 'OTRO', label: 'Otro retiro' }
]

/**
 * Clase operativa de un asiento del kardex.
 *
 * - Un traslado se asienta en dos filas: DESPACHO_COMPLETO con destino (sale del origen)
 *   e INGRESO_* con destino (entra al destino); ambas llevan un motivo que empieza con "Transferencia".
 * - Los ingresos normales también guardan `destino_almacen` (el almacén que recibe), así que
 *   tener destino NO basta para decir que es un traslado.
 * - Un envío a una sede o área (Store, Abastecimiento…) es una salida con `destino_salida`.
 * - Una salida fuera de la empresa no tiene destino.
 */
export type ClaseMovimiento = 'INGRESO' | 'TRASLADO_SALE' | 'TRASLADO_ENTRA' | 'ENVIO' | 'SALIDA' | 'AJUSTE' | 'OTRO'

const esTransferencia = (m: MovementLog) => (m.motivo ?? '').trim().toLowerCase().startsWith('transferencia')

export function claseMovimiento(m: MovementLog): ClaseMovimiento {
  const ingreso = m.tipo === 'INGRESO_COMPLETO' || m.tipo === 'INGRESO_PUCHO'
  const egreso = m.tipo === 'DESPACHO_COMPLETO' || m.tipo === 'RETIRO_PARCIAL' || m.tipo === 'SALIDA'
  if (m.tipo === 'AJUSTE') return 'AJUSTE'
  if (ingreso) return esTransferencia(m) ? 'TRASLADO_ENTRA' : 'INGRESO'
  if (egreso) return m.destino_almacen !== null ? 'TRASLADO_SALE' : m.destino_salida ? 'ENVIO' : 'SALIDA'
  return 'OTRO'
}

export const CLASE_INFO: Record<ClaseMovimiento, { label: string; tone: string; signo: '+' | '-' | '' }> = {
  INGRESO: { label: 'Ingreso', tone: 'is-success', signo: '+' },
  TRASLADO_SALE: { label: 'Traslado, sale', tone: 'is-brand', signo: '-' },
  TRASLADO_ENTRA: { label: 'Traslado, entra', tone: 'is-brand', signo: '+' },
  ENVIO: { label: 'Envío a sede', tone: 'is-brand', signo: '-' },
  SALIDA: { label: 'Salida de la empresa', tone: 'is-danger', signo: '-' },
  AJUSTE: { label: 'Ajuste de conteo', tone: 'is-warning', signo: '' },
  OTRO: { label: 'Otro', tone: '', signo: '' }
}

/** Detalle del tipo técnico, en lenguaje operativo. */
export const TIPO_DETALLE: Record<string, string> = {
  INGRESO_COMPLETO: 'Paleta completa',
  INGRESO_PUCHO: 'Pucho',
  DESPACHO_COMPLETO: 'Paleta completa',
  RETIRO_PARCIAL: 'Retiro parcial',
  AJUSTE: 'Ajuste',
  SALIDA: 'Salida'
}

export const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** A dónde fue o de dónde es el movimiento, en una frase corta. */
export function lugarMovimiento(m: MovementLog, clase: ClaseMovimiento = claseMovimiento(m)) {
  if (clase === 'ENVIO') return `Enviado a ${m.destino_salida?.nombre ?? 'una sede'}`
  if (clase === 'SALIDA') return 'Fuera de la empresa'
  if (clase === 'TRASLADO_SALE') return `Hacia ${m.destino?.nombre ?? 'otro almacén'}`
  return m.destino?.nombre ?? 'Sin dato'
}
