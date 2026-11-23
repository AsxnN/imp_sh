import { useState } from 'react'
import type { SystemAlert } from './types'

type Props = {
  alerts: SystemAlert[]
  onResolveAlert: (idAlerta: number) => void | Promise<void>
}

/** Tipo técnico de la alerta en sentence case: PUCHO_COMPLETADO → "Pucho completado". */
function tipoLegible(tipo: string) {
  const t = tipo.replace(/_/g, ' ').toLowerCase().trim()
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Alerta'
}

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function OperationalAlertsBanner({ alerts, onResolveAlert }: Props) {
  const [resolving, setResolving] = useState<number | null>(null)
  if (alerts.length === 0) return null

  return (
    <section className="inv-alerts" aria-labelledby="inv-alerts-title">
      <h2 id="inv-alerts-title" className="inv-alerts-title">
        Por verificar en el almacén
        <span className="tab-count">{alerts.length}</span>
      </h2>
      <ul className="inv-alerts-list">
        {alerts.map((a) => (
          <li key={a.id_alerta} className="inv-alert">
            <div className="inv-alert-body">
              <span className="inv-alert-type">{tipoLegible(a.tipo)}</span>
              <span className="inv-alert-text">{a.mensaje}</span>
              <span className="inv-alert-date">{fecha(a.created_at)}</span>
            </div>
            <button
              type="button"
              className="btn-detail"
              disabled={resolving === a.id_alerta}
              onClick={async () => {
                setResolving(a.id_alerta)
                try {
                  await onResolveAlert(a.id_alerta)
                } finally {
                  setResolving(null)
                }
              }}
            >
              {resolving === a.id_alerta ? 'Guardando…' : 'Marcar verificada'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
