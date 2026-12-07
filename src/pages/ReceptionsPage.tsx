import { useEffect, useState, useMemo } from 'react'
import {
  receptionService,
  type WarehouseOption
} from '../services/receptionService'
import { containerService } from '../services/containerService'
import { packingListService, type OrderPackingPlan } from '../services/packingListService'
import { orderReceptionService, type ExcessRecord } from '../services/orderReceptionService'
import type { ContainerRecord } from '../types/containers'
import type { ImportOrder, OrderReceptionState } from '../types/receptions'

// Subcomponentes del nuevo flujo modular
import { WarehouseSelectorBar } from './inventory/WarehouseSelectorBar'
import type { Warehouse as InvWarehouse } from './inventory/types'
import { OrderReceptionView } from './receptions/OrderReceptionView'
import { ProductReceptionView } from './receptions/ProductReceptionView'
import { ItemReceptionView } from './receptions/ItemReceptionView'
import { ReceptionLiquidationView } from './receptions/ReceptionLiquidationView'

interface Props {
  onBack?: () => void
  onNavigateToInventory?: () => void
  initialContainerId?: number | null
  /** Las órdenes se crean solo en MOD-06 (Órdenes y proyecciones) */
  onGoToOrders?: () => void
}

export function ReceptionsPage({
  onBack: _onBack,
  onNavigateToInventory: _onNavigateToInventory,
  initialContainerId,
  onGoToOrders
}: Props) {
  // 1. Almacenes y estado global
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([])
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<number | null>(null)

  // 2. Modo de Navegación del Módulo
  // 'orders_list': Lista principal de órdenes
  // 'order_reception': Vista de la orden seleccionada con compuerta de contenedor
  // 'product_reception': Vista de recepción individual de un producto
  // 'liquidation': Vista de liquidación y liberación de códigos
  const [viewMode, setViewMode] = useState<'orders_list' | 'order_reception' | 'product_reception' | 'liquidation'>('orders_list')

  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // 3. Datos maestros
  const [orders, setOrders] = useState<ImportOrder[]>([])
  const [activeContainers, setActiveContainers] = useState<ContainerRecord[]>([])

  // 4. Selección activa
  const [selectedOrderId, setSelectedOrderId] = useState<string>('')
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null)
  const [activePackingPlan, setActivePackingPlan] = useState<OrderPackingPlan | null>(null)
  const [excedentes, setExcedentes] = useState<ExcessRecord[]>([])
  const [receptionState, setReceptionState] = useState<OrderReceptionState>({
    contenedor_confirmado: false,
    paletas_recibidas: [],
    codigos_liberados: [],
    estado_recepcion: 'PENDIENTE'
  })

  // 5. Filtro y búsqueda en lista de órdenes
  const [orderFilter, setOrderFilter] = useState<'ALL' | 'PENDING' | 'RECEIVED'>('PENDING')
  const [searchOrderTerm, setSearchOrderTerm] = useState('')


  // 7. Modal y visualizador de Packing List
  const [orderPackingModal, setOrderPackingModal] = useState<OrderPackingPlan | null>(null)
  const [loadingPackingModal, setLoadingPackingModal] = useState(false)

  // Almacén activo
  const selectedWarehouse = useMemo(() => {
    return warehouses.find((w) => w.id_almacen === selectedWarehouseId) || warehouses[0] || null
  }, [warehouses, selectedWarehouseId])

  // Orden activa
  const selectedOrder = useMemo(() => {
    if (!selectedOrderId) return null
    return orders.find((o) => String(o.id_orden) === selectedOrderId) || null
  }, [orders, selectedOrderId])

  // Detalle de producto activo en la orden
  const selectedOrderDetail = useMemo(() => {
    if (!selectedOrder || !selectedProductId) return null
    return selectedOrder.detalles?.find((d) => d.id_producto === selectedProductId) || null
  }, [selectedOrder, selectedProductId])

  // Carga inicial
  const loadInitialData = async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const [whList, ordList, contList] = await Promise.all([
        receptionService.getWarehouses(),
        receptionService.getImportOrders('ALL'),
        containerService.getActiveContainersInYard()
      ])

      setWarehouses(whList)
      setOrders(ordList)
      setActiveContainers(contList)

      if (whList.length > 0 && selectedWarehouseId === null) {
        setSelectedWarehouseId(whList[0].id_almacen)
      }
    } catch (err: any) {
      setErrorMsg(`Error cargando datos de recepción: ${err.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadInitialData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Refrescar contenedores al cambiar de vista
  useEffect(() => {
    void containerService.getActiveContainersInYard().then(setActiveContainers)
  }, [viewMode])

  // Órdenes filtradas para la lista principal
  const filteredOrders = useMemo(() => {
    let list = orders
    if (orderFilter === 'PENDING') {
      list = list.filter((o) => o.estado === 'TRANSITO' || o.estado === 'BORRADOR')
    } else if (orderFilter === 'RECEIVED') {
      list = list.filter((o) => o.estado === 'RECIBIDA')
    }

    if (searchOrderTerm.trim()) {
      const q = searchOrderTerm.toLowerCase().trim()
      list = list.filter(
        (o) =>
          o.numero_orden.toLowerCase().includes(q) ||
          (o.proveedor?.razon_social && o.proveedor.razon_social.toLowerCase().includes(q)) ||
          (o.proveedor?.nombre && o.proveedor.nombre.toLowerCase().includes(q)) ||
          (o.detalles && o.detalles.some((d) => d.producto?.sku.toLowerCase().includes(q) || d.producto?.nombre.toLowerCase().includes(q)))
      )
    }
    return list
  }, [orders, orderFilter, searchOrderTerm])

  // La placa del camión sale del registro de contenedores (MOD-07 aún vive en el navegador)
  const conPlaca = (state: OrderReceptionState): OrderReceptionState => {
    const cont = activeContainers.find(
      (c) =>
        c.id_contenedor === state.id_contenedor_seleccionado ||
        c.numero_contenedor.toUpperCase() === (state.numero_contenedor_seleccionado ?? '').toUpperCase()
    )
    return cont ? { ...state, placa_camion_seleccionado: cont.placa_camion } : state
  }

  // Vuelve a leer de la base el avance de la orden abierta
  const recargarRecepcion = async (idOrden: number) => {
    const state = await orderReceptionService.getOrderReceptionState(idOrden)
    setReceptionState(conPlaca(state))
    return state
  }

  // Abrir recepción de una orden (Paso al Nivel 2)
  const handleOpenOrderReception = async (ord: ImportOrder) => {
    setErrorMsg(null)
    setSuccessMsg(null)
    setSelectedOrderId(String(ord.id_orden))
    setSelectedProductId(null)

    let state: OrderReceptionState
    try {
      state = await orderReceptionService.getOrderReceptionState(ord.id_orden)
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo leer la recepción de la orden.')
      return
    }

    // Si se llegó desde Contenedores, ese contenedor queda preseleccionado (se vincula al confirmarlo)
    if (initialContainerId && !state.contenedor_confirmado) {
      state = { ...state, id_contenedor_seleccionado: initialContainerId }
    }
    setReceptionState(conPlaca(state))

    // Excedentes anotados en la orden
    orderReceptionService
      .listExcess(ord.id_orden)
      .then(setExcedentes)
      .catch(() => setExcedentes([]))

    // Plan de paletizado de la orden (tags reservados)
    try {
      const plan = await packingListService.generateOrderPackingPlan(ord, selectedWarehouse?.prefijo_rfid)
      setActivePackingPlan(plan)
    } catch (e: unknown) {
      console.warn('Error loading packing plan:', e)
    }

    setViewMode('order_reception')
  }

  // Vincular el contenedor que se descarga (se guarda en la base)
  const handleSaveContainer = async (containerId: number, containerNumber: string) => {
    if (!selectedOrder) return
    setErrorMsg(null)
    try {
      await orderReceptionService.linkContainer(selectedOrder.id_orden, containerNumber, containerId)
      await recargarRecepcion(selectedOrder.id_orden)
      setSuccessMsg(`Contenedor ${containerNumber} vinculado a la orden ${selectedOrder.numero_orden}.`)
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo vincular el contenedor.')
    }
  }

  // Seleccionar un producto para recepcionar (Paso al Nivel 3)
  const handleSelectProduct = (productId: number) => {
    setSelectedProductId(productId)
    setViewMode('product_reception')
  }

  // Registrar una paleta: la base valida y hace todo o nada; luego se relee el avance
  const handleConfirmPallet = async (payload: {
    uid_tag: string
    tipo: 'COMPLETO' | 'PUCHO'
    cajas: number
    unidades: number
    codigo_barras?: string
  }) => {
    if (!selectedOrder || !selectedWarehouse || !selectedOrderDetail) {
      throw new Error('Faltan datos de la orden o del producto para registrar la paleta.')
    }

    const res = await orderReceptionService.recordPalletReception({
      id_orden: selectedOrder.id_orden,
      id_almacen: selectedWarehouse.id_almacen,
      id_producto: selectedOrderDetail.id_producto,
      uid_tag: payload.uid_tag,
      tipo: payload.tipo,
      cajas: payload.cajas
    })

    await recargarRecepcion(selectedOrder.id_orden)
    return res
  }

  // Ingreso sin paleta (por caja, serializado, suelto en campo)
  const handleRegisterItem = async (datos: { cajas?: number; unidades_sueltas?: number; numero_serie?: string; cantidad?: number }) => {
    if (!selectedOrder || !selectedWarehouse || !selectedOrderDetail) {
      throw new Error('Faltan datos de la orden o del producto para registrar el ingreso.')
    }
    const res = await orderReceptionService.recordItemReception({
      id_orden: selectedOrder.id_orden,
      id_almacen: selectedWarehouse.id_almacen,
      id_producto: selectedOrderDetail.id_producto,
      datos
    })
    await recargarRecepcion(selectedOrder.id_orden)
    return res
  }

  // Excedente: entra ahora al stock (uniéndose al pucho) o queda anotado para subirlo al ERP después
  const handleRegisterExcess = async (payload: { cajas: number; ingresar: boolean; tags: string[] }) => {
    if (!selectedOrder || !selectedWarehouse || !selectedOrderDetail) {
      throw new Error('Faltan datos de la orden o del producto para registrar el excedente.')
    }
    const res = await orderReceptionService.registerExcess({
      id_orden: selectedOrder.id_orden,
      id_almacen: selectedWarehouse.id_almacen,
      id_producto: selectedOrderDetail.id_producto,
      cajas: payload.cajas,
      ingresar: payload.ingresar,
      tags: payload.tags
    })
    await recargarRecepcion(selectedOrder.id_orden)
    setExcedentes(await orderReceptionService.listExcess(selectedOrder.id_orden))
    return res
  }

  // Liquidación final de la orden
  const handleConfirmLiquidation = async (
    dictamen: 'COMPLETA' | 'FALTANTES' | 'SOBRANTES',
    observaciones: string,
    codigosALiberar: string[]
  ) => {
    if (!selectedOrder) return

    await orderReceptionService.liquidateOrderReception({
      id_orden: selectedOrder.id_orden,
      numero_orden: selectedOrder.numero_orden,
      dictamen,
      observaciones,
      codigosALiberar,
      id_contenedor: receptionState.id_contenedor_seleccionado,
      packingPlan: activePackingPlan
    })

    setSuccessMsg(
      `Orden ${selectedOrder.numero_orden} liquidada con dictamen ${dictamen.toLowerCase()}. Se liberaron ${codigosALiberar.length} ${codigosALiberar.length === 1 ? 'tag' : 'tags'} sin usar.`
    )

    await loadInitialData()
    setViewMode('orders_list')
    setSelectedOrderId('')
    setSelectedProductId(null)
  }

  // Modal de Packing List
  const handleOpenOrderPacking = async (ord: ImportOrder) => {
    setLoadingPackingModal(true)
    try {
      const plan = await packingListService.generateOrderPackingPlan(
        ord,
        selectedWarehouse?.prefijo_rfid
      )
      setOrderPackingModal(plan)
    } catch (err: any) {
      setErrorMsg(`Error al generar el plan de paletizado: ${err.message}`)
    } finally {
      setLoadingPackingModal(false)
    }
  }

  const pendientes = orders.filter((o) => o.estado === 'TRANSITO' || o.estado === 'BORRADOR')
  const recibidas = orders.filter((o) => o.estado === 'RECIBIDA')
  const ESTADO_ORDEN: Record<string, { label: string; tone: string }> = {
    TRANSITO: { label: 'En tránsito', tone: 'is-warning' },
    BORRADOR: { label: 'Borrador', tone: '' },
    FALTA_APROBACION: { label: 'Falta aprobación', tone: '' },
    RECIBIDA: { label: 'Recibida', tone: 'is-success' }
  }
  const fechaCorta = (f: string) => {
    const d = new Date(f.length <= 10 ? `${f}T00:00:00` : f)
    return Number.isNaN(d.getTime()) ? f : d.toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })
  }

  return (
    <section className="products-page rc-page">
      {errorMsg && (
        <div className="notice-bar is-danger" role="alert">
          <span>{errorMsg}</span>
          <button type="button" className="notice-bar-close" onClick={() => setErrorMsg(null)}>
            Cerrar
          </button>
        </div>
      )}
      {successMsg && (
        <div className="notice-bar is-success" role="status">
          <span>{successMsg}</span>
          <button type="button" className="notice-bar-close" onClick={() => setSuccessMsg(null)}>
            Cerrar
          </button>
        </div>
      )}

      {/* VISTA 1: Lista de órdenes por recibir */}
      {viewMode === 'orders_list' && (
        <>
          <header className="page-head">
            <div>
              <h1 className="page-title">Recepciones</h1>
              <p className="page-lead">
                Recibe la mercadería de cada orden: confirma el contenedor, registra las paletas con su tag y liquida la orden.
              </p>
            </div>
            {onGoToOrders && (
              <div className="page-head-actions">
                <button type="button" className="button secondary" onClick={onGoToOrders}>
                  Ver órdenes y proyecciones
                </button>
              </div>
            )}
          </header>

          {warehouses.length > 0 && (
            <WarehouseSelectorBar
              warehouses={warehouses as unknown as InvWarehouse[]}
              selectedWarehouseId={selectedWarehouse?.id_almacen ?? null}
              onSelectWarehouse={(id) => setSelectedWarehouseId(id)}
            />
          )}

          {activeContainers.length > 0 && (
            <p className="mi-alert is-warning rc-yard" role="status">
              {activeContainers.length === 1
                ? `El contenedor ${activeContainers[0].numero_contenedor} está en el patio.`
                : `Hay ${activeContainers.length} contenedores en el patio: ${activeContainers.map((c) => c.numero_contenedor).join(', ')}.`}{' '}
              Abre su orden con Recibir para vincularlo.
            </p>
          )}

          <div className="mp-toolbar">
            <input
              type="search"
              className="mp-search"
              placeholder="Buscar por n.° de orden, proveedor o SKU"
              value={searchOrderTerm}
              onChange={(e) => setSearchOrderTerm(e.target.value)}
              aria-label="Buscar orden"
            />
            <div className="mp-segmented" role="group" aria-label="Estado de la orden">
              <button type="button" aria-pressed={orderFilter === 'PENDING'} onClick={() => setOrderFilter('PENDING')}>
                Por recibir <span>{pendientes.length}</span>
              </button>
              <button type="button" aria-pressed={orderFilter === 'RECEIVED'} onClick={() => setOrderFilter('RECEIVED')}>
                Recibidas <span>{recibidas.length}</span>
              </button>
              <button type="button" aria-pressed={orderFilter === 'ALL'} onClick={() => setOrderFilter('ALL')}>
                Todas <span>{orders.length}</span>
              </button>
            </div>
          </div>

          {loading ? (
            <p className="mp-state">Cargando órdenes…</p>
          ) : filteredOrders.length === 0 ? (
            <div className="mp-state mp-state-empty">
              <p>
                {searchOrderTerm.trim()
                  ? 'Ninguna orden coincide con la búsqueda.'
                  : orderFilter === 'PENDING'
                    ? 'No hay órdenes por recibir. Las órdenes se crean y aprueban en Órdenes y proyecciones.'
                    : 'No hay órdenes en este estado.'}
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="mp-table">
                <thead>
                  <tr>
                    <th scope="col">Orden</th>
                    <th scope="col">Emitida</th>
                    <th scope="col">Contenido</th>
                    <th scope="col">Estado</th>
                    <th scope="col">
                      <span className="visually-hidden">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((ord) => {
                    const est = ESTADO_ORDEN[ord.estado] ?? { label: ord.estado, tone: '' }
                    const lineas = ord.detalles?.length ?? 0
                    const unidades = (ord.detalles ?? []).reduce((acc, d) => acc + (Number(d.cantidad_pedida) || 0), 0)
                    return (
                      <tr key={ord.id_orden}>
                        <td>
                          <span className="mp-main inv-name">{ord.numero_orden}</span>
                          <span className="mp-sub">{ord.proveedor?.nombre || ord.proveedor?.razon_social || 'Sin proveedor'}</span>
                        </td>
                        <td className="mv-date">{fechaCorta(ord.fecha_emision)}</td>
                        <td>
                          {lineas > 0 ? (
                            <>
                              <span className="mp-main">
                                {lineas} {lineas === 1 ? 'producto' : 'productos'}, {unidades.toLocaleString('es-PE')} unidades
                              </span>
                              <span className="mp-sub">Contenedor {ord.tipo_contenedor ?? 'sin definir'}</span>
                            </>
                          ) : (
                            <span className="loc-warn">Sin productos</span>
                          )}
                        </td>
                        <td>
                          <span className={`pf-level ${est.tone}`}>{est.label}</span>
                        </td>
                        <td className="inv-actions rc-actions">
                          <button type="button" className="btn-detail" onClick={() => handleOpenOrderReception(ord)}>
                            {ord.estado === 'RECIBIDA' ? 'Ver recepción' : 'Recibir'}
                          </button>
                          <button
                            type="button"
                            className="btn-detail"
                            onClick={() => handleOpenOrderPacking(ord)}
                            disabled={loadingPackingModal}
                          >
                            Packing list
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* VISTA 2: Vista de la Orden con Compuerta de Contenedor */}
      {viewMode === 'order_reception' && selectedOrder && (
        <OrderReceptionView
          order={selectedOrder}
          warehouse={selectedWarehouse}
          activeContainers={activeContainers}
          receptionState={receptionState}
          packingPlan={activePackingPlan}
          onSaveContainer={handleSaveContainer}
          onSelectProduct={handleSelectProduct}
          onGoToLiquidation={() => setViewMode('liquidation')}
          onBack={() => setViewMode('orders_list')}
        />
      )}

      {/* VISTA 3: Vista de Recepción Individual del Producto */}
      {viewMode === 'product_reception' &&
        selectedOrder &&
        selectedOrderDetail &&
        (selectedOrderDetail.producto?.modo_manejo ?? 'PALETIZADO') !== 'PALETIZADO' && (
          <ItemReceptionView
            order={selectedOrder}
            warehouse={selectedWarehouse}
            orderDetail={selectedOrderDetail}
            receptionState={receptionState}
            onRegister={handleRegisterItem}
            onBack={() => setViewMode('order_reception')}
          />
        )}

      {viewMode === 'product_reception' &&
        selectedOrder &&
        selectedOrderDetail &&
        (selectedOrderDetail.producto?.modo_manejo ?? 'PALETIZADO') === 'PALETIZADO' && (
        <ProductReceptionView
          order={selectedOrder}
          warehouse={selectedWarehouse}
          orderDetail={selectedOrderDetail}
          receptionState={receptionState}
          packingPlan={activePackingPlan}
          onConfirmPallet={handleConfirmPallet}
          excedentes={excedentes.filter((x) => x.id_producto === selectedOrderDetail.id_producto)}
          onRegisterExcess={handleRegisterExcess}
          onBack={() => setViewMode('order_reception')}
        />
      )}

      {/* VISTA 4: Liquidación y Liberación de Códigos */}
      {viewMode === 'liquidation' && selectedOrder && (
        <ReceptionLiquidationView
          order={selectedOrder}
          warehouse={selectedWarehouse}
          receptionState={receptionState}
          packingPlan={activePackingPlan}
          onConfirmLiquidation={handleConfirmLiquidation}
          onBack={() => setViewMode('order_reception')}
        />
      )}

      {/* Packing list de la orden */}
      {orderPackingModal && (
        <div className="modal-overlay" onClick={() => setOrderPackingModal(null)}>
          <div
            className="modal-window pf-window rc-packing"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rc-packing-title"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="pf-head">
              <div className="pf-head-main">
                <h2 id="rc-packing-title" className="pf-title">
                  Packing list de {orderPackingModal.numero_orden}
                </h2>
                <ul className="pf-meta">
                  <li>{orderPackingModal.proveedor}</li>
                  <li>Contenedor {orderPackingModal.contenedor}</li>
                  <li>{Number(orderPackingModal.total_bultos_previstos).toLocaleString('es-PE')} bultos previstos</li>
                </ul>
              </div>
              <button type="button" className="button secondary button-sm" onClick={() => setOrderPackingModal(null)}>
                Cerrar
              </button>
            </header>

            <section className="pf-section">
              <div className="table-wrap">
                <table className="mp-table">
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col" className="num-col">
                        Unidades
                      </th>
                      <th scope="col" className="num-col">
                        Cajas
                      </th>
                      <th scope="col" className="num-col">
                        Paletas completas
                      </th>
                      <th scope="col" className="num-col">
                        Pucho
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderPackingModal.productos.map((p, idx) => (
                      <tr key={idx}>
                        <td>
                          <span className="mp-main inv-name">{p.nombre}</span>
                          <span className="mp-sub">{p.sku}</span>
                        </td>
                        <td className="num-col">{p.cantidad_pedida.toLocaleString('es-PE')}</td>
                        <td className="num-col">{p.cajas_totales.toLocaleString('es-PE')}</td>
                        <td className="num-col">{p.paletas_completas}</td>
                        <td className="num-col">{p.cajas_pucho > 0 ? `${p.cajas_pucho} cajas` : 'No'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <button
                  type="button"
                  className="button"
                  onClick={() => packingListService.exportPackingListToExcel(orderPackingModal)}
                >
                  Descargar Excel con rótulos
                </button>
              </div>
            </section>
          </div>
        </div>
      )}
    </section>
  )
}
