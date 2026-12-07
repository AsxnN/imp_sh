export type CriticalStatus = 'CRITICO' | 'REORDEN' | 'OPTIMO'

export type ColumnDisplayFormat = 'entero' | 'decimal' | 'moneda_pen' | 'moneda_usd' | 'porcentaje' | 'texto'

/** Columnas fijas de la matriz que cada plantilla puede renombrar u ocultar. */
export type StandardColumnId = 'stock_min' | 'seguridad' | 'stock_min_f' | 'stock_min_redondeado' | 'compra_sugerida' | 'meses_duracion'

export interface StandardColumnConfig {
  nombre?: string
  visible?: boolean
}

export interface CustomProjectionColumn {
  id: string
  codigo_variable: string
  nombre: string
  formula: string
  formato?: ColumnDisplayFormat
  descripcion?: string
}

export interface ProjectionTemplate {
  id_plantilla: number
  codigo: string
  nombre: string
  descripcion: string | null
  lead_time_meses: number
  seguridad_pct: number
  factor_compra: number
  dias_por_mes: number
  formula_stock_min: string
  formula_seguridad: string
  formula_stock_min_f: string
  formula_compra: string
  formula_meses_duracion: string
  formula_stock_redondeado?: string
  columnas_meses: string[]
  columnas_personalizadas?: CustomProjectionColumn[]
  mes_inicio_promedio?: string | null
  mes_fin_promedio?: string | null
  ignorar_meses_cero?: boolean
  activo: boolean
  /** Almacén al que pertenece la plantilla (se propone sola al crear una orden para ese almacén). */
  id_almacen?: number | null
  /** Nombre y visibilidad de las columnas fijas. */
  columnas_estandar?: Partial<Record<StandardColumnId, StandardColumnConfig>>
  /** Unidad con que se muestra el lead time; lead_time_meses siempre se guarda en meses. */
  lead_time_unidad?: 'MESES' | 'DIAS'
}

/**
 * Columnas y fórmulas de UNA orden. Al crear la orden se copian de la plantilla;
 * desde ahí la orden las cambia sin tocar la plantilla (y la plantilla puede cambiar sin tocar órdenes ya creadas).
 * Se guarda en orden_importacion.snapshot_proyeccion.config.
 */
export const CAMPOS_CONFIG_ORDEN = [
  'lead_time_meses',
  'lead_time_unidad',
  'seguridad_pct',
  'factor_compra',
  'dias_por_mes',
  'formula_stock_min',
  'formula_seguridad',
  'formula_stock_min_f',
  'formula_stock_redondeado',
  'formula_compra',
  'formula_meses_duracion',
  'columnas_personalizadas',
  'columnas_estandar'
] as const

export type OrderColumnsConfig = Pick<ProjectionTemplate, (typeof CAMPOS_CONFIG_ORDEN)[number]>

/** Copia (sin referencias compartidas) de las columnas y fórmulas de una plantilla. */
export function configDePlantilla(tpl: ProjectionTemplate): OrderColumnsConfig {
  const copia = Object.fromEntries(CAMPOS_CONFIG_ORDEN.map((k) => [k, tpl[k]]))
  return JSON.parse(JSON.stringify(copia)) as OrderColumnsConfig
}

export interface ProjectionItem {
  id_item: number
  id_plantilla: number
  id_producto: number | null
  sku?: string
  nombre_producto: string
  datos_meses: Record<string, number>
  promedio_manual: number | null
  stock_manual: number | null
  stock_redondeado_manual: number | null
  orden_fila: number
  activo: boolean
}

export interface CalculatedProjectionRow {
  id_item: number
  id_plantilla: number
  id_producto: number | null
  sku?: string
  nombre_producto: string
  datos_meses: Record<string, number>
  meses_incluidos_promedio: string[]
  promedio_calculado: number
  promedio_final: number
  stock_real: number
  stock_min: number
  seguridad: number
  stock_min_f: number
  stock_min_redondeado: number
  compra_sugerida: number
  meses_duracion: number
  texto_duracion: string
  fecha_quiebre: string
  estado_critico: CriticalStatus
  valores_personalizados?: Record<string, number | string>
  promedio_manual?: number | null
  stock_min_redondeado_manual?: number | null
}

export interface TemplateParamsForm {
  lead_time_meses: number
  seguridad_pct: number
  factor_compra: number
  dias_por_mes: number
  formula_stock_min?: string
  formula_seguridad?: string
  formula_stock_min_f?: string
  formula_compra?: string
  formula_meses_duracion?: string
  formula_stock_redondeado?: string
  mes_inicio_promedio?: string | null
  mes_fin_promedio?: string | null
  ignorar_meses_cero?: boolean
}

export type StandardCalculableColumnKey =
  | 'stock_min'
  | 'seguridad'
  | 'stock_min_f'
  | 'stock_min_redondeado'
  | 'compra_sugerida'
  | 'meses_duracion'

export type CalculableColumnKey = StandardCalculableColumnKey | string

export interface FormulaVariable {
  token: string
  label: string
  description: string
}

export interface FormulaPreset {
  id: string
  label: string
  formula: string
  description: string
}

export interface ColumnEquationConfig {
  key: CalculableColumnKey
  label: string
  headerTitle: string
  currentFormula: string
  availableVariables: FormulaVariable[]
  presets: FormulaPreset[]
  defaultFormula: string
  isCustom?: boolean
  format?: ColumnDisplayFormat
}

export type ProjectionOrderStatus = 'BORRADOR' | 'FALTA_APROBACION' | 'TRANSITO' | 'RECIBIDA'

export interface PalletPackingBreakdown {
  unidades_por_caja: number
  cajas_por_paleta: number
  unidades_por_paleta: number
  cajas_totales: number
  paletas_completas: number
  cajas_pucho: number
  unidades_pucho: number
  total_paletas_bultos: number
  codigos_completas?: string[]
  codigo_pucho?: string
}

export interface ProjectionOrderDetail {
  id_detalle?: number
  id_orden?: number
  id_producto: number
  cantidad_pedida: number
  subtotal_peso_kg?: number | null
  subtotal_volumen_m3?: number | null
  desglose_empaque?: PalletPackingBreakdown
  producto?: {
    id_producto?: number
    sku: string
    nombre: string
    regla_empaque?: any
  } | null
}

export interface ProjectionOrderSnapshot {
  templateId?: number
  templateCodigo?: string
  startMonth?: string
  endMonth?: string
  columnas_meses?: string[]
  ignoreZeroMonths?: boolean
  items?: ProjectionItem[]
  calculatedRows?: CalculatedProjectionRow[]
  customColumns?: CustomProjectionColumn[]
  /** Columnas y fórmulas propias de la orden (copia de la plantilla al crearla). */
  config?: OrderColumnsConfig | null
  warehousePrefix?: string
  total_paletas_completas?: number
  total_puchos?: number
  total_bultos?: number
  approval_summary?: any[]
  isLocked?: boolean
  fecha_aprobacion?: string
}

/** Lo que se adjunta al aprobar: el n.° y la foto o PDF de la OC del ERP */
export interface OcErpEvidencia {
  numero_oc_erp: string
  oc_erp_path: string
}

export interface ProjectionOrder {
  id_orden: number
  numero_orden: string
  descripcion?: string | null
  id_plantilla?: number | null
  id_proveedor?: number | null
  estado: ProjectionOrderStatus
  fecha_emision: string
  tipo_contenedor: '20FT' | '40FT' | 'LCL' | null
  volumen_ocupado_m3?: number | null
  total_items?: number
  total_unidades?: number
  total_paletas_completas?: number
  total_puchos?: number
  total_bultos?: number
  approval_summary?: any[]
  isLocked?: boolean
  fecha_aprobacion?: string
  /** Evidencia de la orden de compra registrada en el ERP (MOD-06) */
  numero_oc_erp?: string | null
  oc_erp_path?: string | null
  aprobado_por_nombre?: string | null
  fecha_aprobacion_db?: string | null
  proveedor?: {
    id_proveedor: number
    razon_social: string
    nombre?: string
  } | null
  detalles?: ProjectionOrderDetail[]
  snapshot_proyeccion?: ProjectionOrderSnapshot | null
}

export interface ExcelMatchedProduct {
  id_producto: number
  sku: string
  nombre_producto: string
  nombre_en_excel: string
  valoresMeses: Record<string, number>
  totalSalidas: number
}

export interface ExcelUnmatchedProduct {
  nombre_en_excel: string
  valoresMeses: Record<string, number>
  totalSalidas: number
}

export interface ExcelImportResult {
  fileName: string
  detectedMonths: string[]
  matchedCount: number
  unmatchedCount: number
  totalExcelProducts: number
  totalExcelRows: number
  unmatchedProducts: string[]
  productosPoseo: ExcelMatchedProduct[]
  productosNoPoseo: ExcelUnmatchedProduct[]
  previewRows: Array<{
    producto: string
    valoresMeses: Record<string, number>
    coincide: boolean
  }>
}
