import type { ProjectionTemplate } from '../../../types/projections'

interface ProjectionMonthRangeBarProps {
  activeTemplate: ProjectionTemplate
  activeMonthsInAverage: string[]
  startMonth: string
  endMonth: string
  ignoreZeroMonths: boolean
  isOrderLocked: boolean
  isUpdatingMonthRange: boolean
  onApplyMonthRange: (newStart: string, newEnd: string, newIgnore: boolean) => Promise<void> | void
  onSetQuickMonthPreset: (preset: 'all' | 'quarter' | 'semester') => void
  onOpenAddMonthModal: () => void
}

const PRESETS: Array<[preset: 'quarter' | 'semester' | 'all', label: string, n: number | null]> = [
  ['quarter', 'Últimos 3', 3],
  ['semester', 'Últimos 6', 6],
  ['all', 'Todo el histórico', null]
]

export function ProjectionMonthRangeBar({
  activeTemplate,
  activeMonthsInAverage,
  startMonth,
  endMonth,
  ignoreZeroMonths,
  isOrderLocked,
  isUpdatingMonthRange,
  onApplyMonthRange,
  onSetQuickMonthPreset,
  onOpenAddMonthModal
}: ProjectionMonthRangeBarProps) {
  const meses = activeTemplate?.columnas_meses ?? []
  if (meses.length === 0) return null

  const iIni = meses.indexOf(startMonth)
  const iFin = meses.indexOf(endMonth)
  // Un preajuste está en uso si el rango coincide con los últimos N meses
  const presetActivo = PRESETS.find(([, , n]) =>
    n === null ? iIni === 0 && iFin === meses.length - 1 : iFin === meses.length - 1 && iFin - iIni + 1 === n
  )?.[0]

  const n = activeMonthsInAverage.length

  return (
    <section className="pb-bar" aria-labelledby="pb-range-title">
      <div className="pb-head">
        <div>
          <h2 id="pb-range-title" className="pb-title">
            Meses del promedio
          </h2>
          <p className="mp-sub">El consumo mensual de cada producto se promedia con estos meses.</p>
        </div>
        <span className={`pf-level ${n > 0 ? 'is-brand' : 'is-warning'}`}>
          {n === 0 ? 'Ningún mes en el promedio' : `${n} ${n === 1 ? 'mes' : 'meses'}: ${activeMonthsInAverage.join(', ')}`}
        </span>
        {!isOrderLocked && (
          <button type="button" className="btn-detail" onClick={onOpenAddMonthModal}>
            Agregar meses
          </button>
        )}
      </div>

      <div className="pb-controls">
        <label className="pb-field">
          Desde
          <select
            className="mp-select"
            value={startMonth}
            disabled={isOrderLocked}
            onChange={(e) => void onApplyMonthRange(e.target.value, endMonth, ignoreZeroMonths)}
          >
            {meses.map((m, i) => (
              <option key={`ini-${m}`} value={m} disabled={iFin >= 0 && i > iFin}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label className="pb-field">
          Hasta
          <select
            className="mp-select"
            value={endMonth}
            disabled={isOrderLocked}
            onChange={(e) => void onApplyMonthRange(startMonth, e.target.value, ignoreZeroMonths)}
          >
            {meses.map((m, i) => (
              <option key={`fin-${m}`} value={m} disabled={iIni >= 0 && i < iIni}>
                {m}
              </option>
            ))}
          </select>
        </label>
        {!isOrderLocked && (
          <div className="mp-segmented" role="group" aria-label="Rangos rápidos">
            {PRESETS.map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                aria-pressed={presetActivo === preset}
                onClick={() => onSetQuickMonthPreset(preset)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <label className="mp-check pb-zero">
          <input
            type="checkbox"
            checked={ignoreZeroMonths}
            disabled={isOrderLocked}
            onChange={(e) => void onApplyMonthRange(startMonth, endMonth, e.target.checked)}
          />
          <span>No contar meses en cero</span>
        </label>
        {isUpdatingMonthRange && (
          <span className="pb-status" role="status">
            Recalculando…
          </span>
        )}
      </div>
    </section>
  )
}
