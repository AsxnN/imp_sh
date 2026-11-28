export type { PalletRecord } from '../../types/locations'

export interface Warehouse {
  id_almacen: number
  nombre: string
  tipo: 'PRINCIPAL' | 'TIENDA' | 'MERMA' | string
  capacidad_m3: number | null
  activo: boolean
  prefijo_rfid?: string | null
}

export interface MovementLog {
  id_movimiento: number
  tipo: string
  cantidad_afectada: number
  fecha_hora: string
  motivo: string | null
  destino_almacen: number | null
  producto: {
    sku: string
    nombre: string
    clasificacion_abc?: string | null
    unidad_medida?: string | null
  } | null
  destino?: { nombre: string } | null
  /** Sede o área a la que salió (Store, Abastecimiento…), sin stock en el sistema */
  destino_salida?: { nombre: string } | null
  etiqueta_rfid?: { uid_tag: string } | null
  usuario?: { nombre_completo: string | null } | null
}

export interface MovementsSummary {
  totalPaletas: number
  totalTransferencias: number
  totalSalidas: number
  totalEnvios: number
  totalUnidadesMovidas: number
}

export type MovementTab = 'operar' | 'paletas' | 'historial'

/** SEDE: sale a un lugar de la lista de destinos (solo se anota); INTERNAL: a otro almacén del sistema; OUTSIDE: fuera de la empresa */
export type DestinationMode = 'SEDE' | 'INTERNAL' | 'OUTSIDE'

export type TipoSalida =
  | 'ENVIO_SEDE'
  | 'VENTA_CLIENTE'
  | 'DISTRIBUCION_EXTERNA'
  | 'MERMA_EXTERNA'
  | 'DEVOLUCION_PROVEEDOR'
  | 'OTRO'

export type PalletFilterType = 'ALL' | 'COMPLETO' | 'PUCHO' | 'SERIALIZADO'

export type HistoryFilterType = 'ALL' | 'INTERNAL' | 'OUTSIDE'
