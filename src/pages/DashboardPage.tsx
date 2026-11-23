import { useEffect, useMemo, useState } from 'react'
import { canAccess, modules, type UserProfile } from '../lib/roles'
import { supabase } from '../lib/supabase'
import { InventoryFlowChart, type FlowBucket } from './dashboard/InventoryFlowChart'
import { WarehouseCapacityChart, type WarehouseOccupancyItem } from './dashboard/WarehouseCapacityChart'

/* ------------------------------------------------------------------ */
/* Tipos                                                               */
/* ------------------------------------------------------------------ */

type Urgency = 'alta' | 'media'

interface AttentionItem {
  id: string
  urgency: Urgency
  title: string
  detail: string
  actionLabel: string
  onAction?: () => void
}

interface RecentMovement {
  id: number
  tipo: string
  cantidad: number
  fecha: string
  producto: string
  usuario: string | null
}

interface Stats {
  products: number
  inventoryRows: number
  warehouses: number
  units: number
  pallets: number
  palletsInCampo: number
  containersInPatio: number
  oldestContainerHours: number | null
  ordersTransit: number
  ordersPendingApproval: number
  ordersDraft: number
  lastEri: { pct: number; fecha: string } | null
  movements28d: number
  activeUsers: number
}

const EMPTY_STATS: Stats = {
  products: 0,
  inventoryRows: 0,
  warehouses: 0,
  units: 0,
  pallets: 0,
  palletsInCampo: 0,
  containersInPatio: 0,
  oldestContainerHours: null,
  ordersTransit: 0,
  ordersPendingApproval: 0,
  ordersDraft: 0,
  lastEri: null,
  movements28d: 0,
  activeUsers: 0,
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

const ENTRY_TYPES = new Set(['INGRESO_COMPLETO', 'INGRESO_PUCHO'])
const EXIT_TYPES = new Set(['DESPACHO_COMPLETO', 'RETIRO_PARCIAL', 'SALIDA'])

const MOVEMENT_LABELS: Record<string, string> = {
  INGRESO_COMPLETO: 'Ingreso de paleta',
  INGRESO_PUCHO: 'Ingreso de pucho',
  DESPACHO_COMPLETO: 'Despacho de paleta',
  RETIRO_PARCIAL: 'Retiro parcial',
  AJUSTE: 'Ajuste de conteo',
  SALIDA: 'Salida',
}

const CONTAINER_LONG_STAY_HOURS = 4
const ATTENTION_VISIBLE = 6

const fmt = (n: number) => n.toLocaleString('es-PE', { maximumFractionDigits: 0 })
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
const shortDate = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short' })
const longDate = new Intl.DateTimeFormat('es-PE', { weekday: 'long', day: 'numeric', month: 'long' })

function sentence(value: string) {
  const lower = value.toLowerCase().replace(/_/g, ' ')
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

function relativeTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.round(diff / 60000)
  if (min < 1) return 'Ahora'
  if (min < 60) return `Hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `Hace ${h} h`
  const d = Math.round(h / 24)
  if (d === 1) return 'Ayer'
  if (d < 7) return `Hace ${d} días`
  return shortDate.format(new Date(iso))
}

/** Agrupa movimientos en los últimos 7 días y en las últimas 4 semanas (lunes a domingo). */
function buildFlow(rows: { tipo: string; cantidad_afectada: number | null; fecha_hora: string }[]) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const days: FlowBucket[] = []
  const dayIndex = new Map<string, number>()
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today)
    d.setDate(today.getDate() - i)
    dayIndex.set(dayKey(d), days.length)
    days.push({
      key: dayKey(d),
      label: i === 0 ? 'Hoy' : shortDate.format(d),
      longLabel: sentence(longDate.format(d)),
      entradas: 0,
      salidas: 0,
    })
  }

  const monday = new Date(today)
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  const weeks: (FlowBucket & { start: number; end: number })[] = []
  for (let i = 3; i >= 0; i--) {
    const start = new Date(monday)
    start.setDate(monday.getDate() - i * 7)
    const end = new Date(start)
    end.setDate(start.getDate() + 7)
    weeks.push({
      key: `w${i}`,
      label: i === 0 ? 'Esta semana' : shortDate.format(start),
      longLabel: `Semana del ${shortDate.format(start)}`,
      entradas: 0,
      salidas: 0,
      start: start.getTime(),
      end: end.getTime(),
    })
  }

  for (const r of rows) {
    const qty = Math.abs(Number(r.cantidad_afectada) || 0)
    const isIn = ENTRY_TYPES.has(r.tipo)
    const isOut = EXIT_TYPES.has(r.tipo)
    if (!isIn && !isOut) continue
    const at = new Date(r.fecha_hora)
    const di = dayIndex.get(dayKey(at))
    if (di !== undefined) days[di][isIn ? 'entradas' : 'salidas'] += qty
    const w = weeks.find((wk) => at.getTime() >= wk.start && at.getTime() < wk.end)
    if (w) w[isIn ? 'entradas' : 'salidas'] += qty
  }

  return { days, weeks: weeks.map(({ start: _s, end: _e, ...rest }) => rest) }
}

/* ------------------------------------------------------------------ */
/* Componente                                                          */
/* ------------------------------------------------------------------ */

export function DashboardPage({
  profile,
  onOpenProducts,
  onOpenInventory,
  onOpenMovements,
  onOpenReceptions,
  onOpenAudits,
  onOpenProjections,
  onOpenContainers,
  onOpenUsers,
}: {
  profile: UserProfile | null
  onOpenProducts: () => void
  onOpenInventory: () => void
  onOpenMovements?: () => void
  onOpenReceptions?: () => void
  onOpenAudits?: () => void
  onOpenProjections?: () => void
  onOpenContainers?: () => void
  onOpenUsers?: () => void
}) {
  const [stats, setStats] = useState<Stats>(EMPTY_STATS)
  const [attention, setAttention] = useState<AttentionItem[]>([])
  const [recent, setRecent] = useState<RecentMovement[]>([])
  const [occupancy, setOccupancy] = useState<WarehouseOccupancyItem[]>([])
  const [flow, setFlow] = useState<{ days: FlowBucket[]; weeks: FlowBucket[] }>({ days: [], weeks: [] })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [showAllAttention, setShowAllAttention] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const availableModules = useMemo(
    () => modules.filter((m) => canAccess(profile, m.permission, m.roles)),
    [profile],
  )

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoading(true)
      setLoadError(null)
      const since = new Date()
      since.setDate(since.getDate() - 28)

      const [prodRes, whRes, invRes, tagRes, cellRes, contRes, ordRes, eriRes, alertRes, movRes, recentRes, userRes] =
        await Promise.all([
          supabase.from('producto').select('id_producto', { count: 'exact', head: true }),
          supabase.from('almacen').select('id_almacen, nombre, prefijo_rfid').eq('activo', true).order('id_almacen'),
          supabase
            .from('inventario')
            .select('id_inventario, stock_real, stock_minimo, estado_semaforo, producto(sku, nombre)'),
          supabase
            .from('etiqueta_rfid')
            .select('id_etiqueta, id_almacen_actual, celda_rack(tipo_ubicacion)')
            .eq('estado', 'ACTIVA'),
          supabase.from('celda_rack').select('id_celda, id_almacen').eq('activo', true).eq('tipo_ubicacion', 'RACK'),
          supabase
            .from('control_contenedor')
            .select('id_contenedor, numero_contenedor, hora_llegada_contenedor, estado')
            .is('hora_salida_contenedor', null)
            .neq('estado', 'DESPACHADO'),
          supabase.from('orden_importacion').select('id_orden, numero_orden, estado'),
          supabase
            .from('auditoria_sesion')
            .select('porcentaje_eri, fecha_fin')
            .in('estado', ['COMPLETADA', 'PARCIAL'])
            .not('porcentaje_eri', 'is', null)
            .order('fecha_fin', { ascending: false })
            .limit(1),
          supabase
            .from('alerta_sistema')
            .select('id_alerta, tipo, mensaje, created_at')
            .eq('resuelta', false)
            .order('created_at', { ascending: false }),
          supabase
            .from('movimiento')
            .select('tipo, cantidad_afectada, fecha_hora')
            .gte('fecha_hora', since.toISOString()),
          supabase
            .from('movimiento')
            .select('id_movimiento, tipo, cantidad_afectada, fecha_hora, producto(nombre), usuario(nombre_completo)')
            .order('fecha_hora', { ascending: false })
            .limit(6),
          supabase.from('usuario').select('id_usuario', { count: 'exact', head: true }).eq('activo', true),
        ])

      if (cancelled) return

      const firstError = [prodRes, whRes, invRes, tagRes, cellRes, ordRes, movRes, recentRes].find((r) => r.error)?.error
      if (firstError) {
        console.warn('Resumen: error al cargar datos', firstError)
        setLoadError('No se pudieron cargar algunos datos del resumen.')
      }

      /* Inventario */
      const invRows = (invRes.data ?? []) as unknown as {
        id_inventario: number
        stock_real: number | null
        stock_minimo: number | null
        estado_semaforo: string | null
        producto: { sku: string; nombre: string } | null
      }[]
      const units = invRows.reduce((acc, r) => acc + (Number(r.stock_real) || 0), 0)

      /* Paletas y ocupación */
      const tags = (tagRes.data ?? []) as unknown as {
        id_almacen_actual: number | null
        celda_rack: { tipo_ubicacion: string } | null
      }[]
      const cells = (cellRes.data ?? []) as { id_almacen: number }[]
      const warehouses = (whRes.data ?? []) as { id_almacen: number; nombre: string; prefijo_rfid: string | null }[]
      const occ: WarehouseOccupancyItem[] = warehouses.map((w) => {
        const whTags = tags.filter((t) => t.id_almacen_actual === w.id_almacen)
        const inRack = whTags.filter((t) => t.celda_rack?.tipo_ubicacion === 'RACK').length
        return {
          id_almacen: w.id_almacen,
          nombre: w.nombre,
          prefijo: w.prefijo_rfid ?? '',
          posicionesRack: cells.filter((c) => c.id_almacen === w.id_almacen).length,
          paletasEnRack: inRack,
          paletasEnCampo: whTags.length - inRack,
        }
      })
      const palletsInCampo = tags.filter((t) => t.celda_rack?.tipo_ubicacion !== 'RACK').length

      /* Contenedores */
      const containers = (contRes.data ?? []) as {
        id_contenedor: number
        numero_contenedor: string
        hora_llegada_contenedor: string | null
      }[]
      const hoursIn = (c: { hora_llegada_contenedor: string | null }) =>
        c.hora_llegada_contenedor ? (Date.now() - new Date(c.hora_llegada_contenedor).getTime()) / 3_600_000 : 0
      const oldest = containers.length ? Math.max(...containers.map(hoursIn)) : null

      /* Órdenes */
      const orders = (ordRes.data ?? []) as { id_orden: number; numero_orden: string; estado: string }[]
      const byState = (s: string) => orders.filter((o) => o.estado === s)

      /* ERI */
      const eriRow = (eriRes.data ?? [])[0] as { porcentaje_eri: number; fecha_fin: string } | undefined

      /* Atención requerida, ordenada por urgencia */
      const items: AttentionItem[] = []
      for (const c of containers) {
        const h = hoursIn(c)
        if (h >= CONTAINER_LONG_STAY_HOURS) {
          items.push({
            id: `cont-${c.id_contenedor}`,
            urgency: 'alta',
            title: `Contenedor ${c.numero_contenedor} lleva ${Math.floor(h)} h en patio`,
            detail: 'Termina la descarga o registra su salida para liberar el patio.',
            actionLabel: 'Ver patio',
            onAction: onOpenContainers,
          })
        }
      }
      for (const r of invRows) {
        if (r.estado_semaforo !== 'ROJO' && r.estado_semaforo !== 'AMARILLO') continue
        const name = r.producto ? `${r.producto.sku} ${r.producto.nombre}` : 'Producto sin nombre'
        items.push({
          id: `inv-${r.id_inventario}`,
          urgency: r.estado_semaforo === 'ROJO' ? 'alta' : 'media',
          title: r.estado_semaforo === 'ROJO' ? `Stock bajo el mínimo: ${name}` : `Stock cerca del mínimo: ${name}`,
          detail: `Quedan ${fmt(Number(r.stock_real) || 0)} unidades; el mínimo es ${fmt(Number(r.stock_minimo) || 0)}.`,
          actionLabel: 'Ver inventario',
          onAction: onOpenInventory,
        })
      }
      for (const a of (alertRes.data ?? []) as { id_alerta: number; tipo: string; mensaje: string; created_at: string }[]) {
        items.push({
          id: `alert-${a.id_alerta}`,
          urgency: 'media',
          title: sentence(a.tipo),
          detail: `${a.mensaje} (${relativeTime(a.created_at).toLowerCase()})`,
          actionLabel: 'Ver inventario',
          onAction: onOpenInventory,
        })
      }
      if (palletsInCampo > 0) {
        items.push({
          id: 'campo',
          urgency: 'media',
          title: `${palletsInCampo} ${palletsInCampo === 1 ? 'paleta espera' : 'paletas esperan'} ubicación en rack`,
          detail: 'Están en zona de campo desde su recepción.',
          actionLabel: 'Ubicar en racks',
          onAction: onOpenInventory,
        })
      }
      for (const o of byState('FALTA_APROBACION')) {
        items.push({
          id: `ord-${o.id_orden}`,
          urgency: 'media',
          title: `Orden ${o.numero_orden} espera aprobación`,
          detail: 'Revisa el resumen de la orden y apruébala para emitirla.',
          actionLabel: 'Revisar orden',
          onAction: onOpenProjections,
        })
      }
      for (const c of containers) {
        if (hoursIn(c) < CONTAINER_LONG_STAY_HOURS) {
          items.push({
            id: `cont-${c.id_contenedor}`,
            urgency: 'media',
            title: `Contenedor ${c.numero_contenedor} en patio`,
            detail: 'Inicia o continúa la descarga en recepciones.',
            actionLabel: 'Ver patio',
            onAction: onOpenContainers,
          })
        }
      }
      items.sort((a, b) => (a.urgency === b.urgency ? 0 : a.urgency === 'alta' ? -1 : 1))

      /* Movimientos recientes */
      const recentRows = (recentRes.data ?? []) as unknown as {
        id_movimiento: number
        tipo: string
        cantidad_afectada: number | null
        fecha_hora: string
        producto: { nombre: string } | null
        usuario: { nombre_completo: string | null } | null
      }[]

      setAttention(items)
      setOccupancy(occ)
      setFlow(buildFlow((movRes.data ?? []) as { tipo: string; cantidad_afectada: number | null; fecha_hora: string }[]))
      setRecent(
        recentRows.map((m) => ({
          id: m.id_movimiento,
          tipo: m.tipo,
          cantidad: Number(m.cantidad_afectada) || 0,
          fecha: m.fecha_hora,
          producto: m.producto?.nombre ?? 'Producto',
          usuario: m.usuario?.nombre_completo ?? null,
        })),
      )
      setStats({
        products: prodRes.count ?? 0,
        inventoryRows: invRows.length,
        warehouses: warehouses.length,
        units,
        pallets: tags.length,
        palletsInCampo,
        containersInPatio: containers.length,
        oldestContainerHours: oldest,
        ordersTransit: byState('TRANSITO').length,
        ordersPendingApproval: byState('FALTA_APROBACION').length,
        ordersDraft: byState('BORRADOR').length,
        lastEri: eriRow ? { pct: Number(eriRow.porcentaje_eri), fecha: eriRow.fecha_fin } : null,
        movements28d: (movRes.data ?? []).length,
        activeUsers: userRes.count ?? 0,
      })
      setLoading(false)
    }

    void load().catch((err) => {
      console.warn('Resumen: error inesperado', err)
      if (!cancelled) {
        setLoadError('No se pudo cargar el resumen. Revisa tu conexión e inténtalo de nuevo.')
        setLoading(false)
      }
    })

    return () => {
      cancelled = true
    }
  }, [reloadKey, onOpenInventory, onOpenContainers, onOpenProjections])

  /* Indicadores clave */
  const kpis = [
    {
      key: 'stock',
      label: 'Unidades en stock',
      value: fmt(stats.units),
      context: `${stats.inventoryRows} ${stats.inventoryRows === 1 ? 'producto' : 'productos'} en ${stats.warehouses} ${stats.warehouses === 1 ? 'almacén' : 'almacenes'}`,
      tone: null as 'warning' | 'danger' | null,
      link: 'Ver inventario',
      onClick: onOpenInventory,
    },
    {
      key: 'paletas',
      label: 'Paletas activas',
      value: fmt(stats.pallets),
      context: stats.palletsInCampo > 0 ? `${stats.palletsInCampo} sin ubicar en rack` : 'Todas ubicadas en rack',
      tone: stats.palletsInCampo > 0 ? ('warning' as const) : null,
      link: 'Ver ubicaciones',
      onClick: onOpenInventory,
    },
    {
      key: 'patio',
      label: 'Contenedores en patio',
      value: fmt(stats.containersInPatio),
      context:
        stats.oldestContainerHours === null
          ? 'Patio libre'
          : `El más antiguo lleva ${Math.floor(stats.oldestContainerHours)} h`,
      tone:
        stats.oldestContainerHours !== null && stats.oldestContainerHours >= CONTAINER_LONG_STAY_HOURS
          ? ('danger' as const)
          : null,
      link: 'Ver patio',
      onClick: onOpenContainers,
    },
    {
      key: 'ordenes',
      label: 'Órdenes en tránsito',
      value: fmt(stats.ordersTransit),
      context:
        stats.ordersPendingApproval > 0
          ? `${stats.ordersPendingApproval} por aprobar`
          : stats.ordersDraft > 0
            ? `${stats.ordersDraft} en borrador`
            : 'Ninguna en preparación',
      tone: stats.ordersPendingApproval > 0 ? ('warning' as const) : null,
      link: 'Ver órdenes',
      onClick: onOpenProjections,
    },
    {
      key: 'eri',
      label: 'Exactitud de inventario',
      value: stats.lastEri ? `${stats.lastEri.pct.toLocaleString('es-PE', { maximumFractionDigits: 1 })} %` : 'Sin datos',
      context: stats.lastEri
        ? `Auditoría del ${shortDate.format(new Date(stats.lastEri.fecha))}`
        : 'Aún no hay auditorías cerradas',
      tone: stats.lastEri && stats.lastEri.pct < 95 ? ('warning' as const) : null,
      link: stats.lastEri ? 'Ver auditorías' : 'Iniciar auditoría',
      onClick: onOpenAudits,
    },
  ]

  /* Resumen por módulo */
  const moduleFacts: Record<string, { fact: string; onOpen?: () => void }> = {
    productos: { fact: `${fmt(stats.products)} productos en el catálogo`, onOpen: onOpenProducts },
    inventario: { fact: `${fmt(stats.units)} unidades en ${stats.warehouses} ${stats.warehouses === 1 ? 'almacén' : 'almacenes'}`, onOpen: onOpenInventory },
    movimientos: { fact: `${fmt(stats.movements28d)} movimientos en los últimos 28 días`, onOpen: onOpenMovements },
    recepciones: { fact: stats.ordersTransit > 0 ? `${stats.ordersTransit} órdenes por recibir` : 'Sin órdenes por recibir', onOpen: onOpenReceptions },
    auditorias: { fact: stats.lastEri ? `Última exactitud: ${stats.lastEri.pct} %` : 'Sin auditorías cerradas', onOpen: onOpenAudits },
    ordenes: {
      fact: `${stats.ordersDraft + stats.ordersPendingApproval} en preparación, ${stats.ordersTransit} en tránsito`,
      onOpen: onOpenProjections,
    },
    contenedores: { fact: stats.containersInPatio > 0 ? `${stats.containersInPatio} en patio` : 'Patio libre', onOpen: onOpenContainers },
    usuarios: { fact: `${fmt(stats.activeUsers)} usuarios activos`, onOpen: onOpenUsers },
  }

  const visibleAttention = showAllAttention ? attention : attention.slice(0, ATTENTION_VISIBLE)
  const urgentCount = attention.filter((a) => a.urgency === 'alta').length

  return (
    <div className="dash">
      <header className="dash-header">
        <div>
          <h1 className="page-title">Resumen</h1>
          <p className="page-lead">Estado del almacén y lo que necesita acción hoy.</p>
        </div>
        <button type="button" className="button secondary button-sm" onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
          {loading ? 'Actualizando…' : 'Actualizar'}
        </button>
      </header>

      {profile === null && (
        <p className="dash-banner dash-banner-warning" role="status">
          Tu cuenta aún no tiene roles asignados. Pide al administrador que te habilite los módulos que necesitas.
        </p>
      )}
      {loadError && (
        <p className="dash-banner dash-banner-danger" role="alert">
          {loadError}{' '}
          <button type="button" className="dash-link" onClick={() => setReloadKey((k) => k + 1)}>
            Reintentar
          </button>
        </p>
      )}

      {/* Indicadores clave */}
      <section className="dash-kpis" aria-label="Indicadores clave">
        {kpis.map((k) => (
          <button key={k.key} type="button" className="dash-kpi" onClick={k.onClick} disabled={!k.onClick}>
            <span className="dash-kpi-label">{k.label}</span>
            <span className="dash-kpi-value">{loading ? '…' : k.value}</span>
            <span className={`dash-kpi-context ${k.tone ? `is-${k.tone}` : ''}`}>{loading ? 'Cargando' : k.context}</span>
            {k.onClick && <span className="dash-kpi-link">{k.link}</span>}
          </button>
        ))}
      </section>

      <div className="dash-split">
        {/* Atención requerida */}
        <section className="dash-panel" aria-labelledby="dash-att-title">
          <header className="dash-panel-head">
            <div>
              <h2 id="dash-att-title" className="dash-panel-title">Atención requerida</h2>
              <p className="dash-panel-sub">
                {loading
                  ? 'Revisando pendientes…'
                  : attention.length === 0
                    ? 'Ordenado por urgencia'
                    : `${attention.length} ${attention.length === 1 ? 'pendiente' : 'pendientes'}${urgentCount ? `, ${urgentCount} ${urgentCount === 1 ? 'urgente' : 'urgentes'}` : ''}`}
              </p>
            </div>
          </header>

          {!loading && attention.length === 0 ? (
            <div className="dash-empty">
              <p>No hay tareas pendientes para hoy.</p>
            </div>
          ) : (
            <ul className="dash-att-list">
              {visibleAttention.map((item) => (
                <li key={item.id} className={`dash-att-item is-${item.urgency}`}>
                  <div className="dash-att-body">
                    <span className="dash-att-tag">{item.urgency === 'alta' ? 'Urgente' : 'Pendiente'}</span>
                    <strong className="dash-att-title">{item.title}</strong>
                    <span className="dash-att-detail">{item.detail}</span>
                  </div>
                  {item.onAction && (
                    <button type="button" className="button secondary button-sm" onClick={item.onAction}>
                      {item.actionLabel}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {attention.length > ATTENTION_VISIBLE && (
            <button type="button" className="dash-link dash-more" onClick={() => setShowAllAttention((v) => !v)}>
              {showAllAttention ? 'Mostrar menos' : `Ver los ${attention.length - ATTENTION_VISIBLE} restantes`}
            </button>
          )}
        </section>

        {/* Movimientos recientes */}
        <section className="dash-panel" aria-labelledby="dash-recent-title">
          <header className="dash-panel-head">
            <div>
              <h2 id="dash-recent-title" className="dash-panel-title">Últimos movimientos</h2>
              <p className="dash-panel-sub">Registrados en el kardex</p>
            </div>
            {onOpenMovements && (
              <button type="button" className="dash-link" onClick={onOpenMovements}>
                Ver historial
              </button>
            )}
          </header>

          {!loading && recent.length === 0 ? (
            <div className="dash-empty">
              <p>Aún no hay movimientos registrados.</p>
            </div>
          ) : (
            <ol className="dash-feed">
              {recent.map((m) => {
                const isIn = ENTRY_TYPES.has(m.tipo)
                const isOut = EXIT_TYPES.has(m.tipo)
                const qty = Math.abs(m.cantidad)
                return (
                  <li key={m.id} className="dash-feed-item">
                    <span className="dash-feed-main">
                      <strong>{MOVEMENT_LABELS[m.tipo] ?? sentence(m.tipo)}</strong>
                      <span className="dash-feed-product">{m.producto}</span>
                      {m.usuario && <span className="dash-feed-user">{m.usuario}</span>}
                    </span>
                    <span className="dash-feed-side">
                      <span className={`dash-feed-qty ${isIn ? 'is-in' : isOut ? 'is-out' : ''}`}>
                        {isIn ? '+' : isOut ? '−' : ''}
                        {fmt(qty)}
                      </span>
                      <time dateTime={m.fecha}>{relativeTime(m.fecha)}</time>
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      </div>

      <div className="dash-split">
        <InventoryFlowChart days={flow.days} weeks={flow.weeks} loading={loading} onOpenMovements={onOpenMovements} />
        <WarehouseCapacityChart warehouses={occupancy} loading={loading} onSelectWarehouse={() => onOpenInventory()} />
      </div>

      {/* Resumen por módulo */}
      <section className="dash-panel" aria-labelledby="dash-mod-title">
        <header className="dash-panel-head">
          <div>
            <h2 id="dash-mod-title" className="dash-panel-title">Módulos</h2>
            <p className="dash-panel-sub">Acceso directo a cada área con su dato principal</p>
          </div>
        </header>
        <ul className="dash-modules">
          {availableModules.map((m) => {
            const meta = moduleFacts[m.key]
            return (
              <li key={m.key}>
                <button type="button" className="dash-module" onClick={meta?.onOpen} disabled={!meta?.onOpen}>
                  <span className="dash-module-name">{m.name}</span>
                  <span className="dash-module-fact">
                    {meta?.onOpen ? (loading ? 'Cargando…' : meta.fact) : 'Este módulo aún no está disponible.'}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
