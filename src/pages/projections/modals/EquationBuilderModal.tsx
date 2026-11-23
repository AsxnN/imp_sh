import { useState } from 'react'
import { useEscape } from '../../../lib/useEscape'
import { projectionFormulaEngine, type FormulaEvaluationContext } from '../../../services/projectionFormulaEngine'
import type {
  CalculableColumnKey,
  CalculatedProjectionRow,
  ColumnDisplayFormat,
  ProjectionTemplate
} from '../../../types/projections'
import { FORMATOS, FormulaInput, PresetList, SimulationTable, TokenPicker, formatearValor } from './FormulaParts'

interface EquationBuilderModalProps {
  isOpen: boolean
  onClose: () => void
  activeTemplate: ProjectionTemplate
  selectedColumnForEquation: CalculableColumnKey
  setSelectedColumnForEquation: (col: CalculableColumnKey) => void
  setFormulaBarColumn: (col: CalculableColumnKey) => void
  draftFormula: string
  setDraftFormula: (formula: string) => void
  draftCustomName: string
  setDraftCustomName: (name: string) => void
  draftCustomFormat: ColumnDisplayFormat
  setDraftCustomFormat: (fmt: ColumnDisplayFormat) => void
  onInsertToken: (token: string) => void
  formulaValidation: { valid: boolean; error?: string }
  simulationSampleRows: CalculatedProjectionRow[]
  isSavingFormula: boolean
  onApplyEquation: () => Promise<void> | void
  onDeleteCustomColumn: (colId: string, colName: string) => Promise<void> | void
}

const ESTANDAR: CalculableColumnKey[] = [
  'stock_min',
  'seguridad',
  'stock_min_f',
  'stock_min_redondeado',
  'compra_sugerida',
  'meses_duracion'
]

export function EquationBuilderModal(props: EquationBuilderModalProps) {
  if (!props.isOpen || !props.activeTemplate) return null
  return <EquationForm {...props} />
}

function EquationForm({
  onClose,
  activeTemplate,
  selectedColumnForEquation,
  setSelectedColumnForEquation,
  setFormulaBarColumn,
  draftFormula,
  setDraftFormula,
  draftCustomName,
  setDraftCustomName,
  draftCustomFormat,
  setDraftCustomFormat,
  onInsertToken,
  formulaValidation,
  simulationSampleRows,
  isSavingFormula,
  onApplyEquation,
  onDeleteCustomColumn
}: EquationBuilderModalProps) {
  const [confirmarBorrado, setConfirmarBorrado] = useState(false)
  useEscape(() => {
    if (confirmarBorrado) setConfirmarBorrado(false)
    else if (!isSavingFormula) onClose()
  })

  const cfg = projectionFormulaEngine.getColumnEquationConfig(selectedColumnForEquation, activeTemplate)
  const columnas = [...ESTANDAR, ...(activeTemplate.columnas_personalizadas?.map((c) => c.id) || [])]
  const cambiado = draftFormula.trim() !== cfg.currentFormula.trim()
  const nombreColumna = draftCustomName || cfg.label

  const elegirColumna = (k: CalculableColumnKey) => {
    const c = projectionFormulaEngine.getColumnEquationConfig(k, activeTemplate)
    setSelectedColumnForEquation(k)
    setFormulaBarColumn(k)
    setDraftFormula(c.currentFormula)
    setConfirmarBorrado(false)
    if (c.isCustom) {
      setDraftCustomName(c.label)
      setDraftCustomFormat(c.format || 'entero')
    }
  }

  const filas = simulationSampleRows.map((s) => {
    const ctx: FormulaEvaluationContext = {
      PROM_MEN: s.promedio_final,
      STOCK_REAL: s.stock_real,
      LEAD_TIME: activeTemplate.lead_time_meses || 3,
      STOCK_MIN: s.stock_min,
      SEG: s.seguridad,
      STOCK_MIN_F: s.stock_min_f,
      STOCK_REDONDEADO: s.stock_min_redondeado,
      FACTOR_COMPRA: activeTemplate.factor_compra || 2,
      SEGURIDAD_PCT: activeTemplate.seguridad_pct || 0.2,
      DIAS_MES: activeTemplate.dias_por_mes || 30
    }
    return {
      id: s.id_item,
      nombre: s.nombre_producto,
      valores: [
        s.promedio_final.toLocaleString('es-PE'),
        s.stock_real.toLocaleString('es-PE'),
        s.stock_min_redondeado.toLocaleString('es-PE')
      ],
      resultado: formatearValor(
        projectionFormulaEngine.evaluateFormula(draftFormula, ctx),
        cfg.isCustom ? draftCustomFormat : cfg.format
      )
    }
  })

  const variables = cfg.availableVariables.map((v) => ({ token: v.token, label: v.label || v.token }))

  return (
    <div className="modal-overlay" onClick={() => !isSavingFormula && !confirmarBorrado && onClose()}>
      <div
        className="modal-window pf-window loc-modal fx-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="eq-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="eq-title" className="pf-title">
              Fórmula de {cfg.label.toLowerCase()}
            </h2>
            <p className="loc-modal-sub">Cómo se calcula esta columna para cada producto de la matriz.</p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose} disabled={isSavingFormula}>
            Cerrar
          </button>
        </header>

        <div className="mc-form pf-section">
          <div className="fx-tabs" role="group" aria-label="Columna">
            {columnas.map((k) => {
              const c = projectionFormulaEngine.getColumnEquationConfig(k, activeTemplate)
              return (
                <button
                  key={k}
                  type="button"
                  className="fx-tab"
                  aria-pressed={selectedColumnForEquation === k}
                  onClick={() => elegirColumna(k)}
                >
                  {c.headerTitle}
                  {c.isCustom && <span className="fx-tab-own"> (propia)</span>}
                </button>
              )
            })}
          </div>

          {selectedColumnForEquation === 'meses_duracion' && (
            <p className="pf-note">
              <strong>Cómo se lee:</strong> cuántos meses dura el stock actual antes de agotarse. Con 1,200 unidades y un
              promedio de 400 al mes, la duración es 1,200 ÷ 400 = 3 meses (unos 90 días).
            </p>
          )}

          {cfg.isCustom && (
            <div className="ct-row">
              <label>
                Nombre de la columna
                <input value={draftCustomName} onChange={(e) => setDraftCustomName(e.target.value)} />
              </label>
              <label>
                Formato
                <select
                  className="mp-select"
                  value={draftCustomFormat}
                  onChange={(e) => setDraftCustomFormat(e.target.value as ColumnDisplayFormat)}
                >
                  {FORMATOS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <PresetList presets={cfg.presets} current={draftFormula} onPick={setDraftFormula} />
          <TokenPicker variables={variables} onInsert={onInsertToken} />
          <FormulaInput
            value={draftFormula}
            onChange={setDraftFormula}
            validation={formulaValidation}
            placeholder="STOCK_REDONDEADO * FACTOR_COMPRA"
          />
          <SimulationTable columns={['Promedio', 'Stock real', 'Redondeado']} rows={filas} resultLabel={cfg.headerTitle} />

          {confirmarBorrado ? (
            <div className="mi-alert is-danger fx-confirm" role="alert">
              <span>
                <strong>¿Eliminar la columna {nombreColumna}?</strong> Se quita de la matriz de esta proyección. Si otra
                columna la usa en su fórmula, dará error.
              </span>
              <span className="fx-confirm-actions">
                <button type="button" className="button secondary" onClick={() => setConfirmarBorrado(false)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="button danger"
                  onClick={() => {
                    setConfirmarBorrado(false)
                    void onDeleteCustomColumn(cfg.key, nombreColumna)
                  }}
                >
                  Eliminar columna
                </button>
              </span>
            </div>
          ) : (
            <div className="mc-form-actions fx-actions">
              {cfg.isCustom ? (
                <button type="button" className="btn-detail-danger" onClick={() => setConfirmarBorrado(true)}>
                  Eliminar columna
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-detail"
                  onClick={() => setDraftFormula(cfg.defaultFormula)}
                  disabled={draftFormula.trim() === cfg.defaultFormula.trim()}
                >
                  Volver a la fórmula original
                </button>
              )}
              <span className="fx-spacer" />
              <button type="button" className="button secondary" onClick={onClose} disabled={isSavingFormula}>
                Cancelar
              </button>
              <button
                type="button"
                className="button"
                disabled={!formulaValidation.valid || isSavingFormula || (!cambiado && !cfg.isCustom)}
                onClick={() => void onApplyEquation()}
              >
                {isSavingFormula ? 'Aplicando…' : !cambiado && !cfg.isCustom ? 'Sin cambios' : 'Aplicar a toda la columna'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
