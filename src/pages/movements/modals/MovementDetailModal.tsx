import { useEffect, useRef } from 'react'
import { CLASE_INFO, TIPO_DETALLE, claseMovimiento, fechaHora } from '../clasificacion'
import type { MovementLog } from '../types'

interface MovementDetailModalProps {
  movement: MovementLog | null
  onClose: () => void
}

export function MovementDetailModal({ movement, onClose }: MovementDetailModalProps) {
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    if (!movement) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [movement])

  if (!movement) return null

  const clase = claseMovimiento(movement)
  const info = CLASE_INFO[clase]
  const cantidad = Number(movement.cantidad_afectada) || 0
  const almacen =
    clase === 'SALIDA'
      ? 'Fuera de la empresa'
      : clase === 'TRASLADO_SALE'
        ? `Hacia ${movement.destino?.nombre ?? 'otro almacén'}`
        : movement.destino?.nombre ?? 'Sin dato'

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window pf-window loc-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mv-detail-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="mv-detail-title" className="pf-title">
              {info.label}
            </h2>
            <ul className="pf-meta">
              <li>{fechaHora(movement.fecha_hora)}</li>
              <li>Kardex n.° {movement.id_movimiento}</li>
            </ul>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose} autoFocus>
            Cerrar
          </button>
        </header>

        <section className="pf-section">
          <p className="mv-detail-qty">
            <span className={`inv-stock-value mv-qty ${info.tone}`}>
              {info.signo}
              {cantidad.toLocaleString('es-PE')}
            </span>{' '}
            {cantidad === 1 ? 'unidad' : 'unidades'} de <strong>{movement.producto?.nombre ?? 'producto sin nombre'}</strong>
          </p>
          <dl className="pf-facts">
            <div>
              <dt>SKU</dt>
              <dd>{movement.producto?.sku ?? 'Sin dato'}</dd>
            </div>
            <div>
              <dt>Tipo</dt>
              <dd>{TIPO_DETALLE[movement.tipo] ?? movement.tipo}</dd>
            </div>
            <div>
              <dt>Tag</dt>
              <dd>
                {movement.etiqueta_rfid?.uid_tag ? <span className="sku-badge">{movement.etiqueta_rfid.uid_tag}</span> : 'Sin tag'}
              </dd>
            </div>
            <div>
              <dt>Almacén</dt>
              <dd>{almacen}</dd>
            </div>
            <div className="pf-fact-wide">
              <dt>Registrado por</dt>
              <dd>{movement.usuario?.nombre_completo ?? 'Sin dato'}</dd>
            </div>
          </dl>
          <div>
            <p className="mv-detail-label">Motivo</p>
            {movement.motivo ? <p className="pf-note">{movement.motivo}</p> : <p className="pf-empty">Sin motivo registrado.</p>}
          </div>
        </section>
      </div>
    </div>
  )
}
