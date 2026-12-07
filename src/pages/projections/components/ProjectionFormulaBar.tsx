import { projectionFormulaEngine } from '../../../services/projectionFormulaEngine'
import { aNombres, diccionarioDe } from '../templateHeaders'
import type { CalculableColumnKey, ProjectionTemplate, StandardColumnId } from '../../../types/projections'

interface ProjectionFormulaBarProps {
  activeTemplate: ProjectionTemplate
  formulaBarColumn: CalculableColumnKey
  setFormulaBarColumn: (col: CalculableColumnKey) => void
  columnChips: Record<string, string>
  onOpenEquationModal: (col: CalculableColumnKey) => void
  onOpenAddColumnModal: () => void
  onOpenParamsModal: () => void
  isOrderLocked: boolean
}

const ESTANDAR: Array<[CalculableColumnKey, string]> = [
  ['stock_min', 'Stock mínimo'],
  ['seguridad', 'Stock de seguridad'],
  ['stock_min_f', 'Stock mínimo final'],
  ['stock_min_redondeado', 'Stock redondeado'],
  ['compra_sugerida', 'Compra sugerida'],
  ['meses_duracion', 'Meses de duración']
]

export function ProjectionFormulaBar({
  activeTemplate,
  formulaBarColumn,
  setFormulaBarColumn,
  columnChips,
  onOpenEquationModal,
  onOpenAddColumnModal,
  onOpenParamsModal,
  isOrderLocked
}: ProjectionFormulaBarProps) {
  if (!activeTemplate) return null
  const propias = activeTemplate.columnas_personalizadas ?? []
  const enUso = projectionFormulaEngine.columnasDelSistemaEnUso(activeTemplate)
  const formula = columnChips[formulaBarColumn] ? aNombres(columnChips[formulaBarColumn], diccionarioDe(activeTemplate)) : ''

  return (
    <section className="pb-bar pb-formula" aria-label="Fórmulas de la matriz">
      <span className="pb-fx" aria-hidden="true">
        fx
      </span>
      <label className="pb-field">
        <span className="visually-hidden">Columna</span>
        <select
          className="mp-select"
          value={formulaBarColumn}
          onChange={(e) => setFormulaBarColumn(e.target.value as CalculableColumnKey)}
          aria-label="Columna cuya fórmula se muestra"
        >
          <optgroup label="Columnas del sistema">
            {ESTANDAR.filter(([k]) => enUso.includes(k as StandardColumnId)).map(([k, l]) => (
              <option key={k} value={k}>
                {activeTemplate.columnas_estandar?.[k as StandardColumnId]?.nombre ?? l}
              </option>
            ))}
          </optgroup>
          {propias.length > 0 && (
            <optgroup label="Columnas propias">
              {propias.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.nombre}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <output className="pb-expr" title={formula}>
        = {formula || 'sin fórmula'}
      </output>
      <div className="pb-actions">
        {!isOrderLocked && (
          <>
            <button type="button" className="btn-detail" onClick={() => onOpenEquationModal(formulaBarColumn)}>
              Editar fórmula
            </button>
            <button type="button" className="btn-detail" onClick={onOpenAddColumnModal}>
              Nueva columna calculada
            </button>
          </>
        )}
        <button type="button" className="btn-detail" onClick={onOpenParamsModal}>
          Lead time y seguridad
        </button>
      </div>
    </section>
  )
}
