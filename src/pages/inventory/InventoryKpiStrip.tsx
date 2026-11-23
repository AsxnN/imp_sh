import { formatoNumero } from '../products/empaque'

export type InventorySummary = {
  totalUnidades: number
  productosConStock: number
  paletasCompletas: number
  puchos: number
  cajasCerradas: number
  cajasAbiertas: number
  productosPorCaja: number
  equipos: number
  volumenM3: number | null
  capacidadM3: number | null
  productosSinMedidas: number
}

type Props = {
  summary: InventorySummary
}

const plural = (n: number, uno: string, varios: string) => `${formatoNumero(n)} ${n === 1 ? uno : varios}`

/** Indicadores del almacén, calculados de la misma fuente que la tabla de existencias. */
export function InventoryKpiStrip({ summary: s }: Props) {
  const pct = s.volumenM3 !== null && s.capacidadM3 ? (s.volumenM3 / s.capacidadM3) * 100 : null
  const tone = pct === null ? '' : pct >= 90 ? ' is-danger' : pct >= 75 ? ' is-warning' : ''
  const sueltos: string[] = []
  if (s.cajasAbiertas > 0) sueltos.push(plural(s.cajasAbiertas, 'abierta', 'abiertas'))
  if (s.equipos > 0) sueltos.push(plural(s.equipos, 'equipo por serie', 'equipos por serie'))

  return (
    <dl className="kpi-strip" aria-label="Indicadores del almacén">
      <div className="kpi">
        <dt className="kpi-label">Unidades en stock</dt>
        <dd className="kpi-value">{formatoNumero(s.totalUnidades)}</dd>
        <dd className="kpi-context">{plural(s.productosConStock, 'producto con existencias', 'productos con existencias')}</dd>
      </div>

      <div className="kpi">
        <dt className="kpi-label">Paletas con tag</dt>
        <dd className="kpi-value">{formatoNumero(s.paletasCompletas + s.puchos)}</dd>
        <dd className="kpi-context">
          {plural(s.paletasCompletas, 'completa', 'completas')} y {plural(s.puchos, 'pucho', 'puchos')}
        </dd>
      </div>

      <div className="kpi">
        <dt className="kpi-label">Cajas cerradas sin paletizar</dt>
        <dd className="kpi-value">{formatoNumero(s.cajasCerradas)}</dd>
        <dd className="kpi-context">{sueltos.length > 0 ? `Además, ${sueltos.join(' y ')}` : 'Ninguna caja abierta'}</dd>
      </div>

      <div className="kpi">
        <dt className="kpi-label">Ocupación del almacén</dt>
        <dd className="kpi-value">
          {pct !== null ? `${pct.toLocaleString('es-PE', { maximumFractionDigits: 1 })} %` : 'Sin dato'}
        </dd>
        {pct !== null && (
          <dd className="kpi-meter" aria-hidden="true">
            <span className={`kpi-meter-fill${tone}`} style={{ width: `${Math.min(100, pct)}%` }} />
          </dd>
        )}
        <dd className="kpi-context">
          {s.volumenM3 === null
            ? 'Faltan medidas de empaque para calcularla'
            : s.capacidadM3
              ? `${s.volumenM3.toLocaleString('es-PE', { maximumFractionDigits: 2 })} de ${formatoNumero(s.capacidadM3)} m³`
              : 'El almacén no tiene capacidad registrada'}
          {s.productosSinMedidas > 0 && s.volumenM3 !== null && `, ${plural(s.productosSinMedidas, 'producto', 'productos')} sin medidas`}
        </dd>
      </div>
    </dl>
  )
}
