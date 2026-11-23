import { Fragment, useMemo, useState } from 'react'
import { claveAgencia } from '../../services/agenciaService'
import type { DespachoResumen } from '../../services/despachoConstruccionService'
import { num } from './plan'

type Props = {
  despachos: DespachoResumen[]
  loading: boolean
  desde: string
  hasta: string
  maxFecha: string
  onChangeRango: (desde: string, hasta: string) => void
}

const fecha = (iso: string) => {
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

export function HistorialDespachosSubView({ despachos, loading, desde, hasta, maxFecha, onChangeRango }: Props) {
  const [busqueda, setBusqueda] = useState('')
  const [abierto, setAbierto] = useState<number | null>(null)

  const q = claveAgencia(busqueda)
  const filtrados = useMemo(
    () =>
      despachos.filter(
        (d) =>
          !q ||
          claveAgencia(d.codigo).includes(q) ||
          claveAgencia(d.agencia?.nombre ?? '').includes(q) ||
          claveAgencia(d.documento_ref ?? '').includes(q) ||
          d.detalle.some((l) => claveAgencia(`${l.producto?.nombre ?? ''} ${l.producto?.sku ?? ''}`).includes(q))
      ),
    [despachos, q]
  )

  // Totales por agencia en el rango (para saber a dónde va más material)
  const porAgencia = useMemo(() => {
    const m = new Map<string, { nombre: string; despachos: number; unidades: number }>()
    for (const d of filtrados) {
      const k = d.agencia?.nombre ?? 'Sin agencia'
      const cur = m.get(k) ?? { nombre: k, despachos: 0, unidades: 0 }
      cur.despachos += 1
      cur.unidades += d.total_unidades
      m.set(k, cur)
    }
    return [...m.values()].sort((a, b) => b.unidades - a.unidades)
  }, [filtrados])

  return (
    <section className="dc-history">
      <div className="mp-toolbar">
        <input
          type="search"
          className="mp-search"
          placeholder="Buscar por código, agencia, guía o producto"
          aria-label="Buscar despacho"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
        <label className="dc-range">
          Desde
          <input
            type="date"
            className="mp-select"
            value={desde}
            max={hasta}
            onChange={(e) => e.target.value && onChangeRango(e.target.value, hasta)}
          />
        </label>
        <label className="dc-range">
          Hasta
          <input
            type="date"
            className="mp-select"
            value={hasta}
            min={desde}
            max={maxFecha}
            onChange={(e) => e.target.value && onChangeRango(desde, e.target.value)}
          />
        </label>
      </div>

      {loading ? (
        <p className="mp-state">Cargando despachos…</p>
      ) : filtrados.length === 0 ? (
        <p className="mp-state mp-state-empty">
          {despachos.length === 0
            ? 'No hay despachos de construcción en estas fechas.'
            : `Ningún despacho coincide con «${busqueda.trim()}».`}
        </p>
      ) : (
        <>
          {porAgencia.length > 1 && (
            <p className="mp-count">
              {num(filtrados.length)} despachos a {num(porAgencia.length)} agencias. La que más recibió:{' '}
              {porAgencia[0].nombre}, {num(porAgencia[0].unidades)} u en {num(porAgencia[0].despachos)}{' '}
              {porAgencia[0].despachos === 1 ? 'despacho' : 'despachos'}.
            </p>
          )}
          <div className="table-wrap">
            <table className="mp-table">
              <thead>
                <tr>
                  <th scope="col">Despacho</th>
                  <th scope="col">Agencia</th>
                  <th scope="col" className="num-col">
                    Productos
                  </th>
                  <th scope="col" className="num-col">
                    Unidades
                  </th>
                  <th scope="col">Registró</th>
                  <th scope="col">
                    <span className="visually-hidden">Detalle</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((d) => {
                  const open = abierto === d.id_despacho
                  return (
                    <Fragment key={d.id_despacho}>
                      <tr className={open ? 'is-selected' : undefined}>
                        <td>
                          <span className="mp-main">{d.codigo}</span>
                          <span className="mp-sub">
                            {fecha(d.fecha_despacho)}
                            {d.documento_ref ? `, ${d.documento_ref}` : ''}
                          </span>
                        </td>
                        <td>
                          <span className="mp-main">{d.agencia?.nombre ?? '—'}</span>
                          {d.agencia?.direccion && <span className="mp-sub">{d.agencia.direccion}</span>}
                        </td>
                        <td className="num-col">{num(d.total_lineas)}</td>
                        <td className="num-col pk-strong">{num(d.total_unidades)}</td>
                        <td className="ct-muted">{d.usuario?.nombre_completo ?? '—'}</td>
                        <td className="ag-actions">
                          <button
                            type="button"
                            className="btn-detail"
                            aria-expanded={open}
                            onClick={() => setAbierto(open ? null : d.id_despacho)}
                          >
                            {open ? 'Ocultar' : 'Ver productos'}
                          </button>
                        </td>
                      </tr>
                      {open && (
                        <tr className="dc-detail-row">
                          <td colSpan={6}>
                            <ul className="dc-detail">
                              {d.detalle.map((l, i) => (
                                <li key={i}>
                                  <span>
                                    {l.producto?.nombre ?? 'Producto'} <span className="ct-muted">SKU {l.producto?.sku}</span>
                                  </span>
                                  <strong>{num(l.cantidad)} u</strong>
                                </li>
                              ))}
                            </ul>
                            {d.observacion && <p className="us-help">Observación: {d.observacion}</p>}
                          </td>
                        </tr>
                      )}
                    </Fragment>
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
