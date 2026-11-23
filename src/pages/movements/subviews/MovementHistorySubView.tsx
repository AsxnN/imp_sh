import { useMemo, useState } from 'react'
import { CLASE_INFO, TIPO_DETALLE, claseMovimiento, fechaHora, type ClaseMovimiento } from '../clasificacion'
import type { MovementLog } from '../types'

interface MovementHistorySubViewProps {
  movements: MovementLog[]
  onInspectMovement: (movement: MovementLog) => void
}

type Filtro = 'ALL' | 'INGRESO' | 'TRASLADO' | 'SALIDA' | 'AJUSTE'

const FILTROS: { id: Filtro; label: string; clases: ClaseMovimiento[] }[] = [
  { id: 'ALL', label: 'Todos', clases: [] },
  { id: 'INGRESO', label: 'Ingresos', clases: ['INGRESO'] },
  { id: 'TRASLADO', label: 'Traslados', clases: ['TRASLADO_SALE', 'TRASLADO_ENTRA'] },
  { id: 'SALIDA', label: 'Salidas', clases: ['SALIDA'] },
  { id: 'AJUSTE', label: 'Ajustes', clases: ['AJUSTE'] }
]

const num = (n: number) => n.toLocaleString('es-PE')

export function MovementHistorySubView({ movements, onInspectMovement }: MovementHistorySubViewProps) {
  const [filtro, setFiltro] = useState<Filtro>('ALL')
  const [search, setSearch] = useState('')

  const conClase = useMemo(() => movements.map((m) => ({ m, clase: claseMovimiento(m) })), [movements])

  const counts = useMemo(() => {
    const c: Record<Filtro, number> = { ALL: conClase.length, INGRESO: 0, TRASLADO: 0, SALIDA: 0, AJUSTE: 0 }
    for (const { clase } of conClase) {
      const f = FILTROS.find((x) => x.clases.includes(clase))
      if (f) c[f.id] += 1
    }
    return c
  }, [conClase])

  const visibles = useMemo(() => {
    const q = search.toLowerCase().trim()
    const clases = FILTROS.find((f) => f.id === filtro)?.clases ?? []
    return conClase.filter(
      ({ m, clase }) =>
        (filtro === 'ALL' || clases.includes(clase)) &&
        (!q ||
          m.producto?.sku?.toLowerCase().includes(q) ||
          m.producto?.nombre?.toLowerCase().includes(q) ||
          m.etiqueta_rfid?.uid_tag?.toLowerCase().includes(q) ||
          m.motivo?.toLowerCase().includes(q) ||
          m.destino?.nombre?.toLowerCase().includes(q))
    )
  }, [conClase, filtro, search])

  const filtros = FILTROS.filter((f) => f.id === 'ALL' || counts[f.id] > 0)
  const hayFiltros = search.trim() !== '' || filtro !== 'ALL'

  if (movements.length === 0) {
    return (
      <div className="mp-state mp-state-empty">
        <p>Aún no hay movimientos en el kardex.</p>
      </div>
    )
  }

  return (
    <section className="inv-stock" aria-label="Historial de movimientos">
      <div className="mp-toolbar">
        <input
          type="search"
          className="mp-search"
          placeholder="Buscar por SKU, producto, tag, almacén o motivo"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Buscar movimiento"
        />
        <div className="mp-segmented" role="group" aria-label="Tipo de movimiento">
          {filtros.map((f) => (
            <button key={f.id} type="button" aria-pressed={filtro === f.id} onClick={() => setFiltro(f.id)}>
              {f.label} <span>{counts[f.id]}</span>
            </button>
          ))}
        </div>
        {hayFiltros && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setSearch('')
              setFiltro('ALL')
            }}
          >
            Quitar filtros
          </button>
        )}
      </div>

      {visibles.length === 0 ? (
        <p className="pf-empty">Ningún movimiento coincide con la búsqueda.</p>
      ) : (
        <>
          <p className="mp-count">
            {visibles.length === movements.length
              ? `Los ${num(movements.length)} movimientos más recientes de todos los almacenes`
              : `${num(visibles.length)} de ${num(movements.length)} movimientos`}
          </p>
          <div className="table-wrap">
            <table className="mp-table">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Movimiento</th>
                  <th scope="col">Producto</th>
                  <th scope="col" className="num-col">
                    Unidades
                  </th>
                  <th scope="col">Almacén</th>
                  <th scope="col">
                    <span className="visually-hidden">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibles.map(({ m, clase }) => {
                  const info = CLASE_INFO[clase]
                  return (
                    <tr key={m.id_movimiento}>
                      <td className="mv-date">{fechaHora(m.fecha_hora)}</td>
                      <td>
                        <span className={`pf-level ${info.tone}`}>{info.label}</span>
                        <span className="mp-sub">
                          {TIPO_DETALLE[m.tipo] ?? m.tipo}
                          {m.etiqueta_rfid?.uid_tag ? `, ${m.etiqueta_rfid.uid_tag}` : ''}
                        </span>
                      </td>
                      <td>
                        <span className="mp-main inv-name">{m.producto?.nombre ?? 'Producto'}</span>
                        <span className="mp-sub">{m.producto?.sku}</span>
                      </td>
                      <td className="num-col">
                        <span className={`inv-stock-value mv-qty ${info.tone}`}>
                          {info.signo}
                          {num(Number(m.cantidad_afectada) || 0)}
                        </span>
                      </td>
                      <td>
                        {clase === 'SALIDA'
                          ? 'Fuera de la empresa'
                          : clase === 'TRASLADO_SALE'
                            ? `Hacia ${m.destino?.nombre ?? 'otro almacén'}`
                            : m.destino?.nombre ?? 'Sin dato'}
                      </td>
                      <td className="inv-actions">
                        <button type="button" className="btn-detail" onClick={() => onInspectMovement(m)}>
                          Ver detalle
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
