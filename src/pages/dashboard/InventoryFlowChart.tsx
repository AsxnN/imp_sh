import { useMemo, useState } from 'react'

export interface FlowBucket {
  key: string
  /** Etiqueta corta del eje (ej. "18 nov", "Sem. 12 nov") */
  label: string
  /** Etiqueta larga para el tooltip */
  longLabel: string
  entradas: number
  salidas: number
}

interface Props {
  days: FlowBucket[]
  weeks: FlowBucket[]
  loading?: boolean
  onOpenMovements?: () => void
}

const fmt = (n: number) => n.toLocaleString('es-PE', { maximumFractionDigits: 0 })

/** Escala "agradable" para el eje Y (1, 2, 5 × 10^n). */
function niceMax(value: number) {
  if (value <= 0) return 10
  const exp = Math.pow(10, Math.floor(Math.log10(value)))
  const f = value / exp
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10
  return nice * exp
}

export function InventoryFlowChart({ days, weeks, loading, onOpenMovements }: Props) {
  const [period, setPeriod] = useState<'7d' | '4w'>('7d')
  const [hover, setHover] = useState<number | null>(null)
  const data = period === '7d' ? days : weeks

  const totals = useMemo(
    () => data.reduce((acc, d) => ({ in: acc.in + d.entradas, out: acc.out + d.salidas }), { in: 0, out: 0 }),
    [data],
  )
  const max = niceMax(Math.max(0, ...data.map((d) => Math.max(d.entradas, d.salidas))))
  const isEmpty = !loading && totals.in === 0 && totals.out === 0

  // Geometría SVG
  const W = 640
  const H = 220
  const pad = { top: 12, right: 8, bottom: 28, left: 48 }
  const cw = W - pad.left - pad.right
  const ch = H - pad.top - pad.bottom
  const slot = data.length ? cw / data.length : cw
  const barW = Math.min(22, (slot - 14) / 2)
  const y = (v: number) => pad.top + ch - (v / max) * ch
  const ticks = [0, max / 2, max]

  const barPath = (x: number, v: number) => {
    const h = Math.max(0, (v / max) * ch)
    if (h < 1) return ''
    const r = Math.min(4, h, barW / 2)
    const top = pad.top + ch - h
    const base = pad.top + ch
    return `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${base} Z`
  }

  const hovered = hover !== null ? data[hover] : null

  return (
    <section className="dash-panel dash-flow" aria-labelledby="dash-flow-title">
      <header className="dash-panel-head">
        <div>
          <h2 id="dash-flow-title" className="dash-panel-title">Entradas y salidas</h2>
          <p className="dash-panel-sub">Unidades registradas en el kardex</p>
        </div>
        <div className="dash-segmented" role="group" aria-label="Periodo">
          <button type="button" aria-pressed={period === '7d'} onClick={() => setPeriod('7d')}>
            7 días
          </button>
          <button type="button" aria-pressed={period === '4w'} onClick={() => setPeriod('4w')}>
            4 semanas
          </button>
        </div>
      </header>

      <div className="dash-flow-legend">
        <span className="dash-legend-item">
          <span className="dash-swatch dash-swatch-in" aria-hidden="true" />
          Entradas <strong>{loading ? '…' : fmt(totals.in)}</strong>
        </span>
        <span className="dash-legend-item">
          <span className="dash-swatch dash-swatch-out" aria-hidden="true" />
          Salidas <strong>{loading ? '…' : fmt(totals.out)}</strong>
        </span>
      </div>

      {isEmpty ? (
        <div className="dash-empty">
          <p>No hubo entradas ni salidas en este periodo.</p>
          {onOpenMovements && (
            <button type="button" className="dash-link" onClick={onOpenMovements}>
              Ver historial de movimientos
            </button>
          )}
        </div>
      ) : (
        <div className="dash-flow-plot" onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Entradas ${fmt(totals.in)} y salidas ${fmt(totals.out)} unidades`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} className={t === 0 ? 'dash-axis' : 'dash-grid'} />
                <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" className="dash-tick">
                  {fmt(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const x0 = pad.left + i * slot + (slot - (barW * 2 + 2)) / 2
              return (
                <g key={d.key}>
                  {hover === i && <rect x={pad.left + i * slot} y={pad.top} width={slot} height={ch} className="dash-hover-band" />}
                  <path d={barPath(x0, d.entradas)} className="dash-bar-in" />
                  <path d={barPath(x0 + barW + 2, d.salidas)} className="dash-bar-out" />
                  <text x={pad.left + i * slot + slot / 2} y={H - 8} textAnchor="middle" className="dash-tick">
                    {d.label}
                  </text>
                  <rect
                    x={pad.left + i * slot}
                    y={pad.top}
                    width={slot}
                    height={ch}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                  />
                </g>
              )
            })}
          </svg>
          {hovered && hover !== null && (
            <div
              className="dash-tooltip"
              style={{ left: `${((pad.left + hover * slot + slot / 2) / W) * 100}%` }}
              role="status"
            >
              <strong>{hovered.longLabel}</strong>
              <span>
                <span className="dash-swatch dash-swatch-in" aria-hidden="true" /> Entradas {fmt(hovered.entradas)}
              </span>
              <span>
                <span className="dash-swatch dash-swatch-out" aria-hidden="true" /> Salidas {fmt(hovered.salidas)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Vista de tabla para lectores de pantalla */}
      <table className="visually-hidden">
        <caption>Entradas y salidas por periodo</caption>
        <thead>
          <tr>
            <th scope="col">Periodo</th>
            <th scope="col">Entradas</th>
            <th scope="col">Salidas</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.key}>
              <th scope="row">{d.longLabel}</th>
              <td>{d.entradas}</td>
              <td>{d.salidas}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
