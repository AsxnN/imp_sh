import type { Warehouse } from './types'

export type { Warehouse }

type Props = {
  warehouses: Warehouse[]
  selectedWarehouseId: number | null
  onSelectWarehouse: (warehouseId: number) => void
}

const TIPO_LABEL: Record<Warehouse['tipo'], string> = {
  PRINCIPAL: 'Almacén principal',
  TIENDA: 'Punto de venta',
  MERMA: 'Zona de merma'
}

/** Con pocos almacenes se eligen con botones; con más, con una lista agrupada por tipo. */
const MAX_BOTONES = 5

export function WarehouseSelectorBar({ warehouses, selectedWarehouseId, onSelectWarehouse }: Props) {
  const selected = warehouses.find((w) => w.id_almacen === selectedWarehouseId) ?? warehouses[0] ?? null
  const ordenados = [...warehouses].sort(
    (a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre, 'es')
  )

  return (
    <section className="inv-site" aria-label="Almacén">
      {warehouses.length <= MAX_BOTONES ? (
        <div className="inv-site-options" role="radiogroup" aria-label="Elegir almacén">
          {ordenados.map((w) => {
            const isSel = w.id_almacen === selected?.id_almacen
            return (
              <button
                key={w.id_almacen}
                type="button"
                role="radio"
                aria-checked={isSel}
                className={`inv-site-option${isSel ? ' is-selected' : ''}${w.activo ? '' : ' is-inactive'}`}
                onClick={() => onSelectWarehouse(w.id_almacen)}
              >
                <span className="inv-site-name">{w.nombre}</span>
                <span className="inv-site-meta">
                  {TIPO_LABEL[w.tipo] ?? w.tipo}
                  {w.prefijo_rfid ? `, tags ${w.prefijo_rfid}` : ''}
                  {!w.activo && ', inactivo'}
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <label className="inv-site-select">
          Almacén
          <select
            className="mp-select"
            value={selected?.id_almacen ?? ''}
            onChange={(e) => onSelectWarehouse(Number(e.target.value))}
          >
            {(['PRINCIPAL', 'TIENDA', 'MERMA'] as const).map((tipo) => {
              const grupo = ordenados.filter((w) => w.tipo === tipo)
              if (grupo.length === 0) return null
              return (
                <optgroup key={tipo} label={TIPO_LABEL[tipo]}>
                  {grupo.map((w) => (
                    <option key={w.id_almacen} value={w.id_almacen}>
                      {w.nombre}
                      {w.prefijo_rfid ? ` (${w.prefijo_rfid})` : ''}
                      {!w.activo ? ', inactivo' : ''}
                    </option>
                  ))}
                </optgroup>
              )
            })}
          </select>
        </label>
      )}

      {selected && !selected.activo && (
        <p className="inv-site-warning" role="status">
          Este almacén está inactivo. Se puede reactivar desde la pestaña Configuración.
        </p>
      )}
    </section>
  )
}
