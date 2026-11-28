import type { MovementsSummary } from './types'

interface MovementsKpiStripProps {
  summary: MovementsSummary
  activeWarehouseName?: string
  /** Cuántos movimientos recientes se usaron para calcular los indicadores */
  sampleSize: number
}

const num = (n: number) => n.toLocaleString('es-PE')

export function MovementsKpiStrip({ summary, activeWarehouseName, sampleSize }: MovementsKpiStripProps) {
  const muestra = sampleSize > 0 ? `En los últimos ${num(sampleSize)} movimientos` : 'Aún no hay movimientos'
  return (
    <dl className="kpi-strip" aria-label="Indicadores de movimientos">
      <div className="kpi">
        <dt className="kpi-label">Paletas para mover</dt>
        <dd className="kpi-value">{num(summary.totalPaletas)}</dd>
        <dd className="kpi-context">Activas en {activeWarehouseName ?? 'este almacén'}</dd>
      </div>
      <div className="kpi">
        <dt className="kpi-label">Envíos a sedes</dt>
        <dd className="kpi-value">{num(summary.totalEnvios)}</dd>
        <dd className="kpi-context">
          {muestra}
          {summary.totalTransferencias > 0 ? `, más ${num(summary.totalTransferencias)} traslados entre almacenes` : ''}
        </dd>
      </div>
      <div className="kpi">
        <dt className="kpi-label">Salidas de la empresa</dt>
        <dd className="kpi-value">{num(summary.totalSalidas)}</dd>
        <dd className="kpi-context">{muestra}: ventas, entregas, mermas y devoluciones</dd>
      </div>
      <div className="kpi">
        <dt className="kpi-label">Unidades que salieron</dt>
        <dd className="kpi-value">{num(summary.totalUnidadesMovidas)}</dd>
        <dd className="kpi-context">Entre envíos a sedes y salidas de la empresa</dd>
      </div>
    </dl>
  )
}
