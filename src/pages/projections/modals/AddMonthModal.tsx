import { useMemo, useState } from 'react'
import { useEscape } from '../../../lib/useEscape'

/** Códigos de mes usados en toda la proyección (mismos que genera la carga de Excel). */
export const MESES: { codigo: string; nombre: string }[] = [
  { codigo: 'ENE', nombre: 'Enero' },
  { codigo: 'FEB', nombre: 'Febrero' },
  { codigo: 'MAR', nombre: 'Marzo' },
  { codigo: 'ABR', nombre: 'Abril' },
  { codigo: 'MAY', nombre: 'Mayo' },
  { codigo: 'JUN', nombre: 'Junio' },
  { codigo: 'JUL', nombre: 'Julio' },
  { codigo: 'AGO', nombre: 'Agosto' },
  { codigo: 'SET', nombre: 'Setiembre' },
  { codigo: 'OCT', nombre: 'Octubre' },
  { codigo: 'NOV', nombre: 'Noviembre' },
  { codigo: 'DIC', nombre: 'Diciembre' }
]

const indice = (codigo: string) => {
  const c = codigo === 'SEP' ? 'SET' : codigo
  return MESES.findIndex((m) => m.codigo === c)
}

/**
 * Ordena los meses de forma cronológica continuando desde el primer mes ya existente
 * (ej. SET, OCT, NOV, DIC, ENE, FEB…), igual que un reporte de salidas de 12 meses.
 */
export function ordenarMeses(meses: string[], inicio?: string): string[] {
  const base = inicio ? indice(inicio) : -1
  const desde = base >= 0 ? base : new Date().getMonth()
  return [...new Set(meses)].sort((a, b) => ((indice(a) - desde + 12) % 12) - ((indice(b) - desde + 12) % 12))
}

interface AddMonthModalProps {
  isOpen: boolean
  onClose: () => void
  /** Meses que ya tiene la proyección de esta orden */
  existingMonths: string[]
  isAdding: boolean
  onAdd: (months: string[]) => Promise<void> | void
}

export function AddMonthModal(props: AddMonthModalProps) {
  if (!props.isOpen) return null
  return <AddMonthForm {...props} />
}

function AddMonthForm({ onClose, existingMonths, isAdding, onAdd }: AddMonthModalProps) {
  const [seleccion, setSeleccion] = useState<string[]>([])
  useEscape(() => !isAdding && onClose())

  const existentes = useMemo(() => new Set(existingMonths.map((m) => (m === 'SEP' ? 'SET' : m))), [existingMonths])
  const referencia = existingMonths[0]

  // Los N meses anteriores al mes actual (los últimos cerrados)
  const ultimosMeses = (n: number) => {
    const actual = new Date().getMonth()
    return Array.from({ length: n }, (_, i) => MESES[(actual - n + i + 12) % 12].codigo)
  }

  // Siguiente mes después del último existente
  const siguiente = useMemo(() => {
    if (existingMonths.length === 0) return null
    const idx = indice(existingMonths[existingMonths.length - 1])
    if (idx < 0) return null
    const cod = MESES[(idx + 1) % 12].codigo
    return existentes.has(cod) ? null : cod
  }, [existingMonths, existentes])

  const toggle = (codigo: string) => {
    if (existentes.has(codigo)) return
    setSeleccion((prev) => (prev.includes(codigo) ? prev.filter((m) => m !== codigo) : [...prev, codigo]))
  }
  const aplicarAtajo = (codigos: string[]) => setSeleccion(codigos.filter((c) => !existentes.has(c)))
  const resultado = ordenarMeses([...existingMonths, ...seleccion], referencia ?? ordenarMeses(seleccion)[0])

  return (
    <div className="modal-overlay" onClick={() => !isAdding && onClose()}>
      <div
        className="modal-window pf-window loc-modal am-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-month-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="add-month-title" className="pf-title">
              Agregar meses de consumo
            </h2>
            <p className="loc-modal-sub">Cada mes es una columna nueva de la matriz, en orden cronológico.</p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose} disabled={isAdding}>
            Cerrar
          </button>
        </header>

        <div className="mc-form pf-section">
          <div className="pb-actions" role="group" aria-label="Elegir rápido">
            {siguiente && (
              <button type="button" className="btn-detail" onClick={() => aplicarAtajo([siguiente])}>
                El siguiente ({siguiente})
              </button>
            )}
            {[3, 6, 12].map((n) => (
              <button key={n} type="button" className="btn-detail" onClick={() => aplicarAtajo(ultimosMeses(n))}>
                Últimos {n}
              </button>
            ))}
            {seleccion.length > 0 && (
              <button type="button" className="btn-detail" onClick={() => setSeleccion([])}>
                Quitar selección
              </button>
            )}
          </div>

          <div className="month-grid" role="group" aria-label="Meses">
            {MESES.map((m) => {
              const yaEsta = existentes.has(m.codigo)
              const marcado = seleccion.includes(m.codigo)
              return (
                <button
                  key={m.codigo}
                  type="button"
                  className={`month-cell ${marcado ? 'selected' : ''}`}
                  onClick={() => toggle(m.codigo)}
                  disabled={yaEsta}
                  aria-pressed={marcado}
                >
                  <span className="month-cell-code">{m.codigo}</span>
                  <span className="month-cell-name">{yaEsta ? 'Ya está' : m.nombre}</span>
                </button>
              )
            })}
          </div>

          <dl className="st-result">
            <div>
              <dt>Columnas de la matriz{seleccion.length > 0 ? ` (+${seleccion.length})` : ''}</dt>
              <dd className="am-months">{resultado.length > 0 ? resultado.join(', ') : 'Aún no hay meses'}</dd>
            </div>
          </dl>
          <p className="us-help">
            Los meses nuevos empiezan en 0 para todos los productos. Luego escribe los consumos o cárgalos desde el Excel
            de salidas.
          </p>

          <div className="mc-form-actions">
            <button type="button" className="button secondary" onClick={onClose} disabled={isAdding}>
              Cancelar
            </button>
            <button
              type="button"
              className="button"
              disabled={isAdding || seleccion.length === 0}
              onClick={() => void onAdd(seleccion)}
            >
              {isAdding
                ? 'Agregando…'
                : seleccion.length === 0
                  ? 'Elige al menos un mes'
                  : `Agregar ${seleccion.length} ${seleccion.length === 1 ? 'mes' : 'meses'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
