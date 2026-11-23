import type React from 'react'
import { useEscape } from '../../../lib/useEscape'
import { projectionFormulaEngine, type FormulaEvaluationContext } from '../../../services/projectionFormulaEngine'
import type { CalculatedProjectionRow, ColumnDisplayFormat, ProjectionTemplate } from '../../../types/projections'
import { FORMATOS, FormulaInput, PresetList, SimulationTable, TokenPicker, formatearValor } from './FormulaParts'

interface AddCustomColumnModalProps {
  isOpen: boolean
  onClose: () => void
  activeTemplate: ProjectionTemplate
  newColName: string
  newColVariable: string
  newColFormula: string
  newColFormat: ColumnDisplayFormat
  onColNameChange: (val: string) => void
  setNewColVariable: (val: string) => void
  setNewColFormula: (val: string) => void
  setNewColFormat: (fmt: ColumnDisplayFormat) => void
  onInsertToken: (token: string) => void
  formulaValidation: { valid: boolean; error?: string }
  simulationSampleRows: CalculatedProjectionRow[]
  isAddingColumn: boolean
  onSubmit: (e: React.FormEvent) => Promise<void> | void
}

const MODELOS = [
  {
    id: 'costo',
    label: 'Costo estimado de la compra',
    formula: 'COMPRA_SUGERIDA * 25',
    description: 'La compra sugerida por un costo unitario (aquí S/ 25; cámbialo).'
  },
  {
    id: 'cajas50',
    label: 'Compra en bultos de 50',
    formula: 'CEIL(COMPRA_SUGERIDA / 50)',
    description: 'Cuántos bultos de 50 unidades hacen falta, redondeando hacia arriba.'
  },
  {
    id: 'total',
    label: 'Stock al llegar la compra',
    formula: 'STOCK_REAL + COMPRA_SUGERIDA',
    description: 'Lo que habría en almacén cuando llegue el pedido.'
  },
  {
    id: 'cobertura',
    label: 'Meses de cobertura con la compra',
    formula: '(STOCK_REAL + COMPRA_SUGERIDA) / (PROM_MEN > 0 ? PROM_MEN : 1)',
    description: 'Cuántos meses alcanza el stock más la compra.'
  },
  {
    id: 'deficit',
    label: 'Falta para el stock mínimo final',
    formula: 'MAX(0, STOCK_MIN_F - STOCK_REAL)',
    description: 'Unidades que faltan para llegar al mínimo final, sin redondear.'
  }
]

const VARIABLES = [
  { token: 'PROM_MEN', label: 'Promedio mensual' },
  { token: 'STOCK_REAL', label: 'Stock real' },
  { token: 'LEAD_TIME', label: 'Lead time' },
  { token: 'STOCK_MIN', label: 'Stock mínimo' },
  { token: 'SEG', label: 'Seguridad' },
  { token: 'STOCK_MIN_F', label: 'Stock mínimo final' },
  { token: 'STOCK_REDONDEADO', label: 'Stock redondeado' },
  { token: 'COMPRA_SUGERIDA', label: 'Compra sugerida' },
  { token: 'MESES_DURACION', label: 'Meses de duración' }
]

export function AddCustomColumnModal(props: AddCustomColumnModalProps) {
  if (!props.isOpen || !props.activeTemplate) return null
  return <AddColumnForm {...props} />
}

function AddColumnForm({
  onClose,
  activeTemplate,
  newColName,
  newColVariable,
  newColFormula,
  newColFormat,
  onColNameChange,
  setNewColVariable,
  setNewColFormula,
  setNewColFormat,
  onInsertToken,
  formulaValidation,
  simulationSampleRows,
  isAddingColumn,
  onSubmit
}: AddCustomColumnModalProps) {
  useEscape(() => !isAddingColumn && onClose())

  const variables = [
    ...VARIABLES,
    ...(activeTemplate.columnas_personalizadas || []).map((c) => ({
      token: (c.codigo_variable || c.id).toUpperCase(),
      label: c.nombre
    }))
  ]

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
      DIAS_MES: activeTemplate.dias_por_mes || 30,
      COMPRA_SUGERIDA: s.compra_sugerida,
      MESES_DURACION: s.meses_duracion
    }
    return {
      id: s.id_item,
      nombre: s.nombre_producto,
      valores: [s.stock_real.toLocaleString('es-PE'), s.compra_sugerida.toLocaleString('es-PE')],
      resultado: formatearValor(projectionFormulaEngine.evaluateFormula(newColFormula, ctx), newColFormat)
    }
  })

  return (
    <div className="modal-overlay" onClick={() => !isAddingColumn && onClose()}>
      <div
        className="modal-window pf-window loc-modal fx-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-col-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="add-col-title" className="pf-title">
              Nueva columna calculada
            </h2>
            <p className="loc-modal-sub">Como una columna de Excel: se calcula sola para cada producto de la matriz.</p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose} disabled={isAddingColumn}>
            Cerrar
          </button>
        </header>

        <form className="mc-form pf-section" onSubmit={(e) => void onSubmit(e)}>
          <div className="fx-row3">
            <label>
              Nombre de la columna
              <input
                required
                value={newColName}
                onChange={(e) => onColNameChange(e.target.value)}
                placeholder="Costo de reposición"
                autoFocus
              />
            </label>
            <label>
              Nombre para fórmulas
              <input
                className="fx-input"
                required
                value={newColVariable}
                onChange={(e) => setNewColVariable(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))}
                placeholder="COSTO_TOTAL"
                spellCheck={false}
              />
              <span className="us-help">Con él, otras columnas pueden usar este valor.</span>
            </label>
            <label>
              Formato
              <select
                className="mp-select"
                value={newColFormat}
                onChange={(e) => setNewColFormat(e.target.value as ColumnDisplayFormat)}
              >
                {FORMATOS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <PresetList presets={MODELOS} current={newColFormula} onPick={setNewColFormula} />
          <TokenPicker variables={variables} onInsert={onInsertToken} />
          <FormulaInput
            value={newColFormula}
            onChange={setNewColFormula}
            validation={formulaValidation}
            placeholder="COMPRA_SUGERIDA * 25"
          />
          <SimulationTable columns={['Stock real', 'Compra']} rows={filas} resultLabel={newColName || 'Nueva columna'} />

          <div className="mc-form-actions">
            <button type="button" className="button secondary" onClick={onClose} disabled={isAddingColumn}>
              Cancelar
            </button>
            <button
              type="submit"
              className="button"
              disabled={!formulaValidation.valid || isAddingColumn || !newColName.trim() || !newColVariable.trim()}
            >
              {isAddingColumn ? 'Creando…' : 'Crear columna'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
