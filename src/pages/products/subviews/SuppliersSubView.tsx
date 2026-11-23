import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { logCatalogChange } from '../../../lib/audit'
import { supabase } from '../../../lib/supabase'
import type { Supplier } from '../types'

type Props = {
  onError: (msg: string | null) => void
}

type OrderStats = { total: number; transito: number }

/** Lectura del OTIF en lenguaje operativo (texto además del color). */
function otifLevel(value: number) {
  if (value >= 90) return { label: 'Confiable', tone: 'good' as const }
  if (value >= 75) return { label: 'Regular', tone: 'warn' as const }
  return { label: 'Bajo', tone: 'bad' as const }
}

export function SuppliersSubView({ onError }: Props) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [orderStats, setOrderStats] = useState<Map<number, OrderStats>>(new Map())
  const [loading, setLoading] = useState(true)

  const [razonSocial, setRazonSocial] = useState('')
  const [calificacionOtif, setCalificacionOtif] = useState('')
  const [leadTimeDias, setLeadTimeDias] = useState('30')
  const [activo, setActivo] = useState(true)
  const [editing, setEditing] = useState<Supplier | null>(null)
  const [saving, setSaving] = useState(false)
  const [togglingId, setTogglingId] = useState<number | null>(null)

  async function loadSuppliers() {
    setLoading(true)
    const [supRes, ordRes] = await Promise.all([
      supabase
        .from('proveedor')
        .select('id_proveedor, razon_social, calificacion_otif, tiempo_lead_time_dias, activo')
        .order('razon_social'),
      supabase.from('orden_importacion').select('id_proveedor, estado'),
    ])

    if (supRes.error) {
      onError(supRes.error.message)
    } else {
      setSuppliers((supRes.data as Supplier[]) ?? [])
    }

    const stats = new Map<number, OrderStats>()
    for (const o of (ordRes.data ?? []) as { id_proveedor: number | null; estado: string }[]) {
      if (o.id_proveedor == null) continue
      const cur = stats.get(o.id_proveedor) ?? { total: 0, transito: 0 }
      cur.total += 1
      if (o.estado === 'TRANSITO') cur.transito += 1
      stats.set(o.id_proveedor, cur)
    }
    setOrderStats(stats)
    setLoading(false)
  }

  useEffect(() => {
    void loadSuppliers()
  }, [])

  const sorted = useMemo(
    () =>
      [...suppliers].sort(
        (a, b) =>
          (a.activo === false ? 1 : 0) - (b.activo === false ? 1 : 0) ||
          a.razon_social.localeCompare(b.razon_social, 'es')
      ),
    [suppliers]
  )

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const razonClean = razonSocial.trim()
    if (!razonClean) {
      onError('Escribe la razón social del proveedor.')
      return
    }

    setSaving(true)
    onError(null)

    const payload = {
      razon_social: razonClean,
      calificacion_otif: calificacionOtif ? Number(calificacionOtif) : null,
      tiempo_lead_time_dias: leadTimeDias ? Number(leadTimeDias) : null,
      activo
    }

    if (editing) {
      const { error } = await supabase
        .from('proveedor')
        .update(payload)
        .eq('id_proveedor', editing.id_proveedor)

      setSaving(false)
      if (error) {
        onError(error.message)
        return
      }

      await logCatalogChange({
        tabla: 'proveedor',
        operacion: 'UPDATE',
        id_registro: editing.id_proveedor,
        datos_anteriores: editing,
        datos_nuevos: payload
      })
    } else {
      const { data, error } = await supabase
        .from('proveedor')
        .insert(payload)
        .select('id_proveedor')
        .single()

      setSaving(false)
      if (error) {
        onError(error.message)
        return
      }

      await logCatalogChange({
        tabla: 'proveedor',
        operacion: 'INSERT',
        id_registro: data?.id_proveedor ?? 0,
        datos_nuevos: payload
      })
    }

    resetForm()
    void loadSuppliers()
  }

  async function toggleActivo(s: Supplier) {
    const nuevoEstado = s.activo === false
    setTogglingId(Number(s.id_proveedor))
    onError(null)
    const { error } = await supabase.from('proveedor').update({ activo: nuevoEstado }).eq('id_proveedor', s.id_proveedor)
    if (error) {
      onError(error.message)
    } else {
      await logCatalogChange({
        tabla: 'proveedor',
        operacion: 'UPDATE',
        id_registro: s.id_proveedor,
        datos_anteriores: { activo: s.activo },
        datos_nuevos: { activo: nuevoEstado }
      })
      await loadSuppliers()
    }
    setTogglingId(null)
  }

  function startEdit(s: Supplier) {
    setEditing(s)
    setRazonSocial(s.razon_social)
    setCalificacionOtif(s.calificacion_otif != null ? String(Number(s.calificacion_otif)) : '')
    setLeadTimeDias(s.tiempo_lead_time_dias ? String(s.tiempo_lead_time_dias) : '30')
    setActivo(s.activo !== false)
  }

  function resetForm() {
    setEditing(null)
    setRazonSocial('')
    setCalificacionOtif('')
    setLeadTimeDias('30')
    setActivo(true)
  }

  const otifPreview = calificacionOtif !== '' ? otifLevel(Number(calificacionOtif)) : null

  return (
    <section className="mc-view">
      <div className="mc-groups">
        {loading ? (
          <p className="mp-state">Cargando proveedores…</p>
        ) : suppliers.length === 0 ? (
          <div className="mp-state mp-state-empty">
            <p>Aún no hay proveedores. Registra el primero con el formulario.</p>
          </div>
        ) : (
          <section className="mc-group" aria-labelledby="ms-title">
            <header className="mc-group-head">
              <h2 id="ms-title" className="mc-group-title">
                Proveedores
                <span className="tab-count">{suppliers.length}</span>
              </h2>
              <p className="mc-group-sub">
                El OTIF es el porcentaje de pedidos entregados a tiempo y completos. El tiempo de entrega alimenta las
                proyecciones de compra.
              </p>
            </header>

            <ul className="mc-list">
              {sorted.map((s) => {
                const inactivo = s.activo === false
                const otif = s.calificacion_otif != null ? Number(s.calificacion_otif) : null
                const level = otif !== null ? otifLevel(otif) : null
                const stats = orderStats.get(Number(s.id_proveedor))
                const isEditing = editing?.id_proveedor === s.id_proveedor
                return (
                  <li
                    key={s.id_proveedor}
                    className={`ms-row${inactivo ? ' is-inactive' : ''}${isEditing ? ' is-editing' : ''}`}
                  >
                    <div className="mc-row-body">
                      <span className="mc-row-name">
                        {s.razon_social}
                        {inactivo && <span className="mc-tag">Inactivo</span>}
                      </span>
                      <span className="mc-row-desc">
                        {stats
                          ? `${stats.total} ${stats.total === 1 ? 'orden' : 'órdenes'}${stats.transito ? `, ${stats.transito} en tránsito` : ''}`
                          : 'Sin órdenes registradas'}
                      </span>
                    </div>

                    <div className="ms-metric">
                      <span className="ms-metric-label">OTIF</span>
                      {otif !== null && level ? (
                        <>
                          <span className="ms-metric-value">
                            {otif.toLocaleString('es-PE', { maximumFractionDigits: 1 })} %
                            <span className={`ms-level is-${level.tone}`}>{level.label}</span>
                          </span>
                          <span className="ms-meter" aria-hidden="true">
                            <span className={`ms-meter-fill is-${level.tone}`} style={{ width: `${Math.min(100, otif)}%` }} />
                          </span>
                        </>
                      ) : (
                        <span className="ms-metric-value is-empty">Sin dato</span>
                      )}
                    </div>

                    <div className="ms-metric">
                      <span className="ms-metric-label">Tiempo de entrega</span>
                      <span className="ms-metric-value">
                        {s.tiempo_lead_time_dias ? `${s.tiempo_lead_time_dias} días` : 'Sin dato'}
                      </span>
                    </div>

                    <div className="mc-row-actions">
                      <button className="btn-detail" type="button" onClick={() => startEdit(s)}>
                        Editar
                      </button>
                      <button
                        className="btn-detail"
                        type="button"
                        disabled={togglingId === Number(s.id_proveedor)}
                        onClick={() => void toggleActivo(s)}
                      >
                        {inactivo ? 'Activar' : 'Desactivar'}
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
      </div>

      <aside className="mc-form-panel" aria-labelledby="ms-form-title">
        <h2 id="ms-form-title" className="mc-form-title">
          {editing ? `Editar ${editing.razon_social}` : 'Nuevo proveedor'}
        </h2>
        <form className="mc-form" onSubmit={handleSave}>
          <label>
            Razón social
            <input
              value={razonSocial}
              onChange={(e) => setRazonSocial(e.target.value)}
              placeholder="Ej. Importadora Global S.A."
              required
            />
          </label>

          <label>
            OTIF (%)
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              value={calificacionOtif}
              onChange={(e) => setCalificacionOtif(e.target.value)}
              placeholder="95.5"
            />
            <span className="ms-field-help">
              {otifPreview
                ? `${otifPreview.label}: ${otifPreview.tone === 'good' ? '90 % o más' : otifPreview.tone === 'warn' ? 'entre 75 % y 90 %' : 'menos de 75 %'}`
                : 'Pedidos entregados a tiempo y completos.'}
            </span>
          </label>

          <label>
            Tiempo de entrega (días)
            <input
              type="number"
              min="1"
              value={leadTimeDias}
              onChange={(e) => setLeadTimeDias(e.target.value)}
              placeholder="30"
              required
            />
            <span className="ms-field-help">Desde la orden hasta la llegada al almacén.</span>
          </label>

          <label className="mp-check">
            <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
            <span>Disponible para órdenes nuevas</span>
          </label>

          <div className="mc-form-actions">
            <button className="button" type="submit" disabled={saving}>
              {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear proveedor'}
            </button>
            {editing && (
              <button className="button secondary" type="button" onClick={resetForm}>
                Cancelar
              </button>
            )}
          </div>
        </form>
      </aside>
    </section>
  )
}
