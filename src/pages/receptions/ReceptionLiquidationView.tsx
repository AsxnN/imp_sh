import { useState, useMemo, useEffect } from 'react'
import type { ImportOrder, OrderReceptionState } from '../../types/receptions'
import type { WarehouseOption } from '../../services/receptionService'
import type { OrderPackingPlan } from '../../services/packingListService'
import { orderReceptionService, type ExcessRecord } from '../../services/orderReceptionService'

interface Props {
  order: ImportOrder
  warehouse?: WarehouseOption | null
  receptionState: OrderReceptionState
  packingPlan: OrderPackingPlan | null
  onConfirmLiquidation: (
    dictamen: 'COMPLETA' | 'FALTANTES' | 'SOBRANTES',
    observaciones: string,
    codigosALiberar: string[]
  ) => Promise<void>
  onBack: () => void
}

interface CodeAuditRow {
  uid_tag: string
  producto_sku: string
  producto_nombre: string
  tipo: string
  cajas: number
  unidades: number
  usado: boolean
  motivo_no_uso?: string
  /** Por qué se libera, en pocas palabras, para la tabla tag por tag */
  motivo_corto?: string
  destino_cierre: string
}

export function ReceptionLiquidationView({
  order,
  warehouse: _warehouse,
  receptionState,
  packingPlan,
  onConfirmLiquidation,
  onBack
}: Props) {
  const isAlreadyLiquidated = order.estado === 'RECIBIDA' || receptionState.estado_recepcion === 'LIQUIDADA'
  const [observaciones, setObservaciones] = useState(receptionState.observaciones_liquidacion || '')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [tagFilter, setTagFilter] = useState<'LIBERAR' | 'USADOS' | 'ALL'>('LIBERAR')
  const [tagLimit, setTagLimit] = useState(50)
  const [excedentes, setExcedentes] = useState<ExcessRecord[]>([])

  // Excedentes de la orden: los que entraron al stock y los anotados para subir al ERP después
  useEffect(() => {
    let vivo = true
    orderReceptionService
      .listExcess(order.id_orden)
      .then((r) => vivo && setExcedentes(r))
      .catch(() => vivo && setExcedentes([]))
    return () => {
      vivo = false
    }
  }, [order.id_orden])

  // 1. Calcular totales proyectados vs recepcionados
  const totalProyectado = useMemo(() => {
    return (order.detalles || []).reduce((acc, d) => acc + (Number(d.cantidad_pedida) || 0), 0)
  }, [order.detalles])

  const totalRecepcionado = useMemo(() => {
    return (
      receptionState.paletas_recibidas.reduce((acc, p) => acc + p.unidades, 0) +
      (receptionState.items_recibidos ?? []).reduce((acc, i) => acc + i.cantidad, 0)
    )
  }, [receptionState.paletas_recibidas, receptionState.items_recibidos])

  const diferencia = totalRecepcionado - totalProyectado

  const dictamen: 'COMPLETA' | 'FALTANTES' | 'SOBRANTES' = useMemo(() => {
    if (receptionState.dictamen) return receptionState.dictamen
    if (diferencia === 0) return 'COMPLETA'
    if (diferencia < 0) return 'FALTANTES'
    return 'SOBRANTES'
  }, [receptionState.dictamen, diferencia])

  // 2. Mapa de paletas efectivamente recibidas
  const receivedMap = useMemo(() => {
    const map = new Map<string, (typeof receptionState.paletas_recibidas)[0]>()
    for (const p of receptionState.paletas_recibidas) {
      map.set(p.uid_tag.trim().toUpperCase(), p)
    }
    return map
  }, [receptionState.paletas_recibidas])

  // 3. Auditoría exhaustiva código por código
  const codeAuditRows: CodeAuditRow[] = useMemo(() => {
    const rows: CodeAuditRow[] = []
    const seenUids = new Set<string>()

    // Tags del plan: una paleta recibida con otro tag es el pucho del almacén al que se unió la mercadería
    const delPlan = new Set(
      [...(packingPlan?.etiquetas_bultos ?? []), ...(packingPlan?.etiquetas_reserva ?? [])].map((t) => t.uid_tag.trim().toUpperCase())
    )
    const puchoUnido = (idProducto?: number) =>
      receptionState.paletas_recibidas.find(
        (p) => p.id_producto === idProducto && !delPlan.has(p.uid_tag.trim().toUpperCase())
      )
    const reservaUsada = (packingPlan?.etiquetas_reserva ?? []).some((t) => receivedMap.has(t.uid_tag.trim().toUpperCase()))

    // A. Códigos de bultos previstos en el plan
    if (packingPlan?.etiquetas_bultos) {
      for (const item of packingPlan.etiquetas_bultos) {
        const cleanUid = item.uid_tag.trim().toUpperCase()
        seenUids.add(cleanUid)
        const received = receivedMap.get(cleanUid)

        if (received) {
          rows.push({
            uid_tag: cleanUid,
            producto_sku: item.sku,
            producto_nombre: item.nombre,
            tipo: received.tipo === 'PUCHO' ? 'Pucho' : 'Completa',
            cajas: received.cajas,
            unidades: received.unidades,
            usado: true,
            destino_cierre: `Queda activo en almacén (${received.numero_contenedor || 'Contenedor verificado'})`
          })
        } else {
          const unido = item.tipo === 'PUCHO' ? puchoUnido(item.id_producto) : undefined
          rows.push({
            uid_tag: cleanUid,
            producto_sku: item.sku,
            producto_nombre: item.nombre,
            tipo: item.tipo === 'PUCHO' ? 'Pucho' : 'Completa',
            cajas: item.cajas,
            unidades: item.unidades,
            usado: false,
            motivo_no_uso: unido ? `Sus cajas se unieron a ${unido.uid_tag}, el pucho que ya estaba en el almacén` : 'Mercadería no llegó (Faltante de proveedor)',
            motivo_corto: unido ? `Se unió a ${unido.uid_tag} del almacén` : 'La mercadería no llegó',
            destino_cierre: isAlreadyLiquidated
              ? '» Código liberado para el sistema'
              : '» Se liberará el código para futuras órdenes'
          })
        }
      }
    }

    // B. Etiquetas de contingencia / reserva de Operaciones
    if (packingPlan?.etiquetas_reserva) {
      for (const res of packingPlan.etiquetas_reserva) {
        const cleanUid = res.uid_tag.trim().toUpperCase()
        if (seenUids.has(cleanUid)) continue
        seenUids.add(cleanUid)
        const received = receivedMap.get(cleanUid)

        if (received) {
          rows.push({
            uid_tag: cleanUid,
            producto_sku: received.sku,
            producto_nombre: 'Excedente rotulado en Operaciones',
            tipo: received.tipo === 'PUCHO' ? 'Pucho suelto' : 'Paleta completa',
            cajas: received.cajas,
            unidades: received.unidades,
            usado: true,
            destino_cierre: `Queda activo en almacén (${received.numero_contenedor || 'Contenedor verificado'})`
          })
        } else {
          rows.push({
            uid_tag: cleanUid,
            producto_sku: 'RESERVA',
            producto_nombre: 'Etiqueta de contingencia de Operaciones',
            tipo: 'Reserva',
            cajas: 0,
            unidades: 0,
            usado: false,
            motivo_no_uso: 'No se necesitó (Sin excedentes imprevistos)',
            motivo_corto: reservaUsada ? 'No hizo falta' : 'No hubo excedentes',
            destino_cierre: isAlreadyLiquidated
              ? '» Código liberado para el sistema'
              : '» Se liberará el código para futuras órdenes'
          })
        }
      }
    }

    // C. Cualquier código escaneado que no estuviese en el plan (por seguridad)
    for (const [uid, rec] of receivedMap.entries()) {
      if (!seenUids.has(uid)) {
        rows.push({
          uid_tag: uid,
          producto_sku: rec.sku,
          producto_nombre: 'Paleta ingresada adicional',
          tipo: rec.tipo,
          cajas: rec.cajas,
          unidades: rec.unidades,
          usado: true,
          destino_cierre: `Queda activo en almacén (${rec.numero_contenedor || 'Contenedor verificado'})`
        })
      }
    }

    return rows
  }, [packingPlan, receivedMap, isAlreadyLiquidated, receptionState.paletas_recibidas])

  // Códigos que se van a liberar
  const codigosALiberar = useMemo(() => {
    return codeAuditRows.filter((r) => !r.usado).map((r) => r.uid_tag)
  }, [codeAuditRows])

  const codigosUtilizadosCount = codeAuditRows.filter((r) => r.usado).length

  // Manejador de confirmación
  const handleConfirm = async () => {
    setErrorMsg(null)
    setIsSubmitting(true)
    try {
      await onConfirmLiquidation(dictamen, observaciones, codigosALiberar)
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al liquidar la recepción.')
      setIsSubmitting(false)
    }
  }

  const num = (n: number) => n.toLocaleString('es-PE')
  const DICTAMEN: Record<typeof dictamen, { titulo: string; tone: string }> = {
    COMPLETA: { titulo: 'Recepción completa', tone: 'is-success' },
    FALTANTES: { titulo: 'Recepción con faltantes', tone: 'is-warning' },
    SOBRANTES: { titulo: 'Recepción con sobrantes', tone: 'is-brand' }
  }
  const dict = DICTAMEN[dictamen]
  // Las órdenes recibidas antes de la migración 202611190002 no tienen paletas ligadas en la base
  const sinRegistroLocal =
    isAlreadyLiquidated &&
    receptionState.paletas_recibidas.length + (receptionState.items_recibidos?.length ?? 0) === 0 &&
    !receptionState.contenedor_confirmado

  // Resumen por producto (pedido frente a recibido, tags usados y por liberar)
  const porProducto = Array.from(
    (order.detalles ?? []).reduce((map, d) => {
      const prev = map.get(d.id_producto)
      if (prev) {
        prev.pedidas += Number(d.cantidad_pedida) || 0
        prev.lineas += 1
      } else {
        map.set(d.id_producto, {
          id: d.id_producto,
          sku: d.producto?.sku ?? '',
          nombre: d.producto?.nombre ?? d.producto?.sku ?? 'Producto',
          pedidas: Number(d.cantidad_pedida) || 0,
          lineas: 1
        })
      }
      return map
    }, new Map<number, { id: number; sku: string; nombre: string; pedidas: number; lineas: number }>()).values()
  ).map((p) => {
    const filas = codeAuditRows.filter((r) => r.producto_sku === p.sku)
    return {
      ...p,
      recibidas:
        receptionState.paletas_recibidas.filter((x) => x.id_producto === p.id).reduce((acc, x) => acc + x.unidades, 0) +
        (receptionState.items_recibidos ?? []).filter((x) => x.id_producto === p.id).reduce((acc, x) => acc + x.cantidad, 0),
      usados: filas.filter((r) => r.usado).length,
      liberar: filas.filter((r) => !r.usado).length
    }
  })
  const reservaSinUsar = codeAuditRows.filter((r) => !r.usado && r.producto_sku === 'RESERVA').length

  const tagsVisibles = codeAuditRows.filter((r) => (tagFilter === 'ALL' ? true : tagFilter === 'USADOS' ? r.usado : !r.usado))
  const fechaLiq = receptionState.fecha_liquidacion
    ? new Date(receptionState.fecha_liquidacion).toLocaleString('es-PE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : null

  return (
    <section className="rc-order rc-liq" aria-labelledby="rc-liq-title">
      <button type="button" className="link-back" onClick={onBack} disabled={isSubmitting}>
        Volver a la orden {order.numero_orden}
      </button>

      <header className="page-head">
        <div>
          <h1 id="rc-liq-title" className="page-title">
            {isAlreadyLiquidated ? `Acta de liquidación de ${order.numero_orden}` : `Liquidar la orden ${order.numero_orden}`}
          </h1>
          <ul className="pf-meta">
            <li>
              Contenedor{' '}
              {receptionState.numero_contenedor_seleccionado ?? <span className="loc-warn">sin registro</span>}
            </li>
            {fechaLiq && <li>Liquidada el {fechaLiq}</li>}
            <li>{order.proveedor?.nombre || order.proveedor?.razon_social || 'Sin proveedor'}</li>
          </ul>
        </div>
      </header>

      {errorMsg && (
        <div className="notice-bar is-danger" role="alert">
          <span>{errorMsg}</span>
          <button type="button" className="notice-bar-close" onClick={() => setErrorMsg(null)}>
            Cerrar
          </button>
        </div>
      )}

      {sinRegistroLocal ? (
        <p className="mi-alert is-warning" role="status">
          Esta orden se liquidó antes de que cada paleta quedara ligada a su orden, así que no hay acta en la base.
          Para ver lo que entró, consulta Inventario o el historial de Movimientos.
        </p>
      ) : (
      <>
      {/* Dictamen */}
      <section className={`rc-verdict ${dict.tone}`} aria-labelledby="rc-verdict-title">
        <p className="rc-verdict-label">{isAlreadyLiquidated ? 'Dictamen' : 'Dictamen según lo registrado'}</p>
        <h2 id="rc-verdict-title" className="rc-verdict-title">
          {dict.titulo}
        </h2>
        <p className="rc-verdict-text">
          Se pidieron <strong>{num(totalProyectado)}</strong> unidades y se recibieron <strong>{num(totalRecepcionado)}</strong>
          {diferencia === 0
            ? '.'
            : diferencia < 0
              ? `: faltan ${num(Math.abs(diferencia))}.`
              : `: sobran ${num(diferencia)}.`}
        </p>
      </section>

      <dl className="kpi-strip" aria-label="Balance de la orden">
        <div className="kpi">
          <dt className="kpi-label">Unidades pedidas</dt>
          <dd className="kpi-value">{num(totalProyectado)}</dd>
          <dd className="kpi-context">{(order.detalles ?? []).length} productos</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Unidades recibidas</dt>
          <dd className="kpi-value">{num(totalRecepcionado)}</dd>
          <dd className="kpi-context">
            En {num(receptionState.paletas_recibidas.length)} {receptionState.paletas_recibidas.length === 1 ? 'paleta' : 'paletas'}
            {(receptionState.items_recibidos?.length ?? 0) > 0
              ? ` y ${num(receptionState.items_recibidos?.length ?? 0)} ${
                  receptionState.items_recibidos?.length === 1 ? 'ingreso' : 'ingresos'
                } sin paleta`
              : ''}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Tags usados</dt>
          <dd className="kpi-value">{num(codigosUtilizadosCount)}</dd>
          <dd className="kpi-context">Quedan activos en el almacén</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">{isAlreadyLiquidated ? 'Tags liberados' : 'Tags por liberar'}</dt>
          <dd className="kpi-value">{num(codigosALiberar.length)}</dd>
          <dd className="kpi-context">Quedan libres para otras órdenes</dd>
        </div>
      </dl>

      {/* Por producto */}
      <section className="loc-panel" aria-labelledby="rc-liq-products">
        <h2 id="rc-liq-products" className="loc-panel-title">
          Por producto
        </h2>
        <div className="table-wrap">
          <table className="mp-table">
            <thead>
              <tr>
                <th scope="col">Producto</th>
                <th scope="col" className="num-col">
                  Pedidas
                </th>
                <th scope="col" className="num-col">
                  Recibidas
                </th>
                <th scope="col" className="num-col">
                  Diferencia
                </th>
                <th scope="col" className="num-col">
                  Tags usados
                </th>
                <th scope="col" className="num-col">
                  {isAlreadyLiquidated ? 'Liberados' : 'Por liberar'}
                </th>
              </tr>
            </thead>
            <tbody>
              {porProducto.map((p) => {
                const dif = p.recibidas - p.pedidas
                return (
                  <tr key={p.id}>
                    <td>
                      <span className="mp-main inv-name">{p.nombre}</span>
                      <span className="mp-sub">
                        {p.sku}
                        {p.lineas > 1 ? `, ${p.lineas} líneas en la orden` : ''}
                      </span>
                    </td>
                    <td className="num-col">{num(p.pedidas)}</td>
                    <td className="num-col">{num(p.recibidas)}</td>
                    <td className="num-col">
                      <span className={dif === 0 ? 'mv-qty is-success' : dif < 0 ? 'mv-qty is-warning' : 'mv-qty is-brand'}>
                        {dif === 0 ? 'Completo' : dif > 0 ? `+${num(dif)}` : `−${num(Math.abs(dif))}`}
                      </span>
                    </td>
                    <td className="num-col">{num(p.usados)}</td>
                    <td className="num-col">{num(p.liberar)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {reservaSinUsar > 0 && (
          <p className="rc-step-text">
            Además, {num(reservaSinUsar)} {reservaSinUsar === 1 ? 'tag de reserva no se usó' : 'tags de reserva no se usaron'} y{' '}
            {isAlreadyLiquidated ? 'se liberaron' : 'se liberarán'}.
          </p>
        )}
      </section>

      {/* Excedentes de la orden */}
      {excedentes.length > 0 && (
        <section className="loc-panel" aria-labelledby="rc-liq-exc">
          <header className="loc-panel-head">
            <h2 id="rc-liq-exc" className="loc-panel-title">
              Excedentes
            </h2>
          </header>
          <p className="rc-step-text">
            Las cajas de más en paleta. Las que siguen pendientes no están en el stock: cuando se suban al ERP,
            ingrésalas en Inventario.
          </p>
          <ul className="rc-excess-list">
            {excedentes.map((e) => {
              const prod = (order.detalles ?? []).find((d) => d.id_producto === e.id_producto)?.producto
              return (
                <li key={e.id_excedente}>
                  <span className="mp-main">{prod?.nombre ?? 'Producto'}</span>{' '}
                  <span className="mp-sub">
                    {num(e.cajas)} {e.cajas === 1 ? 'caja' : 'cajas'} ({num(e.unidades)} u)
                    {e.tags.length > 0 ? `, tags ${e.tags.join(', ')}` : ''}
                  </span>{' '}
                  <span className={`pf-level ${e.estado === 'INGRESADO' ? 'is-success' : 'is-warning'}`}>
                    {e.estado === 'INGRESADO' ? 'En el stock' : 'Pendiente de subir al ERP'}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {/* Tag por tag */}
      <section className="loc-panel" aria-labelledby="rc-liq-tags">
        <header className="loc-panel-head">
          <h2 id="rc-liq-tags" className="loc-panel-title">
            Tag por tag
          </h2>
          <div className="mp-segmented" role="group" aria-label="Filtrar tags">
            <button type="button" aria-pressed={tagFilter === 'LIBERAR'} onClick={() => { setTagFilter('LIBERAR'); setTagLimit(50) }}>
              {isAlreadyLiquidated ? 'Liberados' : 'Por liberar'} <span>{codigosALiberar.length}</span>
            </button>
            <button type="button" aria-pressed={tagFilter === 'USADOS'} onClick={() => { setTagFilter('USADOS'); setTagLimit(50) }}>
              Usados <span>{codigosUtilizadosCount}</span>
            </button>
            <button type="button" aria-pressed={tagFilter === 'ALL'} onClick={() => { setTagFilter('ALL'); setTagLimit(50) }}>
              Todos <span>{codeAuditRows.length}</span>
            </button>
          </div>
        </header>

        {tagsVisibles.length === 0 ? (
          <p className="pf-empty">No hay tags en este grupo.</p>
        ) : (
          <>
            <div className="table-wrap">
              <table className="mp-table">
                <thead>
                  <tr>
                    <th scope="col">Tag</th>
                    <th scope="col">Producto</th>
                    <th scope="col">Tipo</th>
                    <th scope="col" className="num-col">
                      Unidades
                    </th>
                    <th scope="col">Qué pasa</th>
                  </tr>
                </thead>
                <tbody>
                  {tagsVisibles.slice(0, tagLimit).map((r) => (
                    <tr key={r.uid_tag}>
                      <td>
                        <span className="sku-badge">{r.uid_tag}</span>
                      </td>
                      <td>
                        <span className="mp-main">{r.producto_sku === 'RESERVA' ? 'Reserva para excedentes' : r.producto_nombre}</span>
                        {r.producto_sku !== 'RESERVA' && <span className="mp-sub">{r.producto_sku}</span>}
                      </td>
                      <td>{r.tipo}</td>
                      <td className="num-col">{r.unidades > 0 ? num(r.unidades) : 'Sin dato'}</td>
                      <td>
                        {r.usado ? (
                          <span className="pf-level is-success">Queda activo</span>
                        ) : (
                          <>
                            <span className="pf-level is-warning">{isAlreadyLiquidated ? 'Liberado' : 'Se libera'}</span>
                            <span className="mp-sub">
                              {r.motivo_corto ?? (r.producto_sku === 'RESERVA' ? 'No hubo excedentes' : 'La mercadería no llegó')}
                            </span>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {tagsVisibles.length > tagLimit && (
              <button type="button" className="link-button rc-more" onClick={() => setTagLimit((n) => n + 100)}>
                Mostrar {num(Math.min(100, tagsVisibles.length - tagLimit))} más de {num(tagsVisibles.length - tagLimit)} restantes
              </button>
            )}
          </>
        )}
      </section>

      </>
      )}

      {/* Cierre */}
      {!sinRegistroLocal && (
      <section className="mi-step rc-close" aria-labelledby="rc-close-title">
        <h2 id="rc-close-title" className="mi-step-title">
          {isAlreadyLiquidated ? 'Observaciones' : 'Cerrar la recepción'}
        </h2>
        <label className="rc-notes">
          {isAlreadyLiquidated ? 'Registradas al liquidar' : 'Observaciones (opcional)'}
          <textarea
            rows={3}
            value={observaciones}
            readOnly={isAlreadyLiquidated}
            onChange={(e) => setObservaciones(e.target.value)}
            placeholder={isAlreadyLiquidated ? 'Sin observaciones.' : 'Ej. 2 cajas llegaron húmedas, se separaron para revisión.'}
          />
        </label>
        {!isAlreadyLiquidated && (
          <>
            <ul className="mv-effects">
              <li>La orden pasa a recibida y ya no se pueden registrar paletas.</li>
              <li>
                Se {codigosALiberar.length === 1 ? 'libera' : 'liberan'} {num(codigosALiberar.length)}{' '}
                {codigosALiberar.length === 1 ? 'tag que no se usó' : 'tags que no se usaron'}.
              </li>
              <li>No se puede deshacer.</li>
            </ul>
            <div>
              <button type="button" className="button" onClick={() => setConfirming(true)} disabled={isSubmitting}>
                Liquidar orden
              </button>
            </div>
          </>
        )}
      </section>
      )}

      {confirming && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="rc-liq-confirm">
          <div className="modal-window confirm-dialog">
            <h2 id="rc-liq-confirm" className="confirm-title">
              ¿Liquidar la orden {order.numero_orden}?
            </h2>
            <p className="confirm-text">
              {dict.titulo}: {num(totalRecepcionado)} de {num(totalProyectado)} unidades. Se liberan {num(codigosALiberar.length)} tags. No se
              puede deshacer.
            </p>
            <div className="confirm-actions">
              <button type="button" className="button secondary" onClick={() => setConfirming(false)} disabled={isSubmitting}>
                Cancelar
              </button>
              <button
                type="button"
                className="button"
                disabled={isSubmitting}
                onClick={async () => {
                  await handleConfirm()
                  setConfirming(false)
                }}
              >
                {isSubmitting ? 'Liquidando…' : 'Liquidar orden'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
