import { useEffect, useState, type FormEvent } from 'react'
import { useEscape } from '../../../lib/useEscape'
import { projectionService } from '../../../services/projectionService'
import type { ProjectionTemplate } from '../../../types/projections'

interface SupplierOption {
  id_proveedor: number
  razon_social: string
}

type Contenedor = '20FT' | '40FT' | 'LCL'

const CONTENEDORES: { value: Contenedor; label: string; descripcion: string }[] = [
  { value: '40FT', label: '40 pies', descripcion: 'Contenedor completo estándar, unos 67 m³.' },
  { value: '20FT', label: '20 pies', descripcion: 'Contenedor completo pequeño, unos 33 m³.' },
  { value: 'LCL', label: 'Carga consolidada', descripcion: 'Se comparte el contenedor con otros importadores.' }
]

interface NewOrderModalProps {
  isOpen: boolean
  onClose: () => void
  onSubmit: (data: {
    numero_orden: string
    descripcion: string
    id_plantilla: number
    id_proveedor: number | null
    tipo_contenedor: Contenedor
  }) => Promise<void>
  templates: ProjectionTemplate[]
  existingOrderNumbers: string[]
  suppliers: SupplierOption[]
}

/** Fase 1: crear la orden en Borrador. La proyección y la aprobación vienen después. */
export function NewOrderModal(props: NewOrderModalProps) {
  if (!props.isOpen) return null
  return <NewOrderForm {...props} />
}

function NewOrderForm({ onClose, onSubmit, templates, existingOrderNumbers, suppliers }: NewOrderModalProps) {
  const [numeroOrden, setNumeroOrden] = useState('')
  const [sugiriendo, setSugiriendo] = useState(true)
  const [descripcion, setDescripcion] = useState('')
  const [idProveedor, setIdProveedor] = useState(() => (suppliers.length === 1 ? String(suppliers[0].id_proveedor) : ''))
  const [tipoContenedor, setTipoContenedor] = useState<Contenedor>('40FT')
  // Plantilla de proyección: define columnas y fórmulas (Importaciones, Store…)
  const [idPlantilla, setIdPlantilla] = useState<number | null>(() => templates[0]?.id_plantilla ?? null)
  const plantilla = templates.find((t) => t.id_plantilla === idPlantilla) ?? templates[0]
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEscape(() => !isSubmitting && onClose())

  // Correlativo sugerido; si el usuario ya escribió, no se pisa
  useEffect(() => {
    let vivo = true
    projectionService
      .getNextOrderNumber()
      .then((n) => vivo && setNumeroOrden((actual) => actual || n))
      .catch(() => undefined)
      .finally(() => vivo && setSugiriendo(false))
    return () => {
      vivo = false
    }
  }, [])

  const cleanNum = numeroOrden.trim().toUpperCase()
  const duplicada = existingOrderNumbers.some((n) => n.toUpperCase() === cleanNum)
  const proveedor = suppliers.find((s) => String(s.id_proveedor) === idProveedor)?.razon_social
  const contenedor = CONTENEDORES.find((c) => c.value === tipoContenedor)?.label

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    if (!cleanNum) return setErrorMsg('Escribe el número de la orden.')
    if (duplicada) return setErrorMsg(`La orden ${cleanNum} ya existe. Usa otro número.`)
    if (!plantilla) return setErrorMsg('No hay plantillas de cálculo activas.')
    setIsSubmitting(true)
    try {
      await onSubmit({
        numero_orden: cleanNum,
        descripcion: descripcion.trim() || `Orden ${cleanNum}`,
        id_plantilla: plantilla.id_plantilla,
        id_proveedor: idProveedor ? Number(idProveedor) : null,
        tipo_contenedor: tipoContenedor
      })
      onClose()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo crear la orden.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={() => !isSubmitting && onClose()}>
      <div
        className="modal-window pf-window loc-modal us-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-order-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="new-order-title" className="pf-title">
              Nueva orden de importación
            </h2>
            <p className="loc-modal-sub">Empieza como borrador. La compra se calcula después, en la matriz de proyección.</p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose} disabled={isSubmitting}>
            Cerrar
          </button>
        </header>

        {templates.length === 0 ? (
          <div className="pf-section">
            <p className="mi-alert is-danger" role="alert">
              No hay plantillas de proyección activas. Se necesita al menos una para crear órdenes.
            </p>
          </div>
        ) : (
          <form className="mc-form pf-section" onSubmit={handleSubmit} noValidate>
            <div className="ct-row">
              <label>
                Número de orden
                <input
                  value={numeroOrden}
                  onChange={(e) => setNumeroOrden(e.target.value.toUpperCase())}
                  placeholder={sugiriendo ? 'Buscando el siguiente…' : 'IMP-2026-001'}
                  aria-invalid={duplicada}
                  autoFocus
                />
                {duplicada ? (
                  <span className="field-error">Ya existe una orden con ese número.</span>
                ) : (
                  <span className="us-help">Correlativo sugerido del año. Puedes cambiarlo.</span>
                )}
              </label>
              <label>
                Proveedor
                <select className="mp-select" value={idProveedor} onChange={(e) => setIdProveedor(e.target.value)}>
                  <option value="">Por definir</option>
                  {suppliers.map((s) => (
                    <option key={s.id_proveedor} value={s.id_proveedor}>
                      {s.razon_social}
                    </option>
                  ))}
                </select>
                {suppliers.length === 0 && (
                  <span className="us-help is-warning">No hay proveedores. Regístralos en Maestros y empaque.</span>
                )}
              </label>
            </div>
            {templates.length > 1 && (
              <fieldset className="mc-modes no-three">
                <legend>Plantilla de proyección</legend>
                <p className="us-help">Sus columnas y fórmulas se copian a la orden. Lo que cambies en la orden no cambia la plantilla.</p>
                {templates.map((t) => (
                  <label key={t.id_plantilla} className={`mc-mode${plantilla?.id_plantilla === t.id_plantilla ? ' is-selected' : ''}`}>
                    <input
                      type="radio"
                      name="no-plantilla"
                      checked={plantilla?.id_plantilla === t.id_plantilla}
                      onChange={() => setIdPlantilla(t.id_plantilla)}
                    />
                    <span className="mc-mode-title">{t.nombre}</span>
                    <span className="mc-mode-text">{t.descripcion || 'Columnas y fórmulas propias.'}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <label>
              Descripción o campaña (opcional)
              <input
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Reposición de agencias, diciembre 2026"
              />
            </label>

            <fieldset className="mc-modes no-three">
              <legend>Tipo de contenedor</legend>
              {CONTENEDORES.map((c) => (
                <label key={c.value} className={`mc-mode${tipoContenedor === c.value ? ' is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="no-contenedor"
                    checked={tipoContenedor === c.value}
                    onChange={() => setTipoContenedor(c.value)}
                  />
                  <span className="mc-mode-title">{c.label}</span>
                  <span className="mc-mode-text">{c.descripcion}</span>
                </label>
              ))}
            </fieldset>

            <p className="pf-note">
              Se creará {cleanNum || 'la orden'} con la plantilla {plantilla?.nombre ?? ''}, en un contenedor de{' '}
              {contenedor?.toLowerCase()}, con {proveedor ? `el proveedor ${proveedor}` : 'el proveedor por definir'}.
            </p>

            {errorMsg && (
              <p className="mi-alert is-danger" role="alert">
                {errorMsg}
              </p>
            )}

            <div className="mc-form-actions">
              <button type="button" className="button secondary" onClick={onClose} disabled={isSubmitting}>
                Cancelar
              </button>
              <button type="submit" className="button" disabled={isSubmitting || duplicada || !cleanNum}>
                {isSubmitting ? 'Creando…' : 'Crear orden y abrir la proyección'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
