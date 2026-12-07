import { Fragment, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import type { PalletRecord } from '../../../types/locations'
import { MODO_INFO, formatoNumero, nombreEmpaque, type ModoActivo } from '../../products/empaque'
import type { UnidadSerializada } from '../../products/types'
import { calcularPresentacion } from '../presentacion'
import type { InventoryItem, ProductOption } from '../types'

type Props = {
  warehouseName?: string
  inventory: InventoryItem[]
  allProducts: ProductOption[]
  activePallets: PalletRecord[]
  serialUnitsMap: Map<number, UnidadSerializada[]>
  loadingStock: boolean
  showZeroStock: boolean
  onToggleShowZeroStock: (show: boolean) => void
  /** Abre el ingreso de stock con el producto preseleccionado */
  onIngresar: (productId: number) => void
  /** Conteo físico absoluto (solo modo Por caja) */
  onAjustarConteo: (productId: number) => void
  onInspectSerial: (product: ProductOption, units: UnidadSerializada[]) => void
  canOperate?: boolean
}

type Nivel = 'ROJO' | 'AMARILLO' | 'VERDE'

/** Órdenes que aportaron cajas a una paleta (la primera es con la que se creó) */
type Aporte = { numero_orden: string; cajas: number }

const NIVEL: Record<Nivel, { label: string; tone: string; orden: number }> = {
  ROJO: { label: 'Crítico', tone: 'is-danger', orden: 0 },
  AMARILLO: { label: 'Bajo', tone: 'is-warning', orden: 1 },
  VERDE: { label: 'Normal', tone: 'is-success', orden: 2 }
}

/** Rack primero, luego zona de campo, luego sin ubicación. */
const lugarOrden = (p: PalletRecord) => (p.tipo_ubicacion === 'CAMPO' ? 1 : p.codigo_ubicacion ? 0 : 2)

const nivelDe = (s: string | null | undefined): Nivel => (s === 'VERDE' || s === 'AMARILLO' ? s : 'ROJO')

export function StockPalletsSubView({
  warehouseName,
  inventory,
  allProducts,
  activePallets,
  serialUnitsMap,
  loadingStock,
  showZeroStock,
  onToggleShowZeroStock,
  onIngresar,
  onAjustarConteo,
  onInspectSerial,
  canOperate = true
}: Props) {
  const [search, setSearch] = useState('')
  const [modoFilter, setModoFilter] = useState<'ALL' | ModoActivo>('ALL')
  const [nivelFilter, setNivelFilter] = useState<'ALL' | Nivel>('ALL')
  const [expanded, setExpanded] = useState<number | null>(null)
  const [aportes, setAportes] = useState<Map<number, Aporte[]>>(new Map())

  // Al abrir un producto, se lee de qué orden viene cada paleta
  useEffect(() => {
    if (expanded == null) return
    const ids = activePallets.filter((p) => p.id_producto === expanded).map((p) => p.id_etiqueta)
    if (ids.length === 0) return
    let vivo = true
    void supabase
      .from('etiqueta_aporte_orden')
      .select('id_etiqueta, cajas, fecha, orden_importacion ( numero_orden )')
      .in('id_etiqueta', ids)
      .order('fecha')
      .then(({ data }) => {
        if (!vivo) return
        setAportes((prev) => {
          const next = new Map(prev)
          for (const id of ids) next.set(id, [])
          for (const r of (data ?? []) as unknown as { id_etiqueta: number; cajas: number; orden_importacion: { numero_orden: string } | null }[]) {
            const lista = next.get(r.id_etiqueta) ?? []
            const numero = r.orden_importacion?.numero_orden ?? 'Sin número'
            const ya = lista.find((a) => a.numero_orden === numero)
            if (ya) ya.cajas += Number(r.cajas) || 0
            else lista.push({ numero_orden: numero, cajas: Number(r.cajas) || 0 })
            next.set(r.id_etiqueta, lista)
          }
          return next
        })
      })
    return () => {
      vivo = false
    }
  }, [expanded, activePallets])

  const productById = useMemo(() => new Map(allProducts.map((p) => [p.id_producto, p])), [allProducts])

  const filas = useMemo(
    () =>
      inventory.map((item) => {
        const producto = productById.get(item.id_producto)
        const pallets = activePallets.filter((p) => p.id_producto === item.id_producto)
        const equipos = (serialUnitsMap.get(item.id_producto) || []).filter(
          (u) => u.estado !== 'DESPACHADA' && u.estado !== 'BAJA'
        )
        const pres = calcularPresentacion(item, producto, pallets, equipos.length)
        const stock = Number(item.stock_real) || 0
        const minimo = Number(item.stock_minimo) || 0
        return { item, producto, pres, stock, minimo, equipos, nivel: nivelDe(item.estado_semaforo) }
      }),
    [inventory, productById, activePallets, serialUnitsMap]
  )

  const conStock = filas.filter((f) => f.stock > 0 || f.pres.pallets.length > 0 || f.equipos.length > 0)
  const sinStock = filas.length - conStock.length
  const visibles = showZeroStock ? filas : conStock

  const q = search.trim().toLowerCase()
  const porTexto = visibles.filter(
    ({ item }) =>
      !q || item.producto?.sku?.toLowerCase().includes(q) || item.producto?.nombre?.toLowerCase().includes(q)
  )
  const porModo = porTexto.filter((f) => modoFilter === 'ALL' || f.pres.modo === modoFilter)

  const nivelCounts = { ALL: porModo.length, ROJO: 0, AMARILLO: 0, VERDE: 0 }
  for (const f of porModo) nivelCounts[f.nivel] += 1

  const filtradas = porModo
    .filter((f) => nivelFilter === 'ALL' || f.nivel === nivelFilter)
    .sort(
      (a, b) =>
        NIVEL[a.nivel].orden - NIVEL[b.nivel].orden ||
        (a.item.producto?.nombre ?? '').localeCompare(b.item.producto?.nombre ?? '', 'es')
    )

  const hayFiltros = q !== '' || modoFilter !== 'ALL' || nivelFilter !== 'ALL'

  return (
    <section className="inv-stock" aria-label={`Existencias en ${warehouseName ?? 'el almacén'}`}>
      <div className="mp-toolbar">
        <input
          type="search"
          className="mp-search"
          placeholder="Buscar por SKU o nombre"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Buscar producto"
        />
        <select
          className="mp-select"
          value={modoFilter}
          onChange={(e) => setModoFilter(e.target.value as typeof modoFilter)}
          aria-label="Modo de manejo"
        >
          <option value="ALL">Todos los modos</option>
          <option value="PALETIZADO">{MODO_INFO.PALETIZADO.label}</option>
          <option value="PICKING_CAJA">{MODO_INFO.PICKING_CAJA.label}</option>
          <option value="SERIALIZADO">{MODO_INFO.SERIALIZADO.label}</option>
        </select>
        <div className="mp-segmented" role="group" aria-label="Nivel de stock">
          {(['ALL', 'ROJO', 'AMARILLO', 'VERDE'] as const).map((n) => (
            <button key={n} type="button" aria-pressed={nivelFilter === n} onClick={() => setNivelFilter(n)}>
              {n === 'ALL' ? 'Todos' : NIVEL[n].label} <span>{nivelCounts[n]}</span>
            </button>
          ))}
        </div>
        {hayFiltros && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setSearch('')
              setModoFilter('ALL')
              setNivelFilter('ALL')
            }}
          >
            Quitar filtros
          </button>
        )}
        {sinStock > 0 && (
          <label className="mp-check inv-zero">
            <input type="checkbox" checked={showZeroStock} onChange={(e) => onToggleShowZeroStock(e.target.checked)} />
            <span>Incluir productos sin existencias ({sinStock})</span>
          </label>
        )}
      </div>

      {loadingStock ? (
        <p className="mp-state">Cargando existencias…</p>
      ) : filtradas.length === 0 ? (
        <div className="mp-state mp-state-empty">
          <p>
            {visibles.length === 0
              ? `${warehouseName ?? 'Este almacén'} aún no tiene existencias. Registra la primera con Ingresar stock.`
              : 'Ningún producto coincide con los filtros.'}
          </p>
        </div>
      ) : (
        <>
          <p className="mp-count">
            {filtradas.length === visibles.length
              ? `${filtradas.length} ${filtradas.length === 1 ? 'producto' : 'productos'}, los críticos primero`
              : `${filtradas.length} de ${visibles.length} productos`}
          </p>
          <div className="table-wrap">
            <table className="mp-table inv-table">
              <thead>
                <tr>
                  <th scope="col">Producto</th>
                  <th scope="col">Cómo está guardado</th>
                  <th scope="col" className="num-col">
                    Stock
                  </th>
                  <th scope="col">Nivel</th>
                  <th scope="col">
                    <span className="visually-hidden">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtradas.map(({ item, producto, pres, stock, minimo, equipos, nivel }) => {
                  const descuadre =
                    pres.modo === 'PALETIZADO' &&
                    pres.pallets.length > 0 &&
                    Math.abs(pres.unidadesEnPaletas - stock) > 0.001
                  const abierto = expanded === item.id_producto
                  const ratio = minimo > 0 ? Math.min(1, stock / (minimo * 2)) : null
                  const categoria = producto?.categoria_nombre ?? item.producto?.categoria?.nombre ?? 'Sin categoría'
                  return (
                    <Fragment key={item.id_producto}>
                      <tr className={abierto ? 'is-expanded' : undefined}>
                        <td>
                          <span className="mp-main inv-name">{item.producto?.nombre}</span>
                          <span className="mp-sub">
                            <span className="sku-badge">{item.producto?.sku}</span>
                            {categoria}, {MODO_INFO[pres.modo].label.toLowerCase()}
                          </span>
                        </td>
                        <td>
                          <span className="mp-main">{pres.principal}</span>
                          {pres.detalle && <span className="mp-sub">{pres.detalle}</span>}
                          {producto && !producto.tiene_regla && pres.modo !== 'SERIALIZADO' && (
                            <span className="mp-missing">Paletizado por definir</span>
                          )}
                        </td>
                        <td className="num-col">
                          <span className="inv-stock-value">{formatoNumero(stock)}</span>
                          <span className="mp-sub">
                            {minimo > 0 ? `mínimo ${formatoNumero(minimo)}` : 'sin mínimo'}
                          </span>
                          {ratio !== null && (
                            <span className="inv-meter" aria-hidden="true">
                              <span
                                className={`inv-meter-fill ${NIVEL[nivel].tone}`}
                                style={{ width: `${ratio * 100}%` }}
                              />
                              <span className="inv-meter-min" />
                            </span>
                          )}
                          {item.sin_registro && <span className="mp-missing">Sin registro de inventario</span>}
                          {descuadre && !item.sin_registro && (
                            <span
                              className="mp-missing"
                              title="El stock registrado no coincide con la suma de las paletas activas"
                            >
                              Las paletas suman {formatoNumero(pres.unidadesEnPaletas)}
                            </span>
                          )}
                        </td>
                        <td>
                          <span className={`pf-level ${NIVEL[nivel].tone}`}>{NIVEL[nivel].label}</span>
                        </td>
                        <td className="inv-actions">
                          {pres.modo === 'PALETIZADO' && pres.pallets.length > 0 && (
                            <button
                              className="btn-detail"
                              type="button"
                              aria-expanded={abierto}
                              aria-controls={`inv-pal-${item.id_producto}`}
                              onClick={() => setExpanded(abierto ? null : item.id_producto)}
                            >
                              {abierto ? 'Ocultar paletas' : `Ver ${pres.pallets.length} ${pres.pallets.length === 1 ? 'paleta' : 'paletas'}`}
                            </button>
                          )}
                          {pres.modo === 'SERIALIZADO' && producto && (
                            <button className="btn-detail" type="button" onClick={() => onInspectSerial(producto, equipos)}>
                              Ver equipos
                            </button>
                          )}
                          {canOperate && (pres.modo === 'PICKING_CAJA' || pres.modo === 'SUELTO_CAMPO') && (
                            <button className="btn-detail" type="button" onClick={() => onAjustarConteo(item.id_producto)}>
                              Ajustar conteo
                            </button>
                          )}
                          {canOperate && (
                            <button className="btn-detail" type="button" onClick={() => onIngresar(item.id_producto)}>
                              Ingresar
                            </button>
                          )}
                        </td>
                      </tr>
                      {abierto && (
                        <tr className="inv-pallets-row">
                          <td colSpan={5} id={`inv-pal-${item.id_producto}`}>
                            <table className="inv-pallets">
                              <thead>
                                <tr>
                                  <th scope="col">Tag</th>
                                  <th scope="col">Tipo</th>
                                  <th scope="col">Contenido</th>
                                  <th scope="col" className="num-col">
                                    Unidades
                                  </th>
                                  <th scope="col">Ubicación</th>
                                  <th scope="col">Orden</th>
                                </tr>
                              </thead>
                              <tbody>
                                {[...pres.pallets]
                                  .sort((a, b) => lugarOrden(a) - lugarOrden(b) || (a.codigo_ubicacion ?? '').localeCompare(b.codigo_ubicacion ?? ''))
                                  .map((p) => {
                                    const sueltas = Number(p.unidades_sueltas) || 0
                                    const paquetes = Number(p.cantidad_paquetes) || 0
                                    return (
                                      <tr key={p.id_etiqueta}>
                                        <td>
                                          <span className="sku-badge">{p.uid_tag}</span>
                                        </td>
                                        <td>{p.tipo_paleta === 'COMPLETO' ? 'Completa' : 'Pucho'}</td>
                                        <td>
                                          {formatoNumero(paquetes)} {nombreEmpaque(producto?.tipo_empaque, paquetes)}
                                          {sueltas > 0 && ` y ${formatoNumero(sueltas)} sueltas`}
                                        </td>
                                        <td className="num-col">{formatoNumero(Number(p.cantidad_actual) || 0)}</td>
                                        <td>
                                          {p.tipo_ubicacion === 'CAMPO' ? (
                                            <span className="inv-campo">Zona de campo</span>
                                          ) : (
                                            p.codigo_ubicacion ?? <span className="inv-campo">Sin ubicación</span>
                                          )}
                                        </td>
                                        <td>
                                          {(() => {
                                            const lista = aportes.get(p.id_etiqueta)
                                            if (!lista) return <span className="inv-campo">Cargando…</span>
                                            if (lista.length === 0) return <span className="inv-campo">Ingreso sin orden</span>
                                            if (lista.length === 1) return lista[0].numero_orden
                                            return lista.map((a) => `${a.numero_orden} (${formatoNumero(a.cajas)})`).join(', ')
                                          })()}
                                        </td>
                                      </tr>
                                    )
                                  })}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
