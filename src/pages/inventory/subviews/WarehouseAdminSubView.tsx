import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import type { Warehouse } from '../types'

type Props = {
  warehouses: Warehouse[]
  onNewWarehouse: () => void
  onEditWarehouse: (wh: Warehouse) => void
  onToggleWarehouseActive: (wh: Warehouse) => void
  onDeleteWarehouse: (wh: Warehouse) => void
}

type Tipo = Warehouse['tipo']

const TIPO_LABEL: Record<Tipo, string> = {
  PRINCIPAL: 'Almacén principal',
  TIENDA: 'Punto de venta',
  MERMA: 'Zona de merma'
}

type Uso = { paletas: number; posiciones: number }

export function WarehouseAdminSubView({
  warehouses,
  onNewWarehouse,
  onEditWarehouse,
  onToggleWarehouseActive,
  onDeleteWarehouse
}: Props) {
  const [search, setSearch] = useState('')
  const [tipoFilter, setTipoFilter] = useState<'ALL' | Tipo>('ALL')
  const [uso, setUso] = useState<Map<number, Uso> | null>(null)
  const [deleting, setDeleting] = useState<Warehouse | null>(null)

  // Uso de cada almacén: paletas activas y posiciones de rack configuradas (solo lectura)
  useEffect(() => {
    let active = true
    void Promise.all([
      supabase.from('etiqueta_rfid').select('id_almacen_actual').eq('estado', 'ACTIVA'),
      supabase.from('celda_rack').select('id_almacen').eq('tipo_ubicacion', 'RACK')
    ]).then(([pal, cel]) => {
      if (!active) return
      const m = new Map<number, Uso>()
      const get = (id: number) => m.get(id) ?? { paletas: 0, posiciones: 0 }
      for (const p of (pal.data ?? []) as { id_almacen_actual: number | null }[]) {
        if (p.id_almacen_actual == null) continue
        const u = get(Number(p.id_almacen_actual))
        m.set(Number(p.id_almacen_actual), { ...u, paletas: u.paletas + 1 })
      }
      for (const c of (cel.data ?? []) as { id_almacen: number }[]) {
        const u = get(Number(c.id_almacen))
        m.set(Number(c.id_almacen), { ...u, posiciones: u.posiciones + 1 })
      }
      setUso(m)
    })
    return () => {
      active = false
    }
  }, [warehouses])

  const counts = useMemo(() => {
    const c = { ALL: warehouses.length, PRINCIPAL: 0, TIENDA: 0, MERMA: 0 }
    for (const w of warehouses) c[w.tipo] += 1
    return c
  }, [warehouses])

  const visibles = useMemo(() => {
    const q = search.trim().toLowerCase()
    return warehouses
      .filter((w) => tipoFilter === 'ALL' || w.tipo === tipoFilter)
      .filter((w) => !q || w.nombre.toLowerCase().includes(q) || (w.prefijo_rfid ?? '').toLowerCase().includes(q))
      .sort((a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre, 'es'))
  }, [warehouses, search, tipoFilter])

  const tiposPresentes = (['PRINCIPAL', 'TIENDA', 'MERMA'] as const).filter((t) => counts[t] > 0)
  const deletingUso = deleting ? uso?.get(deleting.id_almacen) : undefined

  return (
    <section className="wa-view" aria-labelledby="wa-title">
      <header className="loc-panel-head">
        <div>
          <h2 id="wa-title" className="loc-panel-title">
            Almacenes
            <span className="tab-count">{warehouses.length}</span>
          </h2>
          <p className="loc-panel-sub">
            Cada almacén tiene su propio prefijo de tags: las paletas que ingresan allí se etiquetan con él.
          </p>
        </div>
        <button className="button" type="button" onClick={onNewWarehouse}>
          Registrar almacén
        </button>
      </header>

      {warehouses.length > 3 && (
        <div className="mp-toolbar">
          <input
            type="search"
            className="mp-search"
            placeholder="Buscar por nombre o prefijo"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar almacén"
          />
          {tiposPresentes.length > 1 && (
            <div className="mp-segmented" role="group" aria-label="Tipo de almacén">
              <button type="button" aria-pressed={tipoFilter === 'ALL'} onClick={() => setTipoFilter('ALL')}>
                Todos <span>{counts.ALL}</span>
              </button>
              {tiposPresentes.map((t) => (
                <button key={t} type="button" aria-pressed={tipoFilter === t} onClick={() => setTipoFilter(t)}>
                  {TIPO_LABEL[t]} <span>{counts[t]}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {visibles.length === 0 ? (
        <p className="pf-empty">Ningún almacén coincide con la búsqueda.</p>
      ) : (
        <ul className="mc-list wa-list">
          {visibles.map((w) => {
            const u = uso?.get(w.id_almacen)
            return (
              <li key={w.id_almacen} className={`wa-row${w.activo ? '' : ' is-inactive'}`}>
                <div className="mc-row-body">
                  <span className="mc-row-name">
                    {w.nombre}
                    {!w.activo && <span className="mc-tag">Inactivo</span>}
                  </span>
                  <span className="mc-row-desc">
                    {TIPO_LABEL[w.tipo] ?? w.tipo}
                    {w.prefijo_rfid ? (
                      <>
                        , tags <span className="sku-badge">{w.prefijo_rfid}00001</span>
                      </>
                    ) : (
                      ', sin prefijo de tags'
                    )}
                  </span>
                </div>

                <div className="ms-metric">
                  <span className="ms-metric-label">Paletas activas</span>
                  <span className="ms-metric-value">{u ? u.paletas : uso ? 0 : '…'}</span>
                </div>
                <div className="ms-metric">
                  <span className="ms-metric-label">Posiciones de rack</span>
                  <span className={`ms-metric-value${u?.posiciones || !uso ? '' : ' is-empty'}`}>
                    {u?.posiciones ? u.posiciones : uso ? 'Sin racks' : '…'}
                  </span>
                </div>
                <div className="ms-metric">
                  <span className="ms-metric-label">Capacidad</span>
                  <span className={`ms-metric-value${w.capacidad_m3 ? '' : ' is-empty'}`}>
                    {w.capacidad_m3 ? `${Number(w.capacidad_m3).toLocaleString('es-PE')} m³` : 'Sin definir'}
                  </span>
                </div>

                <div className="mc-row-actions">
                  <button className="btn-detail" type="button" onClick={() => onEditWarehouse(w)}>
                    Editar
                  </button>
                  <button className="btn-detail" type="button" onClick={() => onToggleWarehouseActive(w)}>
                    {w.activo ? 'Desactivar' : 'Activar'}
                  </button>
                  <button className="btn-detail-danger" type="button" onClick={() => setDeleting(w)}>
                    Eliminar
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {deleting && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="wa-delete-title">
          <div className="modal-window confirm-dialog">
            <h2 id="wa-delete-title" className="confirm-title">
              ¿Eliminar {deleting.nombre}?
            </h2>
            {deletingUso && deletingUso.paletas > 0 ? (
              <p className="confirm-text">
                Tiene {deletingUso.paletas} {deletingUso.paletas === 1 ? 'paleta activa' : 'paletas activas'}, así que no se
                podrá eliminar. Desactívalo para que deje de usarse y conserve su historial.
              </p>
            ) : (
              <ul className="confirm-list">
                <li>Si nunca tuvo existencias ni movimientos, se borra. No se puede deshacer.</li>
                <li>Si tiene historial, el sistema no lo permitirá; en ese caso desactívalo.</li>
              </ul>
            )}
            <div className="confirm-actions">
              <button type="button" className="button secondary" onClick={() => setDeleting(null)}>
                Cancelar
              </button>
              {deletingUso && deletingUso.paletas > 0 ? (
                deleting.activo && (
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      onToggleWarehouseActive(deleting)
                      setDeleting(null)
                    }}
                  >
                    Desactivar almacén
                  </button>
                )
              ) : (
                <button
                  type="button"
                  className="button danger"
                  onClick={() => {
                    onDeleteWarehouse(deleting)
                    setDeleting(null)
                  }}
                >
                  Eliminar almacén
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
