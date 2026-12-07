import { useMemo, useState } from 'react'
import type { WarehouseOption } from '../../services/receptionService'
import type { OrderPackingPlan } from '../../services/packingListService'
import type { ContainerRecord } from '../../types/containers'
import type { ImportOrder, OrderReceptionState } from '../../types/receptions'
import { projectionService } from '../../services/projectionService'
import { resumenRecibido } from '../../services/orderReceptionService'
import { MODO_INFO, normalizarModo } from '../products/empaque'

interface Props {
  order: ImportOrder
  warehouse: WarehouseOption | null
  activeContainers: ContainerRecord[]
  receptionState: OrderReceptionState
  packingPlan: OrderPackingPlan | null
  onSaveContainer: (containerId: number, containerNumber: string, truckPlate: string) => void
  onSelectProduct: (productId: number) => void
  onGoToLiquidation: () => void
  onBack: () => void
}

const num = (n: number) => n.toLocaleString('es-PE')

const fechaCorta = (f: string) => {
  const d = new Date(f.length <= 10 ? `${f}T00:00:00` : f)
  return Number.isNaN(d.getTime()) ? f : d.toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function OrderReceptionView({
  order,
  warehouse,
  activeContainers,
  receptionState,
  packingPlan,
  onSaveContainer,
  onSelectProduct,
  onGoToLiquidation,
  onBack
}: Props) {
  const [selectedContId, setSelectedContId] = useState<string>(
    receptionState.id_contenedor_seleccionado
      ? String(receptionState.id_contenedor_seleccionado)
      : activeContainers.length > 0
        ? String(activeContainers[0].id_contenedor)
        : ''
  )
  const [isChangingContainer, setIsChangingContainer] = useState(false)
  const [abriendoOc, setAbriendoOc] = useState(false)
  const [ocError, setOcError] = useState<string | null>(null)

  // Abre la foto o PDF de la OC del ERP para compararla con la mercadería
  const verOcErp = async () => {
    if (!order.oc_erp_path) return
    setAbriendoOc(true)
    setOcError(null)
    const url = await projectionService.getOcErpUrl(order.oc_erp_path)
    setAbriendoOc(false)
    if (url) window.open(url, '_blank', 'noopener')
    else setOcError('No se pudo abrir la orden de compra. Revisa que tu rol pueda verla.')
  }

  const handleConfirmContainer = () => {
    const cont = activeContainers.find((c) => String(c.id_contenedor) === selectedContId)
    if (!cont) return
    onSaveContainer(cont.id_contenedor, cont.numero_contenedor, cont.placa_camion)
    setIsChangingContainer(false)
  }

  // Avance por producto: paletas con tag e ingresos sin paleta (por caja, serializado, suelto en campo)
  const productStats = useMemo(() => resumenRecibido(receptionState), [receptionState])

  // Lo que debería llegar según el plan de paletizado
  const planMap = useMemo(() => {
    const map = new Map<number, { cajas: number; paletas: number }>()
    for (const p of packingPlan?.productos ?? []) {
      map.set(p.id_producto, { cajas: p.cajas_totales, paletas: p.paletas_completas + (p.cajas_pucho > 0 ? 1 : 0) })
    }
    return map
  }, [packingPlan])

  const lineas = order.detalles ?? []
  // Productos paletizados sin unidades por caja o cajas por paleta: no se pueden recibir sus paletas todavía
  const sinPaletizado = lineas.filter(
    (d) =>
      normalizarModo(d.producto?.modo_manejo) === 'PALETIZADO' &&
      (!d.producto?.regla_empaque?.unidades_por_caja || !d.producto?.regla_empaque?.cajas_por_paleta)
  )
  const liquidada = order.estado === 'RECIBIDA' || receptionState.estado_recepcion === 'LIQUIDADA'
  const contenedorListo = receptionState.contenedor_confirmado && !isChangingContainer
  const bloqueado = !liquidada && !contenedorListo
  // Lo que habilita liquidar: paletas con tag e ingresos sin paleta (por caja, serie, suelto)
  const soloPaletas = receptionState.paletas_recibidas.length
  const ingresosSinPaleta = receptionState.items_recibidos?.length ?? 0
  const paletasRegistradas = soloPaletas + ingresosSinPaleta
  // Las órdenes recibidas antes de la migración 202611190002 no tienen paletas ligadas en la base.
  const sinRegistroLocal = liquidada && paletasRegistradas === 0 && !receptionState.contenedor_confirmado

  const totales = lineas.reduce(
    (acc, d) => {
      const pedidas = Number(d.cantidad_pedida) || 0
      const recibidas = productStats.get(d.id_producto)?.unidades ?? 0
      acc.pedidas += pedidas
      acc.recibidas += recibidas
      acc.paletasPrevistas += planMap.get(d.id_producto)?.paletas ?? 0
      if (pedidas > 0 && recibidas >= pedidas) acc.completos += 1
      return acc
    },
    { pedidas: 0, recibidas: 0, paletasPrevistas: 0, completos: 0 }
  )
  const pctTotal = totales.pedidas > 0 ? Math.min(100, Math.round((totales.recibidas / totales.pedidas) * 100)) : 0

  const estado = liquidada
    ? { label: 'Recibida y liquidada', tone: 'is-success' }
    : paletasRegistradas > 0
      ? { label: 'Descarga en curso', tone: 'is-brand' }
      : order.estado === 'TRANSITO'
        ? { label: 'En tránsito', tone: 'is-warning' }
        : { label: 'Borrador', tone: '' }

  return (
    <section className="rc-order" aria-labelledby="rc-order-title">
      <button type="button" className="link-back" onClick={onBack}>
        Volver a la lista de órdenes
      </button>

      <header className="page-head">
        <div>
          <h1 id="rc-order-title" className="page-title">
            Orden {order.numero_orden}
          </h1>
          <ul className="pf-meta">
            <li>
              <span className={`pf-level ${estado.tone}`}>{estado.label}</span>
            </li>
            <li>{order.proveedor?.nombre || order.proveedor?.razon_social || 'Sin proveedor'}</li>
            <li>Emitida el {fechaCorta(order.fecha_emision)}</li>
            <li>
              {order.numero_oc_erp ? (
                <>
                  OC del ERP {order.numero_oc_erp}
                  {order.oc_erp_path && (
                    <>
                      {' '}
                      <button type="button" className="link-button" onClick={() => void verOcErp()} disabled={abriendoOc}>
                        {abriendoOc ? 'Abriendo…' : 'Ver foto'}
                      </button>
                    </>
                  )}
                </>
              ) : (
                <span className="loc-warn">Sin OC del ERP</span>
              )}
            </li>
            <li>
              Recibe {warehouse?.nombre ?? 'el almacén'}
              {warehouse?.prefijo_rfid ? `, tags ${warehouse.prefijo_rfid}` : ''}
            </li>
          </ul>
        </div>
        <div className="page-head-actions">
          {liquidada ? (
            <button type="button" className="button secondary" onClick={onGoToLiquidation}>
              Ver acta de liquidación
            </button>
          ) : (
            <button
              type="button"
              className={`button${paletasRegistradas === 0 ? ' secondary' : ''}`}
              onClick={onGoToLiquidation}
              disabled={paletasRegistradas === 0}
              title={paletasRegistradas === 0 ? 'Registra al menos una paleta o un ingreso para liquidar' : undefined}
            >
              Liquidar orden
            </button>
          )}
        </div>
      </header>

      {ocError && (
        <div className="notice-bar is-danger" role="alert">
          <span>{ocError}</span>
          <button type="button" className="notice-bar-close" onClick={() => setOcError(null)}>
            Cerrar
          </button>
        </div>
      )}

      {sinRegistroLocal && (
        <p className="mi-alert is-warning" role="status">
          Esta orden se recibió antes de que cada paleta quedara ligada a su orden, así que aquí no aparece el
          detalle. Para ver lo que entró, consulta Inventario o el historial de Movimientos.
        </p>
      )}

      {liquidada && !sinRegistroLocal && (
        <div className="notice-bar is-success" role="status">
          <span>
            Orden liquidada{receptionState.fecha_liquidacion ? ` el ${receptionState.fecha_liquidacion}` : ''}
            {receptionState.dictamen ? ` con dictamen ${receptionState.dictamen.toLowerCase()}` : ''}. Solo se puede
            consultar.
          </span>
        </div>
      )}

      {/* Avance */}
      <dl className="kpi-strip" aria-label="Avance de la recepción">
        <div className="kpi">
          <dt className="kpi-label">Unidades recibidas</dt>
          <dd className="kpi-value">{sinRegistroLocal ? 'Sin dato' : `${pctTotal} %`}</dd>
          {!sinRegistroLocal && (
            <dd className="kpi-meter" aria-hidden="true">
              <span className={`kpi-meter-fill${pctTotal === 100 ? ' is-success' : ''}`} style={{ width: `${pctTotal}%` }} />
            </dd>
          )}
          <dd className="kpi-context">
            {sinRegistroLocal ? `Pedidas: ${num(totales.pedidas)}` : `${num(totales.recibidas)} de ${num(totales.pedidas)}`}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Paletas registradas</dt>
          <dd className="kpi-value">{sinRegistroLocal ? 'Sin dato' : num(soloPaletas)}</dd>
          <dd className="kpi-context">
            {totales.paletasPrevistas > 0 ? `De ${num(totales.paletasPrevistas)} previstas` : 'Sin plan de paletizado'}
            {ingresosSinPaleta > 0
              ? `, más ${num(ingresosSinPaleta)} ${ingresosSinPaleta === 1 ? 'ingreso' : 'ingresos'} sin paleta`
              : ''}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Productos completos</dt>
          <dd className="kpi-value">{sinRegistroLocal ? 'Sin dato' : `${totales.completos} de ${lineas.length}`}</dd>
          <dd className="kpi-context">Recibidos al 100 %</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Contenedor</dt>
          <dd className={`kpi-value${contenedorListo ? '' : ' rc-kpi-missing'}`}>
            {contenedorListo ? receptionState.numero_contenedor_seleccionado : sinRegistroLocal ? 'Sin registro' : 'Sin vincular'}
          </dd>
          <dd className="kpi-context">
            {contenedorListo
              ? receptionState.placa_camion_seleccionado
                ? `Camión ${receptionState.placa_camion_seleccionado}`
                : 'Vinculado'
              : `Proyectado ${order.tipo_contenedor ?? 'sin definir'}`}
          </dd>
        </div>
      </dl>

      {/* Paso 1: contenedor */}
      <section className={`mi-step${contenedorListo ? '' : ' rc-step-pending'}`} aria-labelledby="rc-step-1">
        <div className="mi-step-head">
          <h2 id="rc-step-1" className="mi-step-title">
            <span className="mi-step-num" aria-hidden="true">1</span>
            Contenedor que se descarga
          </h2>
          {!liquidada && contenedorListo && (
            <button type="button" className="btn-detail" onClick={() => setIsChangingContainer(true)}>
              Cambiar contenedor
            </button>
          )}
        </div>

        {sinRegistroLocal ? (
          <p className="rc-step-text">Sin registro del contenedor.</p>
        ) : contenedorListo ? (
          <p className="rc-step-text">
            <strong>{receptionState.numero_contenedor_seleccionado}</strong>
            {receptionState.placa_camion_seleccionado ? `, camión ${receptionState.placa_camion_seleccionado}` : ''}. Todas
            las paletas que registres quedan asociadas a este contenedor.
          </p>
        ) : activeContainers.length === 0 ? (
          <p className="mi-alert is-warning">
            No hay contenedores en el patio. Registra la llegada del camión en Contenedores para poder descargar.
          </p>
        ) : (
          <>
            <p className="rc-step-text">Elige el contenedor que está en el patio para habilitar el registro de paletas.</p>
            <div className="rc-container-pick">
              <select
                className="mp-select"
                value={selectedContId}
                onChange={(e) => setSelectedContId(e.target.value)}
                aria-label="Contenedor en el patio"
              >
                <option value="">Elige un contenedor</option>
                {activeContainers.map((c) => (
                  <option key={c.id_contenedor} value={String(c.id_contenedor)}>
                    {c.numero_contenedor}, camión {c.placa_camion}
                    {c.nombre_conductor ? `, ${c.nombre_conductor}` : ''}
                  </option>
                ))}
              </select>
              <button type="button" className="button" onClick={handleConfirmContainer} disabled={!selectedContId}>
                Vincular contenedor
              </button>
              {isChangingContainer && (
                <button type="button" className="button secondary" onClick={() => setIsChangingContainer(false)}>
                  Cancelar
                </button>
              )}
            </div>
          </>
        )}
      </section>

      {/* Paso 2: productos */}
      <section className="mi-step" aria-labelledby="rc-step-2">
        <div className="mi-step-head">
          <h2 id="rc-step-2" className="mi-step-title">
            <span className="mi-step-num" aria-hidden="true">2</span>
            {liquidada ? 'Lo que se recibió' : 'Registra lo que llegó de cada producto'}
          </h2>
        </div>
        {bloqueado && <p className="rc-step-text">Vincula el contenedor en el paso 1 para empezar.</p>}
        {!liquidada && !sinRegistroLocal && sinPaletizado.length > 0 && (
          <div className="mi-alert is-danger" role="alert">
            <strong>
              {sinPaletizado.length === 1
                ? `Falta la paletización de ${sinPaletizado[0].producto?.nombre ?? 'un producto'}`
                : `Falta la paletización de ${sinPaletizado.length} productos: ${sinPaletizado.map((d) => d.producto?.nombre).join(', ')}`}
              .
            </strong>{' '}
            Sin unidades por caja y cajas por paleta no se pueden registrar sus paletas. Anótalas en el packing list de la
            orden {order.numero_orden} (Atención requerida) o en Maestros y empaque, ficha del producto.
          </div>
        )}

        {lineas.length === 0 ? (
          <p className="pf-empty">Esta orden no tiene productos.</p>
        ) : (
          <ul className={`rc-lines${bloqueado ? ' is-locked' : ''}`}>
            {lineas.map((d) => {
              const st = productStats.get(d.id_producto) ?? { unidades: 0, cajas: 0, paletas: 0, ingresos: 0 }
              const modo = normalizarModo(d.producto?.modo_manejo)
              const paletizado = modo === 'PALETIZADO'
              const plan = planMap.get(d.id_producto)
              const pedidas = Number(d.cantidad_pedida) || 0
              const pct = pedidas > 0 ? Math.min(100, Math.round((st.unidades / pedidas) * 100)) : 0
              const estadoLinea = sinRegistroLocal
                ? { label: 'Sin registro', tone: '' }
                : pedidas > 0 && st.unidades > pedidas
                  ? { label: 'Excedente', tone: 'is-warning' }
                  : pedidas > 0 && st.unidades >= pedidas
                    ? { label: 'Completo', tone: 'is-success' }
                    : st.unidades > 0
                      ? { label: 'En curso', tone: 'is-brand' }
                      : { label: 'Pendiente', tone: '' }
              const regla = d.producto?.regla_empaque
              const faltaPaletizado = paletizado && (!regla?.unidades_por_caja || !regla?.cajas_por_paleta)
              return (
                <li key={d.id_detalle} className="rc-line">
                  <div className="mc-row-body">
                    <span className="mc-row-name">{d.producto?.nombre}</span>
                    <span className="mc-row-desc">
                      {d.producto?.sku}, {MODO_INFO[modo].label.toLowerCase()}
                      {paletizado
                        ? !faltaPaletizado && regla
                          ? `, ${regla.unidades_por_caja} u por caja, ${regla.cajas_por_paleta} cajas por paleta`
                          : ''
                        : modo === 'PICKING_CAJA' && regla
                          ? `, ${regla.unidades_por_caja} u por caja`
                          : ''}
                    </span>
                    {faltaPaletizado && !liquidada && <span className="pf-level is-danger">Falta paletización</span>}
                  </div>

                  <div className="rc-progress">
                    <div className="rc-progress-top">
                      <span>
                        <strong>{num(st.unidades)}</strong> de {num(pedidas)} unidades
                      </span>
                      <span className={`pf-level ${estadoLinea.tone}`}>{estadoLinea.label}</span>
                    </div>
                    <span className="kpi-meter rc-meter" aria-hidden="true">
                      <span
                        className={`kpi-meter-fill${estadoLinea.tone === 'is-success' ? ' is-success' : estadoLinea.tone === 'is-warning' ? ' is-warning' : ''}`}
                        style={{ width: `${pct}%` }}
                      />
                    </span>
                    <span className="mc-row-desc">
                      {paletizado ? (
                        <>
                          {num(st.paletas)} {st.paletas === 1 ? 'paleta' : 'paletas'}
                          {plan ? ` de ${num(plan.paletas)} previstas` : ''}, {num(st.cajas)}
                          {plan ? ` de ${num(plan.cajas)}` : ''} cajas
                        </>
                      ) : modo === 'SERIALIZADO' ? (
                        `${num(st.ingresos)} ${st.ingresos === 1 ? 'equipo' : 'equipos'} con número de serie`
                      ) : modo === 'PICKING_CAJA' ? (
                        `${num(st.cajas)} cajas en ${num(st.ingresos)} ${st.ingresos === 1 ? 'ingreso' : 'ingresos'}`
                      ) : (
                        `${num(st.ingresos)} ${st.ingresos === 1 ? 'ingreso' : 'ingresos'} a la zona de campo`
                      )}
                    </span>
                  </div>

                  <div className="mc-row-actions">
                    <button
                      type="button"
                      className="btn-detail"
                      disabled={bloqueado || sinRegistroLocal}
                      onClick={() => onSelectProduct(d.id_producto)}
                    >
                      {liquidada
                        ? paletizado
                          ? 'Ver paletas'
                          : 'Ver lo recibido'
                        : faltaPaletizado
                          ? 'Ver qué falta'
                          : paletizado
                          ? 'Registrar paletas'
                          : modo === 'SERIALIZADO'
                            ? 'Registrar equipos'
                            : 'Registrar ingreso'}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </section>
  )
}
