import { useMemo, useState } from 'react'
import type { ProjectionOrder, ProjectionOrderStatus, ProjectionTemplate } from '../../../types/projections'

interface OrdersListSubViewProps {
  orders: ProjectionOrder[]
  templates: ProjectionTemplate[]
  onSelectOrder: (order: ProjectionOrder) => void
  onCreateOrderClick: () => void
  onDeleteOrder: (id_orden: number) => Promise<void>
  onOpenReceptions?: () => void
  onOpenPackingPlan?: (order: ProjectionOrder) => void
  onBack: () => void
  loading: boolean
}

/** Ciclo de la orden, en orden, con el siguiente paso de cada estado. */
const ESTADOS: { id: ProjectionOrderStatus; label: string; siguiente: string; tone: string }[] = [
  { id: 'BORRADOR', label: 'Borrador', siguiente: 'Completar la proyección', tone: '' },
  { id: 'FALTA_APROBACION', label: 'Falta aprobación', siguiente: 'Aprobar con la OC del ERP', tone: 'is-warning' },
  { id: 'TRANSITO', label: 'En tránsito', siguiente: 'Recibir en el almacén', tone: 'is-brand' },
  { id: 'RECIBIDA', label: 'Recibida', siguiente: 'Cerrada', tone: 'is-success' }
]

const CONTENEDOR_LABEL: Record<string, string> = { '40FT': '40 pies', '20FT': '20 pies', LCL: 'consolidado' }

const fechaCorta = (f: string) => {
  const d = new Date(f.length <= 10 ? `${f}T00:00:00` : f)
  return Number.isNaN(d.getTime()) ? f : d.toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function OrdersListSubView({
  orders,
  templates,
  onSelectOrder,
  onCreateOrderClick,
  onDeleteOrder,
  onOpenReceptions,
  onOpenPackingPlan,
  loading
}: OrdersListSubViewProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<'TODAS' | ProjectionOrderStatus>('TODAS')
  const [templateFilter, setTemplateFilter] = useState('TODAS')
  const [deleting, setDeleting] = useState<ProjectionOrder | null>(null)
  const [deletingBusy, setDeletingBusy] = useState(false)

  const plantillaNombre = (id?: number | null) => templates.find((t) => t.id_plantilla === id)?.nombre ?? 'Sin plantilla'

  const conteo = useMemo(() => {
    const c: Record<ProjectionOrderStatus, number> = { BORRADOR: 0, FALTA_APROBACION: 0, TRANSITO: 0, RECIBIDA: 0 }
    for (const o of orders) c[o.estado] = (c[o.estado] ?? 0) + 1
    return c
  }, [orders])

  const filteredOrders = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    return orders.filter((ord) => {
      if (term) {
        const texto =
          `${ord.numero_orden} ${ord.descripcion ?? ''} ${ord.proveedor?.razon_social ?? ''} ${ord.numero_oc_erp ?? ''}`.toLowerCase()
        if (!texto.includes(term)) return false
      }
      if (statusFilter !== 'TODAS' && ord.estado !== statusFilter) return false
      if (templateFilter !== 'TODAS' && String(ord.id_plantilla) !== templateFilter) return false
      return true
    })
  }, [orders, searchTerm, statusFilter, templateFilter])

  const hayFiltros = searchTerm.trim() !== '' || statusFilter !== 'TODAS' || templateFilter !== 'TODAS'

  const confirmarEliminar = async () => {
    if (!deleting) return
    setDeletingBusy(true)
    try {
      await onDeleteOrder(deleting.id_orden)
      setDeleting(null)
    } finally {
      setDeletingBusy(false)
    }
  }

  return (
    <section className="products-page mo-page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Órdenes y proyecciones</h1>
          <p className="page-lead">
            Cada importación se proyecta, se aprueba con la orden de compra del ERP, viaja y se recibe en el almacén.
          </p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="button" onClick={onCreateOrderClick} disabled={templates.length === 0}>
            Nueva orden
          </button>
        </div>
      </header>

      {templates.length === 0 && !loading && (
        <p className="mi-alert is-warning" role="status">
          No hay plantillas de proyección activas. Registra una para poder crear órdenes.
        </p>
      )}

      {/* Ciclo de la orden: cada etapa filtra la lista */}
      <ol className="mo-stages" aria-label="Órdenes por etapa">
        {ESTADOS.map((st, i) => {
          const activo = statusFilter === st.id
          return (
            <li key={st.id}>
              <button
                type="button"
                className={`mo-stage${activo ? ' is-active' : ''}`}
                aria-pressed={activo}
                onClick={() => setStatusFilter(activo ? 'TODAS' : st.id)}
              >
                <span className="mo-stage-step" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="mo-stage-body">
                  <span className="mo-stage-label">{st.label}</span>
                  <span className="mo-stage-value">{conteo[st.id]}</span>
                  <span className="mo-stage-next">{st.id === 'RECIBIDA' ? 'Ciclo cerrado' : `Sigue: ${st.siguiente.charAt(0).toLowerCase()}${st.siguiente.slice(1)}`}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>

      <div className="mp-toolbar">
        <input
          type="search"
          className="mp-search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Buscar por n.° de orden, descripción, proveedor u OC del ERP"
          aria-label="Buscar orden"
        />
        {templates.length > 1 && (
          <select
            className="mp-select"
            value={templateFilter}
            onChange={(e) => setTemplateFilter(e.target.value)}
            aria-label="Plantilla"
          >
            <option value="TODAS">Todas las plantillas</option>
            {templates.map((t) => (
              <option key={t.id_plantilla} value={String(t.id_plantilla)}>
                {t.nombre}
              </option>
            ))}
          </select>
        )}
        {hayFiltros && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setSearchTerm('')
              setStatusFilter('TODAS')
              setTemplateFilter('TODAS')
            }}
          >
            Quitar filtros
          </button>
        )}
      </div>

      {loading ? (
        <p className="mp-state">Cargando órdenes…</p>
      ) : filteredOrders.length === 0 ? (
        <div className="mp-state mp-state-empty">
          <p>{orders.length === 0 ? 'Aún no hay órdenes de importación.' : 'Ninguna orden coincide con los filtros.'}</p>
          {orders.length === 0 && templates.length > 0 && (
            <button type="button" className="button" onClick={onCreateOrderClick}>
              Crear la primera orden
            </button>
          )}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="mp-table">
            <thead>
              <tr>
                <th scope="col">Orden</th>
                <th scope="col">Proveedor</th>
                <th scope="col">Contenido</th>
                <th scope="col">Etapa</th>
                <th scope="col">
                  <span className="visually-hidden">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((ord) => {
                const est = ESTADOS.find((e) => e.id === ord.estado) ?? ESTADOS[0]
                const editable = ord.estado === 'BORRADOR' || ord.estado === 'FALTA_APROBACION'
                const unidades = Number(ord.total_unidades) || 0
                const items = ord.total_items || 0
                return (
                  <tr key={ord.id_orden}>
                    <td>
                      <span className="mp-main inv-name">{ord.numero_orden}</span>
                      <span className="mp-sub">
                        {ord.descripcion && ord.descripcion !== `Orden ${ord.numero_orden}` ? `${ord.descripcion}, ` : ''}
                        emitida el {fechaCorta(ord.fecha_emision)}
                      </span>
                    </td>
                    <td>
                      <span className="mp-main">{ord.proveedor?.razon_social || <span className="loc-warn">Por definir</span>}</span>
                      <span className="mp-sub">{plantillaNombre(ord.id_plantilla)}</span>
                    </td>
                    <td>
                      <span className="mp-main">
                        {items} {items === 1 ? 'producto' : 'productos'}
                        {unidades > 0 ? `, ${unidades.toLocaleString('es-PE')} unidades` : ''}
                      </span>
                      <span className="mp-sub">Contenedor {CONTENEDOR_LABEL[ord.tipo_contenedor ?? ''] ?? 'sin definir'}</span>
                    </td>
                    <td>
                      <span className={`pf-level ${est.tone}`}>{est.label}</span>
                      <span className="mp-sub">
                        {ord.numero_oc_erp
                          ? `OC del ERP ${ord.numero_oc_erp}`
                          : ord.estado === 'TRANSITO' || ord.estado === 'RECIBIDA'
                            ? 'Sin OC del ERP'
                            : est.siguiente}
                      </span>
                    </td>
                    <td className="inv-actions mo-actions">
                      <button type="button" className="btn-detail" onClick={() => onSelectOrder(ord)}>
                        {ord.estado === 'BORRADOR' ? 'Proyectar' : ord.estado === 'FALTA_APROBACION' ? 'Revisar y aprobar' : 'Ver proyección'}
                      </button>
                      {ord.estado === 'TRANSITO' && onOpenReceptions && (
                        <button type="button" className="btn-detail" onClick={onOpenReceptions}>
                          Recibir
                        </button>
                      )}
                      {ord.estado === 'TRANSITO' && onOpenPackingPlan && (
                        <button type="button" className="btn-detail" onClick={() => onOpenPackingPlan(ord)}>
                          Packing list
                        </button>
                      )}
                      {editable && (
                        <button type="button" className="btn-detail-danger" onClick={() => setDeleting(ord)}>
                          Eliminar
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {deleting && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="mo-delete-title">
          <div className="modal-window confirm-dialog">
            <h2 id="mo-delete-title" className="confirm-title">
              ¿Eliminar la orden {deleting.numero_orden}?
            </h2>
            <p className="confirm-text">
              Se borra con su proyección y sus productos. No se puede deshacer.
            </p>
            <div className="confirm-actions">
              <button type="button" className="button secondary" onClick={() => setDeleting(null)} disabled={deletingBusy}>
                Cancelar
              </button>
              <button type="button" className="button danger" onClick={() => void confirmarEliminar()} disabled={deletingBusy}>
                {deletingBusy ? 'Eliminando…' : 'Eliminar orden'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
