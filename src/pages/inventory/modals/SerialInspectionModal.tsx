import { useEffect, useMemo, useRef, useState } from 'react'
import type { UnidadSerializada } from '../../products/types'
import type { ProductOption } from '../types'

type Props = {
  isOpen: boolean
  onClose: () => void
  inspectProd: { product: ProductOption; units: UnidadSerializada[] } | null
  warehouseName?: string
  onToggleUnitState: (unit: UnidadSerializada) => void
  updatingUnitState: boolean
  onOpenEnrollModal: (productId: number) => void
}

const ESTADO: Record<string, { label: string; tono: string }> = {
  DISPONIBLE: { label: 'Disponible', tono: 'is-success' },
  EN_MANTENIMIENTO: { label: 'En mantenimiento', tono: 'is-warning' }
}

export function SerialInspectionModal(props: Props) {
  if (!props.isOpen || !props.inspectProd) return null
  return <SerialList key={props.inspectProd.product.id_producto} {...props} inspectProd={props.inspectProd} />
}

function SerialList({
  onClose,
  inspectProd,
  warehouseName,
  onToggleUnitState,
  updatingUnitState,
  onOpenEnrollModal
}: Props & { inspectProd: NonNullable<Props['inspectProd']> }) {
  const [busqueda, setBusqueda] = useState('')

  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const { product, units } = inspectProd
  const disponibles = units.filter((u) => u.estado === 'DISPONIBLE').length
  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return q ? units.filter((u) => u.numero_serie.toLowerCase().includes(q)) : units
  }, [units, busqueda])

  const registrar = () => {
    onOpenEnrollModal(product.id_producto)
    onClose()
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window pf-window loc-modal sr-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sr-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="sr-title" className="pf-title">
              {product.nombre}
            </h2>
            <ul className="pf-meta">
              <li>SKU {product.sku}</li>
              <li>Almacén {warehouseName ?? 'sin elegir'}</li>
              <li>
                {units.length === 0
                  ? 'Sin equipos'
                  : `${disponibles} de ${units.length} ${units.length === 1 ? 'equipo disponible' : 'equipos disponibles'}`}
              </li>
            </ul>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose}>
            Cerrar
          </button>
        </header>

        <div className="pf-section sr-body">
          {units.length === 0 ? (
            <div className="mp-state mp-state-empty">
              <p>No hay equipos de este producto en este almacén.</p>
              <button type="button" className="button" onClick={registrar}>
                Registrar el primer equipo
              </button>
            </div>
          ) : (
            <>
              {units.length > 8 && (
                <input
                  type="search"
                  className="mp-search"
                  placeholder="Buscar número de serie"
                  aria-label="Buscar número de serie"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                />
              )}
              <div className="table-wrap sr-table-wrap">
                <table className="mp-table">
                  <thead>
                    <tr>
                      <th scope="col">Número de serie</th>
                      <th scope="col">Estado</th>
                      <th scope="col">Ingresó</th>
                      <th scope="col">
                        <span className="visually-hidden">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtradas.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="mp-state">
                          Ningún equipo coincide con «{busqueda.trim()}».
                        </td>
                      </tr>
                    ) : (
                      filtradas.map((u) => {
                        const e = ESTADO[u.estado] ?? { label: u.estado, tono: '' }
                        return (
                          <tr key={u.id_unidad}>
                            <td className="pk-strong">{u.numero_serie}</td>
                            <td>
                              <span className={`pf-level ${e.tono}`}>{e.label}</span>
                            </td>
                            <td className="ct-muted">
                              {new Date(u.fecha_ingreso).toLocaleDateString('es-PE', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric'
                              })}
                            </td>
                            <td>
                              <div className="pk-actions">
                                <button
                                  type="button"
                                  className="btn-detail"
                                  disabled={updatingUnitState}
                                  onClick={() => onToggleUnitState(u)}
                                >
                                  {u.estado === 'DISPONIBLE' ? 'Pasar a mantenimiento' : 'Marcar disponible'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mc-form-actions sr-actions">
                <button type="button" className="button secondary" onClick={registrar}>
                  Registrar otro equipo
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
