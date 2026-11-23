import type React from 'react'
import { useEscape } from '../../../lib/useEscape'

interface GlobalParametersModalProps {
  isOpen: boolean
  onClose: () => void
  formLeadTime: number
  setFormLeadTime: (val: number) => void
  formSeguridadPct: number
  setFormSeguridadPct: (val: number) => void
  formFactorCompra: number
  setFormFactorCompra: (val: number) => void
  formDiasMes: number
  setFormDiasMes: (val: number) => void
  isSaving: boolean
  onSave: (e: React.FormEvent) => Promise<void> | void
}

export function GlobalParametersModal(props: GlobalParametersModalProps) {
  if (!props.isOpen) return null
  return <ParamsForm {...props} />
}

function ParamsForm({
  onClose,
  formLeadTime,
  setFormLeadTime,
  formSeguridadPct,
  setFormSeguridadPct,
  formFactorCompra,
  setFormFactorCompra,
  formDiasMes,
  setFormDiasMes,
  isSaving,
  onSave
}: GlobalParametersModalProps) {
  useEscape(() => !isSaving && onClose())

  const fuera =
    !(formLeadTime >= 0.5) ||
    !(formSeguridadPct >= 0 && formSeguridadPct <= 100) ||
    !(formFactorCompra >= 1) ||
    !(formDiasMes >= 28 && formDiasMes <= 31)

  const num = (v: string) => Number(v)

  return (
    <div className="modal-overlay" onClick={() => !isSaving && onClose()}>
      <div
        className="modal-window pf-window loc-modal pm-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="params-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="params-title" className="pf-title">
              Lead time y seguridad
            </h2>
            <p className="loc-modal-sub">Valen para toda la matriz. Al aplicarlos se recalculan todas las filas.</p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose} disabled={isSaving}>
            Cerrar
          </button>
        </header>

        <form className="mc-form pf-section" onSubmit={(e) => void onSave(e)}>
          <div className="ct-row">
            <label>
              Lead time (meses)
              <input
                type="number"
                step="0.5"
                min="0.5"
                required
                value={formLeadTime}
                onChange={(e) => setFormLeadTime(num(e.target.value))}
              />
              <span className="us-help">Lo que tarda la mercadería en llegar desde que se compra.</span>
            </label>
            <label>
              Stock de seguridad (%)
              <input
                type="number"
                step="1"
                min="0"
                max="100"
                required
                value={formSeguridadPct}
                onChange={(e) => setFormSeguridadPct(num(e.target.value))}
              />
              <span className="us-help">Colchón extra sobre el stock mínimo, de 0 a 100.</span>
            </label>
            <label>
              Factor de compra
              <input
                type="number"
                step="0.5"
                min="1"
                required
                value={formFactorCompra}
                onChange={(e) => setFormFactorCompra(num(e.target.value))}
              />
              <span className="us-help">Multiplica el stock redondeado para obtener la compra. Mínimo 1.</span>
            </label>
            <label>
              Días por mes
              <input
                type="number"
                step="1"
                min="28"
                max="31"
                required
                value={formDiasMes}
                onChange={(e) => setFormDiasMes(num(e.target.value))}
              />
              <span className="us-help">Se usa como DIAS_MES en las fórmulas. De 28 a 31.</span>
            </label>
          </div>

          {fuera && <p className="mi-alert is-warning">Hay un valor fuera de rango. Revisa los límites de cada campo.</p>}

          <div className="mc-form-actions">
            <button type="button" className="button secondary" onClick={onClose} disabled={isSaving}>
              Cancelar
            </button>
            <button type="submit" className="button" disabled={isSaving || fuera}>
              {isSaving ? 'Recalculando…' : 'Aplicar y recalcular la matriz'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
