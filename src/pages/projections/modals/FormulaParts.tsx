import type { ColumnDisplayFormat } from '../../../types/projections'

/** Piezas compartidas por el editor de fórmulas y el de columnas nuevas */

export const FORMATOS: Array<[ColumnDisplayFormat, string]> = [
  ['entero', 'Número entero (1,000)'],
  ['decimal', 'Número con decimales (1,000.50)'],
  ['moneda_pen', 'Soles (S/ 1,000)'],
  ['moneda_usd', 'Dólares ($ 1,000)'],
  ['porcentaje', 'Porcentaje (15 %)'],
  ['texto', 'Texto (REPONER, BIEN…)']
]

export function formatearValor(val: number, formato?: ColumnDisplayFormat): string {
  if (typeof val !== 'number' || isNaN(val)) return '0'
  switch (formato) {
    case 'decimal':
      return val.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    case 'moneda_pen':
      return `S/ ${Math.round(val).toLocaleString('es-PE')}`
    case 'moneda_usd':
      return `$ ${Math.round(val).toLocaleString('es-PE')}`
    case 'porcentaje':
      return `${(val * 100).toFixed(1)} %`
    case 'entero':
    default:
      return Math.round(val).toLocaleString('es-PE')
  }
}

export interface Preset {
  id: string
  label: string
  description: string
  formula: string
}

export function PresetList({
  presets,
  current,
  onPick,
  mostrar = (f) => f
}: {
  presets: Preset[]
  current: string
  onPick: (f: string) => void
  /** Cómo se muestra la fórmula (con nombres de columnas). */
  mostrar?: (f: string) => string
}) {
  if (presets.length === 0) return null
  return (
    <fieldset className="fx-group">
      <legend>Modelos listos</legend>
      <div className="fx-presets">
        {presets.map((p) => {
          const activo = current.trim() === p.formula.trim()
          return (
            <button
              key={p.id}
              type="button"
              className={`fx-preset${activo ? ' is-selected' : ''}`}
              aria-pressed={activo}
              onClick={() => onPick(p.formula)}
            >
              <span className="fx-preset-title">{p.label}</span>
              <span className="fx-preset-text">{p.description}</span>
              <code className="fx-code">{mostrar(p.formula)}</code>
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

const OPERADORES = ['+', '-', '*', '/', '(', ')', ';', 'SI(', 'Y(', 'O(', 'REDONDEAR.MAS(', 'REDONDEAR(', 'MAX(', 'MIN(']

export function TokenPicker({
  variables,
  onInsert
}: {
  variables: Array<{ token: string; label: string }>
  onInsert: (t: string) => void
}) {
  return (
    <fieldset className="fx-group">
      <legend>Insertar en la fórmula</legend>
      <div className="fx-tokens" role="group" aria-label="Datos de la fila">
        {variables.map((v) => (
          <button key={v.token} type="button" className="fx-token" onClick={() => onInsert(v.token)} title={v.token}>
            {v.label}
          </button>
        ))}
      </div>
      <div className="fx-tokens" role="group" aria-label="Operadores y funciones">
        {OPERADORES.map((op) => (
          <button key={op} type="button" className="fx-token fx-op" onClick={() => onInsert(op)}>
            <code className="fx-code">{op}</code>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function FormulaInput({
  value,
  onChange,
  validation,
  placeholder
}: {
  value: string
  onChange: (v: string) => void
  validation: { valid: boolean; error?: string }
  placeholder: string
}) {
  return (
    <label className="ct-full">
      Fórmula
      <input
        className={`fx-input${validation.valid ? '' : ' is-invalid'}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-invalid={!validation.valid}
        aria-describedby="fx-validation"
        spellCheck={false}
      />
      <span id="fx-validation" className={`pf-level ${validation.valid ? 'is-success' : 'is-danger'}`}>
        {validation.valid ? 'La fórmula es válida' : validation.error || 'La fórmula tiene un error'}
      </span>
    </label>
  )
}

export function SimulationTable({
  columns,
  rows,
  resultLabel
}: {
  columns: string[]
  rows: Array<{ id: string | number; nombre: string; valores: string[]; resultado: string }>
  resultLabel: string
}) {
  return (
    <section className="fx-group" aria-label="Prueba con productos de la matriz">
      <h3 className="ct-group-title">Prueba con productos de la matriz</h3>
      {rows.length === 0 ? (
        <p className="us-help">La matriz no tiene productos para probar la fórmula.</p>
      ) : (
        <div className="table-wrap">
          <table className="mp-table fx-sim">
            <thead>
              <tr>
                <th scope="col">Producto</th>
                {columns.map((c) => (
                  <th key={c} scope="col" className="num-col">
                    {c}
                  </th>
                ))}
                <th scope="col" className="num-col fx-result">
                  {resultLabel}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.nombre}</td>
                  {r.valores.map((v, i) => (
                    <td key={i} className="num-col">
                      {v}
                    </td>
                  ))}
                  <td className="num-col fx-result">{r.resultado}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
