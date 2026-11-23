import { useEffect, useMemo, useState } from 'react'
import { projectionService } from '../../../services/projectionService'
import type { ProjectionOrder } from '../../../types/projections'

/** Lo que se pide al aprobar: n.° de la OC registrada en el ERP y su foto o PDF. */
export type OcErpDraft = { numero: string; file: File | null }

const TIPOS = 'image/jpeg,image/png,image/webp,application/pdf'
const MAX_MB = 10

const tamano = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('es-PE')} KB`
    : `${(bytes / 1024 / 1024).toLocaleString('es-PE', { maximumFractionDigits: 1 })} MB`

type EditProps = {
  value: OcErpDraft
  onChange: (v: OcErpDraft) => void
  disabled?: boolean
}

/** Formulario: n.° de OC del ERP y foto o PDF, con vista previa. */
export function OcErpEvidenceForm({ value, onChange, disabled }: EditProps) {
  const preview = useMemo(
    () => (value.file && value.file.type.startsWith('image/') ? URL.createObjectURL(value.file) : null),
    [value.file]
  )
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview)
    }
  }, [preview])

  const pesado = value.file !== null && value.file.size > MAX_MB * 1024 * 1024

  return (
    <section className="oc-erp" aria-labelledby="oc-erp-title">
      <h2 id="oc-erp-title" className="oc-erp-title">
        Respaldo del ERP
      </h2>
      <p className="oc-erp-lead">
        Para aprobar, registra el n.° de la orden de compra que ya está en el ERP y sube su foto o PDF. Recepciones la usa
        para validar la mercadería.
      </p>
      <div className="oc-erp-grid">
        <div className="mc-form oc-erp-fields">
          <label>
            N.° de orden de compra en el ERP
            <input
              type="text"
              value={value.numero}
              onChange={(e) => onChange({ ...value, numero: e.target.value.toUpperCase() })}
              placeholder="Ej. OC-2026-00481"
              maxLength={60}
              disabled={disabled}
              required
            />
          </label>
          <label className="oc-erp-file">
            <input
              type="file"
              accept={TIPOS}
              capture="environment"
              disabled={disabled}
              onChange={(e) => onChange({ ...value, file: e.target.files?.[0] ?? null })}
            />
            <span className="oc-erp-file-title">{value.file ? value.file.name : 'Tomar foto o elegir archivo'}</span>
            <span className="oc-erp-file-text">
              {value.file
                ? `${tamano(value.file.size)}. Haz clic para cambiarlo.`
                : `JPG, PNG, WEBP o PDF, hasta ${MAX_MB} MB`}
            </span>
          </label>
          {pesado && <p className="field-error">El archivo pesa más de {MAX_MB} MB.</p>}
        </div>
        <div className="oc-erp-preview" aria-live="polite">
          {preview ? (
            <img src={preview} alt="Vista previa de la orden de compra" />
          ) : value.file ? (
            <p className="pf-empty">PDF listo para subir.</p>
          ) : (
            <p className="pf-empty">La vista previa aparece al elegir la foto.</p>
          )}
        </div>
      </div>
    </section>
  )
}

/** Solo lectura: lo que quedó registrado al aprobar. */
export function OcErpEvidenceView({ order }: { order: ProjectionOrder }) {
  const [abriendo, setAbriendo] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!order.numero_oc_erp && !order.oc_erp_path) {
    return (
      <section className="oc-erp is-missing" aria-label="Respaldo del ERP">
        <h2 className="oc-erp-title">Respaldo del ERP</h2>
        <p className="oc-erp-lead">Esta orden se aprobó antes de exigir la orden de compra del ERP. No tiene respaldo.</p>
      </section>
    )
  }

  const fecha = order.fecha_aprobacion_db
    ? new Date(order.fecha_aprobacion_db).toLocaleString('es-PE', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
    : null

  return (
    <section className="oc-erp" aria-label="Respaldo del ERP">
      <h2 className="oc-erp-title">Respaldo del ERP</h2>
      <dl className="pf-facts">
        <div>
          <dt>Orden de compra</dt>
          <dd>{order.numero_oc_erp ?? 'Sin dato'}</dd>
        </div>
        <div>
          <dt>Aprobada por</dt>
          <dd>{order.aprobado_por_nombre ?? 'Sin dato'}</dd>
        </div>
        {fecha && (
          <div>
            <dt>Fecha</dt>
            <dd>{fecha}</dd>
          </div>
        )}
      </dl>
      {order.oc_erp_path && (
        <div>
          <button
            type="button"
            className="button secondary button-sm"
            disabled={abriendo}
            onClick={async () => {
              setAbriendo(true)
              setError(null)
              const url = await projectionService.getOcErpUrl(order.oc_erp_path!)
              setAbriendo(false)
              if (url) window.open(url, '_blank', 'noopener')
              else setError('No se pudo abrir el archivo. Revisa que tu rol pueda verlo.')
            }}
          >
            {abriendo ? 'Abriendo…' : 'Ver la orden de compra'}
          </button>
          {error && <p className="field-error">{error}</p>}
        </div>
      )}
    </section>
  )
}
