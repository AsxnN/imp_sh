export interface WarehouseOccupancyItem {
  id_almacen: number
  nombre: string
  prefijo: string
  /** Posiciones de rack activas (capacidad en paletas) */
  posicionesRack: number
  paletasEnRack: number
  paletasEnCampo: number
}

interface Props {
  warehouses: WarehouseOccupancyItem[]
  loading?: boolean
  onSelectWarehouse?: (idAlmacen: number) => void
}

export function WarehouseCapacityChart({ warehouses, loading, onSelectWarehouse }: Props) {
  return (
    <section className="dash-panel" aria-labelledby="dash-occ-title">
      <header className="dash-panel-head">
        <div>
          <h2 id="dash-occ-title" className="dash-panel-title">Ocupación de racks</h2>
          <p className="dash-panel-sub">Paletas activas por almacén</p>
        </div>
      </header>

      {loading ? (
        <p className="dash-panel-sub">Cargando almacenes…</p>
      ) : warehouses.length === 0 ? (
        <div className="dash-empty">
          <p>No hay almacenes activos.</p>
        </div>
      ) : (
        <ul className="dash-occ-list">
          {warehouses.map((w) => {
            const pct = w.posicionesRack > 0 ? Math.round((w.paletasEnRack / w.posicionesRack) * 100) : 0
            const libres = Math.max(0, w.posicionesRack - w.paletasEnRack)
            const overflow = w.paletasEnCampo > libres
            return (
              <li key={w.id_almacen}>
                <button
                  type="button"
                  className="dash-occ-row"
                  onClick={() => onSelectWarehouse?.(w.id_almacen)}
                >
                  <span className="dash-occ-head">
                    <span className="dash-occ-name">{w.nombre}</span>
                    <span className="dash-occ-pct">
                      {w.posicionesRack > 0 ? `${pct} %` : 'Sin racks'}
                    </span>
                  </span>
                  <span
                    className="dash-occ-track"
                    role="img"
                    aria-label={`${w.paletasEnRack} de ${w.posicionesRack} posiciones ocupadas`}
                  >
                    <span className="dash-occ-fill" style={{ width: `${Math.min(100, pct)}%` }} />
                  </span>
                  <span className="dash-occ-meta">
                    <span>
                      {w.paletasEnRack} de {w.posicionesRack} posiciones, {libres} libres
                    </span>
                    {w.paletasEnCampo > 0 && (
                      <span className={overflow ? 'dash-occ-warn' : undefined}>
                        {w.paletasEnCampo} en zona de campo
                        {overflow ? ', no caben todas' : ''}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
