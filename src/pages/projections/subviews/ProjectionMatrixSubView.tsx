import { useEffect, useState, type RefObject } from 'react'
import type {
  CalculableColumnKey,
  CalculatedProjectionRow,
  ColumnDisplayFormat,
  ProjectionItem,
  ProjectionOrder,
  ProjectionTemplate,
  StandardColumnId
} from '../../../types/projections'
import { ProjectionMonthRangeBar } from '../components/ProjectionMonthRangeBar'
import { ProjectionFormulaBar } from '../components/ProjectionFormulaBar'
import { aNombres, diccionarioDe } from '../templateHeaders'
import { buscarStock } from '../../../services/stockLookup'

/** Tono de los estados de texto más comunes (por ejemplo, la columna Estado de Store). */
const TONO_TEXTO: Record<string, string> = {
  REPONER: 'is-danger',
  REVISAR: 'is-warning',
  BIEN: 'is-success'
}

const formatCustomColumnValue = (val: number | string, formato?: ColumnDisplayFormat): string => {
  if (typeof val === 'string') return val || '—'
  if (typeof val !== 'number' || isNaN(val)) return '0'
  switch (formato) {
    case 'decimal':
      return val.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    case 'moneda_pen':
      return `S/ ${Math.round(val).toLocaleString('es-PE')}`
    case 'moneda_usd':
      return `$ ${Math.round(val).toLocaleString('es-PE')}`
    case 'porcentaje':
      return `${(val * 100).toFixed(1)}%`
    case 'entero':
    default:
      return Math.round(val).toLocaleString('es-PE')
  }
}

interface ProjectionMatrixSubViewProps {
  selectedOrder: ProjectionOrder | null
  /** Estado del autoguardado en Supabase */
  saveState: { status: 'idle' | 'pending' | 'saving' | 'saved' | 'error'; at?: Date; error?: string }
  onRetrySave: () => void
  activeTemplate: ProjectionTemplate
  isOrderLocked: boolean
  loading: boolean
  errorMsg: string | null
  successMsg: string | null
  setSuccessMsg: (msg: string | null) => void
  onBackToList: () => void
  onOpenExcelModal: () => void
  onSyncLiveStock: () => Promise<void> | void
  syncingStock: boolean
  onSaveOrderSnapshot: () => Promise<void> | void
  onExportCSV: () => void
  onTerminarProyeccion: () => Promise<void> | void
  isEmittingOrder: boolean
  calculatedRows: CalculatedProjectionRow[]
  onGoToApprovalSummary: () => void
  onOpenPackingPlan: () => Promise<void> | void
  isGeneratingPackingPlan: boolean
  onOpenReceptions?: () => void
  metrics: { criticos: number; sugeridos: number; totalUnidadesSugeridas: number }
  items: ProjectionItem[]
  activeMonthsInAverage: string[]
  startMonth: string
  endMonth: string
  ignoreZeroMonths: boolean
  isUpdatingMonthRange: boolean
  onApplyMonthRange: (newStart: string, newEnd: string, newIgnore: boolean) => Promise<void> | void
  onSetQuickMonthPreset: (preset: 'all' | 'quarter' | 'semester') => void
  onOpenAddMonthModal: () => void
  formulaBarColumn: CalculableColumnKey
  setFormulaBarColumn: (col: CalculableColumnKey) => void
  columnChips: Record<string, string>
  onOpenEquationModal: (col: CalculableColumnKey) => void
  selectedColumnForEquation: CalculableColumnKey
  onOpenAddColumnModal: () => void
  onOpenParamsModal: () => void
  searchTerm: string
  setSearchTerm: (val: string) => void
  isSearchDropdownOpen: boolean
  setIsSearchDropdownOpen: (open: boolean) => void
  onLoadCatalogProductsFromDB: () => Promise<void> | void
  searchWrapperRef: RefObject<HTMLDivElement | null>
  matchingCatalogProducts: Array<{ id_producto?: number | null; sku?: string; nombre: string }>
  liveStockMap: Map<string, number>
  onQuickAddProduct: (prod: { id_producto?: number | null; sku?: string; nombre: string }) => Promise<void> | void
  filteredRows: CalculatedProjectionRow[]
  selectedItemIds: Set<number>
  onToggleSelectAll: () => void
  onToggleSelectRow: (id_item: number) => void
  onDeleteMonth: (month: string) => void
  onCellChange: (id_item: number, field: string, rawValue: string) => void
  onResetManualAverage: (id_item: number) => void
  onResetManualRound: (id_item: number) => void
  onDeleteItem: (id_item: number, name: string) => Promise<void> | void
}

export function ProjectionMatrixSubView({
  selectedOrder,
  saveState,
  onRetrySave,
  activeTemplate,
  isOrderLocked,
  loading,
  errorMsg,
  successMsg,
  setSuccessMsg: _setSuccessMsg,
  onBackToList,
  onOpenExcelModal,
  onSyncLiveStock,
  syncingStock,
  onSaveOrderSnapshot,
  onExportCSV,
  onTerminarProyeccion,
  isEmittingOrder,
  calculatedRows,
  onGoToApprovalSummary,
  onOpenPackingPlan,
  isGeneratingPackingPlan,
  onOpenReceptions,
  metrics,
  items,
  activeMonthsInAverage,
  startMonth,
  endMonth,
  ignoreZeroMonths,
  isUpdatingMonthRange,
  onApplyMonthRange,
  onSetQuickMonthPreset,
  onOpenAddMonthModal,
  formulaBarColumn,
  setFormulaBarColumn,
  columnChips,
  onOpenEquationModal,
  selectedColumnForEquation,
  onOpenAddColumnModal,
  onOpenParamsModal,
  searchTerm,
  setSearchTerm,
  isSearchDropdownOpen,
  setIsSearchDropdownOpen,
  onLoadCatalogProductsFromDB,
  searchWrapperRef,
  matchingCatalogProducts,
  liveStockMap,
  onQuickAddProduct,
  filteredRows,
  selectedItemIds,
  onToggleSelectAll,
  onToggleSelectRow,
  onDeleteMonth,
  onCellChange,
  onResetManualAverage,
  onResetManualRound,
  onDeleteItem
}: ProjectionMatrixSubViewProps) {
  const num = (n: number) => n.toLocaleString('es-PE')
  // Cuadro en grande: la matriz ocupa toda la pantalla, como una hoja de Excel
  const [ampliado, setAmpliado] = useState(false)
  useEffect(() => {
    if (!ampliado) return
    const cerrarConEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) setAmpliado(false)
    }
    const overflowPrevio = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', cerrarConEsc)
    return () => {
      document.body.style.overflow = overflowPrevio
      window.removeEventListener('keydown', cerrarConEsc)
    }
  }, [ampliado])
  const ETAPA: Record<string, { label: string; tone: string }> = {
    BORRADOR: { label: 'Borrador', tone: '' },
    FALTA_APROBACION: { label: 'Falta aprobación', tone: 'is-warning' },
    TRANSITO: { label: 'En tránsito', tone: 'is-brand' },
    RECIBIDA: { label: 'Recibida', tone: 'is-success' }
  }
  const etapa = ETAPA[selectedOrder?.estado ?? 'BORRADOR'] ?? ETAPA.BORRADOR
  const meses = activeTemplate?.columnas_meses ?? []
  const dicNombres = activeTemplate ? diccionarioDe(activeTemplate) : null
  const conNombres = (f: string) => (dicNombres && f ? aNombres(f, dicNombres) : f)
  const personalizadas = activeTemplate?.columnas_personalizadas ?? []
  const sinMeses = meses.length === 0
  // Columnas fijas: cada plantilla puede renombrarlas u ocultarlas
  const colCfg = activeTemplate?.columnas_estandar ?? {}
  const visible = (id: StandardColumnId) => colCfg[id]?.visible !== false
  const nombreCol = (id: StandardColumnId, defecto: string) => colCfg[id]?.nombre?.trim() || defecto
  const enDias = activeTemplate?.lead_time_unidad === 'DIAS'
  const diasMes = Number(activeTemplate?.dias_por_mes) || 30
  const estandarVisibles = (
    ['stock_min', 'seguridad', 'stock_min_f', 'stock_min_redondeado', 'compra_sugerida', 'meses_duracion'] as StandardColumnId[]
  ).filter(visible).length
  const totalColumnas = 5 + estandarVisibles + meses.length + personalizadas.length

  const guardado =
    saveState.status === 'saving'
      ? { text: 'Guardando…', tone: '' }
      : saveState.status === 'pending'
        ? { text: 'Cambios sin guardar', tone: 'is-warning' }
        : saveState.status === 'error'
          ? { text: 'No se pudo guardar', tone: 'is-danger' }
          : saveState.status === 'saved'
            ? {
                text: `Guardado a las ${saveState.at?.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) ?? ''}`,
                tone: 'is-success'
              }
            : { text: 'Se guarda solo', tone: '' }

  /** Cabecera de una columna calculada: nombre, marca de fórmula y regla actual. */
  const thFormula = (col: CalculableColumnKey, nombre: string, regla: string, extra = '') => (
    <th
      scope="col"
      className={`mx-num mx-fx${selectedColumnForEquation === col ? ' is-selected' : ''}${extra}`}
      onClick={() => onOpenEquationModal(col)}
      title={`Editar la fórmula de ${nombre.toLowerCase()}`}
    >
      <span className="mx-th-name">
        {nombre} <span className="mx-fx-mark">fx</span>
      </span>
      <span className="mx-th-rule">{regla}</span>
    </th>
  )

  return (
    <section className={`mx-view${ampliado ? ' is-ampliado' : ''}`} aria-labelledby="mx-title">
      <button type="button" className="link-back" onClick={onBackToList}>
        Volver a la lista de órdenes
      </button>

      {/* Encabezado */}
      <header className="page-head">
        <div>
          <h1 id="mx-title" className="page-title">
            Proyección de {selectedOrder?.numero_orden ?? 'la orden'}
          </h1>
          <ul className="pf-meta">
            <li>
              <span className={`pf-level ${etapa.tone}`}>{etapa.label}</span>
            </li>
            {selectedOrder?.descripcion && selectedOrder.descripcion !== `Orden ${selectedOrder.numero_orden}` && (
              <li>{selectedOrder.descripcion}</li>
            )}
            <li>{activeTemplate?.nombre ?? 'Sin plantilla'}</li>
            {!isOrderLocked && (
              <li>
                <span className={`mx-save ${guardado.tone}`} role="status" aria-live="polite">
                  {guardado.text}
                </span>
                {saveState.status === 'error' && (
                  <button type="button" className="link-button" onClick={onRetrySave} title={saveState.error}>
                    Reintentar
                  </button>
                )}
                {saveState.status === 'pending' && (
                  <button type="button" className="link-button" onClick={() => void onSaveOrderSnapshot()}>
                    Guardar ahora
                  </button>
                )}
              </li>
            )}
          </ul>
        </div>
        <div className="page-head-actions">
          {!isOrderLocked && (
            <>
              <button type="button" className="button secondary" onClick={onOpenExcelModal}>
                Cargar salidas de Excel
              </button>
              <button type="button" className="button secondary" onClick={() => void onSyncLiveStock()} disabled={syncingStock}>
                {syncingStock ? 'Sincronizando…' : 'Traer stock del almacén'}
              </button>
            </>
          )}
          <button type="button" className="button secondary" onClick={onExportCSV}>
            Exportar CSV
          </button>
          {!isOrderLocked && selectedOrder?.estado !== 'FALTA_APROBACION' && (
            <button
              type="button"
              className="button"
              onClick={() => void onTerminarProyeccion()}
              disabled={isEmittingOrder || calculatedRows.length === 0}
              title="Pasa la orden a revisión y aprobación"
            >
              Terminar proyección
            </button>
          )}
          {!isOrderLocked && selectedOrder?.estado === 'FALTA_APROBACION' && (
            <button type="button" className="button" onClick={onGoToApprovalSummary} disabled={isEmittingOrder}>
              Revisar y aprobar
            </button>
          )}
        </div>
      </header>

      {isOrderLocked && selectedOrder && (
        <section className="mx-locked" aria-label="Proyección aprobada">
          <p className="mx-locked-text">
            <strong>Proyección aprobada.</strong> Cantidades, consumos y fórmulas quedan congelados para auditoría.
          </p>
          <div className="mx-locked-actions">
            <button type="button" className="btn-detail" onClick={onGoToApprovalSummary}>
              Ver resumen de aprobación
            </button>
            <button type="button" className="btn-detail" onClick={() => void onOpenPackingPlan()} disabled={isGeneratingPackingPlan}>
              {isGeneratingPackingPlan ? 'Generando…' : 'Ver packing list'}
            </button>
            {onOpenReceptions && (
              <button type="button" className="btn-detail" onClick={onOpenReceptions}>
                Ver en Recepciones
              </button>
            )}
          </div>
        </section>
      )}

      {errorMsg && (
        <div className="notice-bar is-danger" role="alert">
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="notice-bar is-success" role="status">
          <span>{successMsg}</span>
          {onOpenReceptions && successMsg.includes('creada con éxito') && (
            <button type="button" className="notice-bar-close" onClick={onOpenReceptions}>
              Ir a Recepciones
            </button>
          )}
        </div>
      )}

      {sinMeses && (
        <div className="mp-state mp-state-empty">
          <p>
            Esta orden aún no tiene consumos mensuales. Carga el Excel con las salidas a las agencias o agrega los meses
            uno por uno para calcular la compra.
          </p>
          <div className="mx-empty-actions">
            {!isOrderLocked && (
              <button type="button" className="button" onClick={onOpenAddMonthModal}>
                Agregar meses
              </button>
            )}
            <button type="button" className="button secondary" onClick={onOpenExcelModal}>
              Cargar salidas de Excel
            </button>
          </div>
        </div>
      )}

      {/* Indicadores */}
      <dl className="kpi-strip" aria-label="Resumen de la proyección">
        <div className="kpi">
          <dt className="kpi-label">Productos</dt>
          <dd className="kpi-value">{loading ? '…' : num(items.length)}</dd>
          <dd className="kpi-context">En la matriz</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Riesgo de quiebre</dt>
          <dd className={`kpi-value${metrics.criticos > 0 ? ' mx-kpi-danger' : ''}`}>{loading ? '…' : num(metrics.criticos)}</dd>
          <dd className="kpi-context">Con stock crítico</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Productos a comprar</dt>
          <dd className="kpi-value">{loading ? '…' : num(metrics.sugeridos)}</dd>
          <dd className="kpi-context">Con compra sugerida mayor a cero</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Unidades sugeridas</dt>
          <dd className="kpi-value">{loading ? '…' : num(metrics.totalUnidadesSugeridas)}</dd>
          <dd className="kpi-context">Suma de la compra calculada</dd>
        </div>
      </dl>

      {/* Rango de meses y fórmulas */}
      <ProjectionMonthRangeBar
        activeTemplate={activeTemplate}
        activeMonthsInAverage={activeMonthsInAverage}
        startMonth={startMonth}
        endMonth={endMonth}
        ignoreZeroMonths={ignoreZeroMonths}
        isOrderLocked={isOrderLocked}
        isUpdatingMonthRange={isUpdatingMonthRange}
        onApplyMonthRange={onApplyMonthRange}
        onSetQuickMonthPreset={onSetQuickMonthPreset}
        onOpenAddMonthModal={onOpenAddMonthModal}
      />
      <ProjectionFormulaBar
        activeTemplate={activeTemplate}
        formulaBarColumn={formulaBarColumn}
        setFormulaBarColumn={setFormulaBarColumn}
        columnChips={columnChips}
        onOpenEquationModal={onOpenEquationModal}
        onOpenAddColumnModal={onOpenAddColumnModal}
        onOpenParamsModal={onOpenParamsModal}
        isOrderLocked={isOrderLocked}
      />

      {/* Añadir productos */}
      <div className="mp-toolbar mx-toolbar">
        {ampliado && (
          <p className="mx-ampliado-title">
            Proyección de {selectedOrder?.numero_orden ?? 'la orden'}
            <span>
              {num(items.length)} {items.length === 1 ? 'producto' : 'productos'}
            </span>
          </p>
        )}
        {isOrderLocked ? (
          <p className="rc-step-text">La orden ya fue emitida: no se pueden agregar ni quitar productos.</p>
        ) : (
          <div className="mx-search" ref={searchWrapperRef}>
            <input
              type="search"
              className="mp-search"
              placeholder="Añadir producto: busca por nombre o SKU"
              aria-label="Buscar producto para añadir"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value)
                setIsSearchDropdownOpen(true)
              }}
              onFocus={() => {
                setIsSearchDropdownOpen(true)
                void onLoadCatalogProductsFromDB()
              }}
            />
            {isSearchDropdownOpen && searchTerm.trim().length > 0 && (
              <div className="mx-dropdown" role="listbox" aria-label="Productos del catálogo">
                <p className="mx-dropdown-head">
                  {matchingCatalogProducts.length} {matchingCatalogProducts.length === 1 ? 'producto' : 'productos'} del catálogo
                </p>
                {matchingCatalogProducts.length > 0 ? (
                  matchingCatalogProducts.map((p) => {
                    const isAdded = items.some((it) => it.nombre_producto.toUpperCase() === p.nombre.toUpperCase())
                    const stockP = buscarStock(liveStockMap, p.id_producto, p.nombre)
                    return (
                      <div key={p.sku || p.nombre} className={`mx-option${isAdded ? ' is-added' : ''}`}>
                        <div className="mx-option-body">
                          <span className="mx-option-name">{p.nombre}</span>
                          <span className="mx-option-meta">
                            {p.sku ?? 'Sin SKU'}
                            {stockP !== undefined ? `, stock ${num(stockP)}` : ''}
                          </span>
                        </div>
                        {isAdded ? (
                          <span className="mx-option-added">Ya está</span>
                        ) : (
                          <button type="button" className="btn-detail" onClick={() => void onQuickAddProduct(p)}>
                            Añadir
                          </button>
                        )}
                      </div>
                    )
                  })
                ) : (
                  <p className="pf-empty mx-dropdown-empty">Ningún producto del catálogo coincide.</p>
                )}
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          className="button secondary mx-ampliar"
          aria-pressed={ampliado}
          onClick={() => setAmpliado((v) => !v)}
          title={ampliado ? 'Volver a la vista normal (Esc)' : 'La matriz ocupa toda la pantalla'}
        >
          {ampliado ? 'Salir de pantalla grande' : 'Ver cuadro en grande'}
        </button>
      </div>

      {/* Matriz */}
      <div className="table-wrap mx-wrap">
        <table className="mx-table">
          <thead>
            <tr>
              <th scope="col" className="mx-check-col mx-sticky-0">
                <input
                  type="checkbox"
                  checked={filteredRows.length > 0 && selectedItemIds.size === filteredRows.length}
                  onChange={onToggleSelectAll}
                  aria-label="Seleccionar todos"
                />
              </th>
              <th scope="col" className="mx-name-col mx-sticky-1">
                Producto
              </th>

              {meses.map((m) => {
                const enPromedio = activeMonthsInAverage.includes(m)
                return (
                  <th
                    key={m}
                    scope="col"
                    className={`mx-num mx-month${enPromedio ? ' is-in-average' : ''}`}
                    title={enPromedio ? `${m}: entra en el promedio` : `${m}: fuera del rango del promedio`}
                  >
                    <span className="mx-th-name">
                      {m}
                      {!isOrderLocked && (
                        <button
                          type="button"
                          className="mx-month-remove"
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeleteMonth(m)
                          }}
                          aria-label={`Quitar el mes ${m}`}
                          title={`Quitar el mes ${m}`}
                        >
                          ×
                        </button>
                      )}
                    </span>
                    <span className="mx-th-rule">{enPromedio ? 'En el promedio' : 'Histórico'}</span>
                  </th>
                )
              })}

              <th scope="col" className="mx-num mx-calc">
                <span className="mx-th-name">Promedio</span>
                <span className="mx-th-rule">
                  {activeMonthsInAverage.length} {activeMonthsInAverage.length === 1 ? 'mes' : 'meses'}
                </span>
              </th>
              <th scope="col" className="mx-num">
                <span className="mx-th-name">Stock real</span>
                <span className="mx-th-rule">En almacén</span>
              </th>
              {visible('stock_min') &&
                thFormula(
                  'stock_min',
                  nombreCol('stock_min', 'Stock mínimo'),
                  activeTemplate?.formula_stock_min ? 'Fórmula propia' : `Promedio × ${activeTemplate?.lead_time_meses || 3} meses`
                )}
              {visible('seguridad') &&
                thFormula(
                  'seguridad',
                  nombreCol('seguridad', 'Seguridad'),
                  activeTemplate?.formula_seguridad ? 'Fórmula propia' : `${Math.round((activeTemplate?.seguridad_pct || 0.2) * 100)} % del mínimo`
                )}
              {visible('stock_min_f') &&
                thFormula(
                  'stock_min_f',
                  nombreCol('stock_min_f', 'Mínimo final'),
                  activeTemplate?.formula_stock_min_f ? 'Fórmula propia' : 'Mínimo + seguridad'
                )}
              {visible('stock_min_redondeado') && thFormula('stock_min_redondeado', nombreCol('stock_min_redondeado', 'Redondeado'), 'Editable')}

              {personalizadas.map((col) => (
                <th
                  key={col.id}
                  scope="col"
                  className={`mx-num mx-fx mx-custom${selectedColumnForEquation === col.id ? ' is-selected' : ''}`}
                  onClick={() => onOpenEquationModal(col.id)}
                  title={`${col.nombre}: ${conNombres(col.formula)}. Clic para editar la fórmula.`}
                >
                  <span className="mx-th-name">
                    {col.nombre} <span className="mx-fx-mark">fx</span>
                  </span>
                  <span className="mx-th-rule">Columna propia</span>
                </th>
              ))}

              {visible('compra_sugerida') &&
                thFormula(
                  'compra_sugerida',
                  nombreCol('compra_sugerida', 'Compra'),
                  activeTemplate?.formula_compra ? 'Fórmula propia' : `Factor × ${activeTemplate?.factor_compra || 2}`,
                  ' mx-buy'
                )}
              {visible('meses_duracion') &&
                thFormula('meses_duracion', nombreCol('meses_duracion', 'Duración'), enDias ? 'Días de stock' : 'Meses de stock')}
              <th scope="col" className="mx-actions-col">
                <span className="visually-hidden">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={totalColumnas} className="mx-empty">
                  {items.length === 0
                    ? 'Aún no hay productos. Añádelos con el buscador o carga las salidas desde Excel.'
                    : 'Ningún producto coincide con la búsqueda.'}
                </td>
              </tr>
            ) : (
              filteredRows.map((r) => {
                const isSelected = selectedItemIds.has(r.id_item)
                const sinDato = r.texto_duracion === 'Sin stock' || r.texto_duracion === 'Sin consumo'
                const tono =
                  r.texto_duracion === 'Sin consumo'
                    ? ''
                    : r.estado_critico === 'CRITICO'
                      ? 'is-danger'
                      : r.estado_critico === 'REORDEN'
                        ? 'is-warning'
                        : 'is-success'
                const redondeoManual = (r.stock_min_redondeado_manual ?? null) !== null
                const promedioManual = (r.promedio_manual ?? null) !== null

                return (
                  <tr key={r.id_item} className={isSelected ? 'is-selected' : undefined}>
                    <td className="mx-check-col mx-sticky-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelectRow(r.id_item)}
                        aria-label={`Seleccionar ${r.nombre_producto}`}
                      />
                    </td>
                    <th scope="row" className="mx-name-col mx-sticky-1">
                      {r.nombre_producto}
                    </th>

                    {meses.map((m) => {
                      const val = r.datos_meses[m] ?? 0
                      const enPromedio = activeMonthsInAverage.includes(m)
                      return (
                        <td key={m} className={`mx-num${enPromedio ? ' is-in-average' : ''}`}>
                          {!isOrderLocked ? (
                            <input
                              type="number"
                              className="mx-cell"
                              value={val}
                              onChange={(e) => onCellChange(r.id_item, `mes_${m}`, e.target.value)}
                              aria-label={`${r.nombre_producto}, ${m}`}
                            />
                          ) : (
                            num(val)
                          )}
                        </td>
                      )
                    })}

                    <td className="mx-num mx-calc">
                      <strong>{num(r.promedio_final)}</strong>
                      {promedioManual && (
                        <span className="mx-manual">
                          Manual
                          {!isOrderLocked && (
                            <button
                              type="button"
                              className="link-button"
                              onClick={() => onResetManualAverage(r.id_item)}
                              title="Volver al promedio calculado"
                            >
                              Restaurar
                            </button>
                          )}
                        </span>
                      )}
                    </td>

                    <td className="mx-num">
                      {!isOrderLocked ? (
                        <input
                          type="number"
                          min="0"
                          className="mx-cell is-strong"
                          value={r.stock_real}
                          onChange={(e) => onCellChange(r.id_item, 'stock_real', e.target.value)}
                          aria-label={`Stock real de ${r.nombre_producto}`}
                        />
                      ) : (
                        <strong>{num(r.stock_real)}</strong>
                      )}
                    </td>

                    {visible('stock_min') && <td className="mx-num">{num(r.stock_min)}</td>}
                    {visible('seguridad') && <td className="mx-num">{num(r.seguridad)}</td>}
                    {visible('stock_min_f') && <td className="mx-num">{num(r.stock_min_f)}</td>}

                    {visible('stock_min_redondeado') && (
                    <td className="mx-num">
                      {!isOrderLocked ? (
                        <>
                          <input
                            type="number"
                            min="0"
                            className={`mx-cell is-strong${redondeoManual ? ' is-manual' : ''}`}
                            value={r.stock_min_redondeado}
                            onChange={(e) => onCellChange(r.id_item, 'stock_min_redondeado_manual', e.target.value)}
                            aria-label={`Stock redondeado de ${r.nombre_producto}`}
                          />
                          {redondeoManual && (
                            <span className="mx-manual">
                              Manual
                              <button
                                type="button"
                                className="link-button"
                                onClick={() => onResetManualRound(r.id_item)}
                                title="Volver al valor calculado"
                              >
                                Restaurar
                              </button>
                            </span>
                          )}
                        </>
                      ) : (
                        <strong>{num(r.stock_min_redondeado)}</strong>
                      )}
                    </td>
                    )}

                    {personalizadas.map((col) => {
                      const valor = r.valores_personalizados?.[col.id] ?? 0
                      if (col.formato === 'texto' || typeof valor === 'string') {
                        const tonoTexto = TONO_TEXTO[String(valor).toUpperCase()]
                        return (
                          <td key={col.id} className="mx-custom mx-text">
                            {tonoTexto ? (
                              <span className={`pf-level ${tonoTexto}`}>{formatCustomColumnValue(valor, col.formato)}</span>
                            ) : (
                              formatCustomColumnValue(valor, col.formato)
                            )}
                          </td>
                        )
                      }
                      return (
                        <td key={col.id} className="mx-num mx-custom">
                          {formatCustomColumnValue(valor, col.formato)}
                        </td>
                      )
                    })}

                    {visible('compra_sugerida') && (
                      <td className={`mx-num mx-buy${r.compra_sugerida > 0 ? ' has-value' : ''}`}>{num(r.compra_sugerida)}</td>
                    )}

                    {visible('meses_duracion') && (
                    <td
                      className="mx-num mx-duration"
                      title={
                        r.texto_duracion === 'Sin stock'
                          ? 'Ingresa el stock real para calcular cuánto dura.'
                          : r.texto_duracion === 'Sin consumo'
                            ? 'No hay salidas en los meses del promedio: el stock no se agota.'
                            : `${r.texto_duracion} de cobertura`
                      }
                    >
                      <span className={`pf-level ${tono}`}>
                        {sinDato
                          ? r.texto_duracion
                          : enDias
                            ? `${Math.round(r.meses_duracion * diasMes).toLocaleString('es-PE')} días`
                            : `${r.meses_duracion.toLocaleString('es-PE', { maximumFractionDigits: 1 })} meses`}
                      </span>
                      {!sinDato && (
                        <span className="mx-sub">
                          {r.texto_duracion}, se agota el {r.fecha_quiebre}
                        </span>
                      )}
                      {r.texto_duracion === 'Sin stock' && <span className="mx-sub">Ingresa el stock real</span>}
                    </td>
                    )}

                    <td className="mx-actions-col">
                      {!isOrderLocked && (
                        <button
                          type="button"
                          className="btn-detail-danger"
                          onClick={() => void onDeleteItem(r.id_item, r.nombre_producto)}
                          aria-label={`Quitar ${r.nombre_producto} de la proyección`}
                        >
                          Quitar
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
