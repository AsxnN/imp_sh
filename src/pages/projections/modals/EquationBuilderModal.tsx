import { useEffect, useRef, useState, type ClipboardEvent } from 'react'
import { useEscape } from '../../../lib/useEscape'
import { projectionFormulaEngine, type FormulaEvaluationContext } from '../../../services/projectionFormulaEngine'
import type {
  CalculableColumnKey,
  CalculatedProjectionRow,
  ColumnDisplayFormat,
  ProjectionTemplate
} from '../../../types/projections'
import { FORMATOS, PresetList, SimulationTable, TokenPicker, formatearValor } from './FormulaParts'
import { DATOS_FILA, aNombres, aVariables, desdeExcel, diccionarioDe, pareceExcel } from '../templateHeaders'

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
  /** Ya no se usa: el editor inserta en el cursor con nombres de columnas. */
  onInsertToken?: (token: string) => void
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
  const enUso = projectionFormulaEngine.columnasDelSistemaEnUso(activeTemplate)
  const columnas = [
    ...ESTANDAR.filter((k) => enUso.includes(k as (typeof enUso)[number])),
    ...(activeTemplate.columnas_personalizadas?.map((c) => c.id) || [])
  ]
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

  // La fórmula se escribe con nombres de columnas ([Stock mínimo]); la orden la guarda con sus códigos
  const unidad = activeTemplate.lead_time_unidad
  const dic = diccionarioDe(activeTemplate, cfg.isCustom && draftCustomName ? { [cfg.key]: draftCustomName } : {})
  const [texto, setTexto] = useState(() => aNombres(draftFormula, dic))
  const [avisos, setAvisos] = useState<string[]>([])
  const convertida = aVariables(texto, dic)
  const formulaRef = useRef<HTMLTextAreaElement>(null)
  /** Lo último que este editor mandó como fórmula; otro valor significa que cambió desde fuera. */
  const enviada = useRef(draftFormula)

  // Si la fórmula cambia desde fuera (otra columna, una sugerencia, volver a la original), se vuelve a mostrar con nombres
  useEffect(() => {
    if (draftFormula !== enviada.current) {
      enviada.current = draftFormula
      setTexto(aNombres(draftFormula, dic))
      setAvisos([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftFormula])

  function cambiarTexto(t: string) {
    setTexto(t)
    const r = aVariables(t, dic)
    enviada.current = r.error ? '' : r.formula
    setDraftFormula(enviada.current)
  }

  function insertar(trozo: string) {
    const el = formulaRef.current
    const ini = el?.selectionStart ?? texto.length
    const fin = el?.selectionEnd ?? texto.length
    cambiarTexto(texto.slice(0, ini) + trozo + texto.slice(fin))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(ini + trozo.length, ini + trozo.length)
    })
  }

  function pegar(e: ClipboardEvent<HTMLTextAreaElement>) {
    const pegado = e.clipboardData.getData('text')
    if (!pareceExcel(pegado)) return
    e.preventDefault()
    const r = desdeExcel(pegado, unidad)
    insertar(r.texto)
    setAvisos(['Se convirtió la fórmula de Excel.', ...r.avisos])
  }

  const errorTexto = texto.trim() ? convertida.error : null
  const validacion = errorTexto ? { valid: false, error: errorTexto } : formulaValidation
  const nombresDe = (tokens: string[]) => tokens.map((t) => dic.nombreDe.get(t)).filter((n): n is string => Boolean(n))
  const variables = [
    ...DATOS_FILA.map((d) => d.nombre),
    ...nombresDe(cfg.availableVariables.map((v) => v.token).filter((t) => !DATOS_FILA.some((d) => d.token === t)))
  ]
    .filter((n, i, a) => a.indexOf(n) === i)
    .map((n) => ({ token: `[${n}]`, label: n }))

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

          <PresetList
            presets={cfg.presets}
            current={draftFormula}
            onPick={setDraftFormula}
            mostrar={(f) => aNombres(f, dic)}
          />
          <TokenPicker variables={variables} onInsert={insertar} />
          <label className="ct-full">
            Fórmula
            <textarea
              ref={formulaRef}
              rows={2}
              className={`fx-input th-formula${validacion.valid ? '' : ' is-invalid'}`}
              value={texto}
              onChange={(e) => {
                cambiarTexto(e.target.value)
                if (avisos.length) setAvisos([])
              }}
              onPaste={pegar}
              placeholder="[Stock objetivo] * [Factor de compra]"
              aria-invalid={!validacion.valid}
              aria-describedby="fx-validation"
              spellCheck={false}
            />
            <span id="fx-validation" className={`pf-level ${validacion.valid ? 'is-success' : 'is-danger'}`}>
              {validacion.valid ? 'La fórmula es válida' : validacion.error || 'La fórmula tiene un error'}
            </span>
            {avisos.length > 0 && (
              <span className="th-avisos" role="status">
                {avisos.join(' ')}
              </span>
            )}
          </label>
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
                disabled={!validacion.valid || isSavingFormula || (!cambiado && !cfg.isCustom)}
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
