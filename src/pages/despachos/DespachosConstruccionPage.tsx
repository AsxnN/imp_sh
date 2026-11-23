import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { agenciaService, type Agencia } from '../../services/agenciaService'
import {
  despachoConstruccionService,
  hoyLima,
  type DespachoResumen,
  type ProductoConstruccion,
  type ResultadoDespacho
} from '../../services/despachoConstruccionService'
import { WarehouseSelectorBar, type Warehouse } from '../inventory/WarehouseSelectorBar'
import { HistorialDespachosSubView } from './HistorialDespachosSubView'
import { NuevoDespachoSubView } from './NuevoDespachoSubView'
import { num } from './plan'

type Tab = 'nuevo' | 'historial'

const inicioDeMes = (hoy: string) => `${hoy.slice(0, 8)}01`

export function DespachosConstruccionPage({ onGoToAgencies }: { onGoToAgencies?: () => void }) {
  const hoy = hoyLima()
  const [almacenes, setAlmacenes] = useState<Warehouse[]>([])
  const [idAlmacen, setIdAlmacen] = useState<number | null>(null)
  const [agencias, setAgencias] = useState<Agencia[]>([])
  const [productos, setProductos] = useState<ProductoConstruccion[]>([])
  const [delMes, setDelMes] = useState<DespachoResumen[]>([])
  const [historial, setHistorial] = useState<DespachoResumen[]>([])
  const [rango, setRango] = useState({ desde: inicioDeMes(hoy), hasta: hoy })
  const [tab, setTab] = useState<Tab>('nuevo')
  const [cargando, setCargando] = useState(true)
  const [cargandoStock, setCargandoStock] = useState(false)
  const [cargandoHistorial, setCargandoHistorial] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const almacen = almacenes.find((a) => a.id_almacen === idAlmacen) ?? null

  useEffect(() => {
    void (async () => {
      setCargando(true)
      const [alm, ags] = await Promise.all([
        supabase
          .from('almacen')
          .select('id_almacen, nombre, tipo, capacidad_m3, activo, prefijo_rfid')
          .eq('activo', true)
          .order('nombre'),
        agenciaService.listar().catch((e: Error) => {
          setError(e.message)
          return [] as Agencia[]
        })
      ])
      if (alm.error) setError(`No se pudieron cargar los almacenes: ${alm.error.message}`)
      const lista = (alm.data ?? []) as Warehouse[]
      setAlmacenes(lista)
      setIdAlmacen((actual) => actual ?? lista[0]?.id_almacen ?? null)
      setAgencias(ags)
      setCargando(false)
    })()
  }, [])

  async function cargarStock(id: number) {
    setCargandoStock(true)
    try {
      setProductos(await despachoConstruccionService.productosConStock(id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el stock.')
      setProductos([])
    } finally {
      setCargandoStock(false)
    }
  }

  async function cargarMes(id: number) {
    try {
      setDelMes(await despachoConstruccionService.historial(id, inicioDeMes(hoy), hoy))
    } catch {
      setDelMes([])
    }
  }

  async function cargarHistorial(id: number, desde: string, hasta: string) {
    setCargandoHistorial(true)
    try {
      setHistorial(await despachoConstruccionService.historial(id, desde, hasta))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el historial.')
      setHistorial([])
    } finally {
      setCargandoHistorial(false)
    }
  }

  useEffect(() => {
    if (idAlmacen === null) return
    void cargarStock(idAlmacen)
    void cargarMes(idAlmacen)
  }, [idAlmacen])

  useEffect(() => {
    if (idAlmacen === null) return
    void cargarHistorial(idAlmacen, rango.desde, rango.hasta)
  }, [idAlmacen, rango])

  async function alRegistrar(r: ResultadoDespacho) {
    setError(null)
    setAviso(
      r.repetido
        ? `El despacho ${r.codigo} ya estaba registrado; no se volvió a descontar.`
        : `Registraste ${r.codigo}: ${num(r.total_lineas)} ${r.total_lineas === 1 ? 'producto' : 'productos'}, ${num(
            Number(r.total_unidades)
          )} u a ${r.agencia}.`
    )
    if (idAlmacen === null) return
    await Promise.all([cargarStock(idAlmacen), cargarMes(idAlmacen), cargarHistorial(idAlmacen, rango.desde, rango.hasta)])
  }

  const unidadesMes = delMes.reduce((a, d) => a + d.total_unidades, 0)
  const agenciasMes = new Set(delMes.map((d) => d.agencia?.id_agencia)).size
  const conStock = productos.filter((p) => p.disponible > 0).length
  const agotados = productos.length - conStock
  const nombreMes = new Intl.DateTimeFormat('es-PE', { month: 'long', timeZone: 'America/Lima' })
    .format(new Date())
    .toLowerCase()

  return (
    <section className="dc-page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Despachos de construcción</h1>
          <p className="page-lead">
            Envía varios productos de construcción a una agencia en un solo registro. Se descuentan del almacén y quedan en
            el kardex con su agencia.
          </p>
        </div>
      </header>

      {almacenes.length > 0 && (
        <WarehouseSelectorBar
          warehouses={almacenes}
          selectedWarehouseId={idAlmacen}
          onSelectWarehouse={(id) => {
            setIdAlmacen(id)
            setAviso(null)
          }}
        />
      )}

      {error && (
        <div className="notice-bar is-danger" role="alert">
          <span>{error}</span>
          <button type="button" className="notice-bar-close" onClick={() => setError(null)}>
            Cerrar
          </button>
        </div>
      )}
      {aviso && (
        <div className="notice-bar is-success" role="status">
          <span>{aviso}</span>
          <button type="button" className="notice-bar-close" onClick={() => setAviso(null)}>
            Cerrar
          </button>
        </div>
      )}

      <dl className="kpi-strip" aria-label={`Resumen de ${nombreMes}`}>
        <div className="kpi">
          <dt className="kpi-label">Despachos de {nombreMes}</dt>
          <dd className="kpi-value">{num(delMes.length)}</dd>
          <dd className="kpi-context">{almacen ? `Desde ${almacen.nombre}` : '—'}</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Unidades enviadas</dt>
          <dd className="kpi-value">{num(unidadesMes)}</dd>
          <dd className="kpi-context">En {nombreMes}</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Agencias atendidas</dt>
          <dd className="kpi-value">{num(agenciasMes)}</dd>
          <dd className="kpi-context">De {num(agencias.filter((a) => a.activo).length)} activas</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Productos con stock</dt>
          <dd className="kpi-value">{num(conStock)}</dd>
          <dd className={`kpi-context${agotados > 0 ? ' ct-warn' : ''}`}>
            {productos.length === 0 ? 'Sin productos de construcción' : agotados > 0 ? `${num(agotados)} sin stock` : 'Todos con stock'}
          </dd>
        </div>
      </dl>

      <nav className="module-tabs" aria-label="Secciones de despachos">
        {(
          [
            ['nuevo', 'Nuevo despacho', undefined],
            ['historial', 'Historial', historial.length]
          ] as const
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            className={tab === id ? 'active' : ''}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
          >
            {label}
            {count !== undefined && <span className="tab-count">{count}</span>}
          </button>
        ))}
      </nav>

      {cargando ? (
        <p className="mp-state">Cargando…</p>
      ) : !almacen ? (
        <p className="mp-state mp-state-empty">No hay almacenes activos.</p>
      ) : (
        <>
          {/* Las dos pestañas quedan montadas: cambiar de pestaña no borra el despacho a medio llenar */}
          <div hidden={tab !== 'nuevo'}>
            <NuevoDespachoSubView
          key={almacen.id_almacen}
          almacen={almacen}
          agencias={agencias}
          productos={productos}
          loading={cargandoStock}
          onRegistrado={alRegistrar}
          onGoToAgencies={onGoToAgencies}
            />
          </div>
          <div hidden={tab !== 'historial'}>
            <HistorialDespachosSubView
              despachos={historial}
              loading={cargandoHistorial}
              desde={rango.desde}
              hasta={rango.hasta}
              maxFecha={hoy}
              onChangeRango={(desde, hasta) => setRango({ desde, hasta })}
            />
          </div>
        </>
      )}
    </section>
  )
}
