import { useEffect, useState, useMemo } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { WarehouseSelectorBar } from './inventory/WarehouseSelectorBar'
import type { Warehouse as InvWarehouse } from './inventory/types'
import { auditService } from '../services/auditService'
import type { AuditSession, PalletAuditReading, ProductAuditItem, ScanMethod } from '../types/audits'

type Warehouse = {
  id_almacen: number
  nombre: string
  tipo: string
  activo: boolean
}

type Props = {
  onBack: () => void
}

export function AuditsPage(_props: Props) {
  const { profile } = useAuth()
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [selectedWhId, setSelectedWhId] = useState<number | null>(null)
  const [auditHistory, setAuditHistory] = useState<AuditSession[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // Estado de la Auditoría Activa
  const [activeSession, setActiveSession] = useState<AuditSession | null>(null)
  const [auditProducts, setAuditProducts] = useState<ProductAuditItem[]>([])
  const [auditReadings, setAuditReadings] = useState<PalletAuditReading[]>([])

  // Navegación dentro de la auditoría: vista lista de productos vs vista detalle de producto
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null)

  // Escaneo manual/simulado
  const [scanInput, setScanInput] = useState('')
  const [scanMethod, setScanMethod] = useState<ScanMethod>('RFID')

  // Nota de confirmación al completar un producto
  const [confirmationNote, setConfirmationNote] = useState('')
  const [savingProductConfirm, setSavingProductConfirm] = useState(false)

  // Modal para Finalizar Auditoría
  const [showFinishModal, setShowFinishModal] = useState(false)
  const [generalObservations, setGeneralObservations] = useState('')
  const [finishingAudit, setFinishingAudit] = useState(false)
  const [confirmExit, setConfirmExit] = useState(false)

  // Cargar Almacenes e Historial
  const loadInitialData = async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const { data: whData } = await supabase
        .from('almacen')
        .select('id_almacen, nombre, tipo, activo')
        .eq('activo', true)
        .order('id_almacen')

      const whList = (whData as Warehouse[]) || []
      setWarehouses(whList)
      if (whList.length > 0 && selectedWhId === null) {
        setSelectedWhId(whList[0].id_almacen)
      }

      const history = await auditService.getAuditHistory(selectedWhId || undefined)
      setAuditHistory(history)
    } catch (err: any) {
      setErrorMsg(`Error inicializando auditorías: ${err.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadInitialData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Recargar historial al cambiar de almacén (cuando no hay auditoría en curso)
  useEffect(() => {
    if (selectedWhId && !activeSession) {
      void (async () => {
        const history = await auditService.getAuditHistory(selectedWhId)
        setAuditHistory(history)
      })()
    }
  }, [selectedWhId, activeSession])

  const selectedWarehouse = useMemo(() => {
    return warehouses.find((w) => w.id_almacen === selectedWhId)
  }, [warehouses, selectedWhId])

  // Iniciar una nueva auditoría
  async function handleStartAudit() {
    if (!selectedWhId || !selectedWarehouse) return

    setLoading(true)
    setErrorMsg(null)
    try {
      const res = await auditService.startAuditSession(
        selectedWhId,
        selectedWarehouse.nombre,
        undefined,
        profile?.nombre_completo ?? undefined
      )
      setActiveSession(res.session)
      setAuditProducts(res.products)
      setAuditReadings(res.readings)
      setSelectedProductId(null)
      setSuccessMsg(`Auditoría de ${selectedWarehouse.nombre} iniciada. Elige un producto para empezar.`)
    } catch (err: any) {
      setErrorMsg(`Error al iniciar auditoría: ${err.message}`)
    } finally {
      setLoading(false)
    }
  }

  // Producto actualmente seleccionado para auditar en detalle
  const currentProductItem = useMemo(() => {
    if (!selectedProductId) return null
    return auditProducts.find((p) => p.id_producto === selectedProductId) || null
  }, [auditProducts, selectedProductId])

  // Paletas del producto seleccionado
  const currentProductReadings = useMemo(() => {
    if (!selectedProductId) return []
    return auditReadings.filter((r) => r.id_producto === selectedProductId)
  }, [auditReadings, selectedProductId])

  // Verificar si todas las paletas de este producto ya fueron escaneadas
  const allPalletsScannedForCurrent = useMemo(() => {
    if (currentProductReadings.length === 0) return false
    return currentProductReadings.every((r) => r.leido)
  }, [currentProductReadings])

  // Registrar escaneo de paleta
  async function handleScanSubmit(e?: React.FormEvent, customCode?: string, customMethod?: ScanMethod) {
    if (e) e.preventDefault()
    if (!activeSession || !selectedProductId) return

    const codeToScan = customCode || scanInput
    const methodToUse = customMethod || scanMethod

    if (!codeToScan.trim()) return

    setErrorMsg(null)
    try {
      const res = await auditService.recordScan(
        activeSession.id_auditoria,
        selectedProductId,
        codeToScan,
        methodToUse
      )

      if (!res.reading) {
        setErrorMsg(`${codeToScan} no es una paleta esperada de este producto.`)
        return
      }

      // Actualizar estado local
      setAuditReadings((prev) =>
        prev.map((r) => (r.id_lectura === res.reading!.id_lectura ? res.reading! : r))
      )

      if (res.product) {
        setAuditProducts((prev) =>
          prev.map((p) => (p.id_producto === res.product!.id_producto ? res.product! : p))
        )
      }

      setScanInput('')
      setSuccessMsg(`Paleta ${res.reading.uid_tag} leída.`)
    } catch (err: any) {
      setErrorMsg(`Error al procesar lectura: ${err.message}`)
    }
  }

  // Confirmar y marcar el producto como AUDITADO con nota obligatoria
  async function handleConfirmProduct(e: React.FormEvent) {
    e.preventDefault()
    if (!activeSession || !selectedProductId) return
    if (!confirmationNote.trim()) {
      setErrorMsg('Escribe una nota para cerrar el producto.')
      return
    }

    setSavingProductConfirm(true)
    setErrorMsg(null)
    try {
      const updatedProduct = await auditService.confirmProductAudit(
        activeSession.id_auditoria,
        selectedProductId,
        confirmationNote
      )

      setAuditProducts((prev) =>
        prev.map((p) => (p.id_producto === updatedProduct.id_producto ? updatedProduct : p))
      )

      setSuccessMsg(`Producto ${updatedProduct.sku} cerrado.`)
      setConfirmationNote('')
      setSelectedProductId(null) // Volver a la lista general de productos
    } catch (err: any) {
      setErrorMsg(`Error al confirmar producto: ${err.message}`)
    } finally {
      setSavingProductConfirm(false)
    }
  }

  // Guardar y Finalizar la Auditoría (Parcial o Completa)
  async function handleFinishAudit() {
    if (!activeSession) return

    setFinishingAudit(true)
    setErrorMsg(null)
    try {
      const finished = await auditService.finishAudit(
        activeSession.id_auditoria,
        generalObservations
      )

      setSuccessMsg(
        `Auditoría cerrada como ${finished.estado === 'COMPLETADA' ? 'completa' : 'parcial'}: ${finished.productos_auditados} de ${finished.total_productos} productos, exactitud ${finished.porcentaje_eri} %.`
      )
      setActiveSession(null)
      setShowFinishModal(false)
      setSelectedProductId(null)
      setGeneralObservations('')

      // Recargar historial
      const history = await auditService.getAuditHistory(selectedWhId || undefined)
      setAuditHistory(history)
    } catch (err: any) {
      setErrorMsg(`Error al finalizar auditoría: ${err.message}`)
    } finally {
      setFinishingAudit(false)
    }
  }

  // Productos pendientes (para la alerta de guardado parcial)
  const pendingProductsCount = useMemo(() => {
    return auditProducts.filter((p) => p.estado === 'PENDIENTE').length
  }, [auditProducts])

  const num = (n: number) => n.toLocaleString('es-PE')
  const METODO: Record<ScanMethod, string> = { RFID: 'RFID', CODIGO_BARRAS: 'Código de barras', MANUAL: 'Manual' }
  const fecha = (iso: string) =>
    new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

  const completas = auditHistory.filter((a) => a.estado === 'COMPLETADA').length
  const parciales = auditHistory.filter((a) => a.estado === 'PARCIAL').length
  const eriPromedio = auditHistory.length > 0 ? auditHistory.reduce((acc, a) => acc + Number(a.porcentaje_eri || 0), 0) / auditHistory.length : null

  const pctPaletas =
    activeSession && activeSession.paletas_esperadas > 0
      ? Math.round((activeSession.paletas_auditadas / activeSession.paletas_esperadas) * 100)
      : 0

  const notices = (
    <>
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
    </>
  )

  /* ============================== SIN AUDITORÍA EN CURSO ============================== */
  if (!activeSession) {
    return (
      <section className="products-page au-page">
        <header className="page-head">
          <div>
            <h1 className="page-title">Auditorías</h1>
            <p className="page-lead">
              Lee las paletas de un almacén una por una y compara con lo que registra el sistema. El resultado es la
              exactitud del inventario (ERI).
            </p>
          </div>
          <div className="page-head-actions">
            <button type="button" className="button" onClick={handleStartAudit} disabled={loading || !selectedWhId}>
              {loading ? 'Preparando…' : 'Iniciar auditoría'}
            </button>
          </div>
        </header>

        {notices}

        {warehouses.length > 0 && (
          <WarehouseSelectorBar
            warehouses={warehouses as unknown as InvWarehouse[]}
            selectedWarehouseId={selectedWhId}
            onSelectWarehouse={(id) => setSelectedWhId(id)}
          />
        )}

        <dl className="kpi-strip" aria-label="Resumen de auditorías">
          <div className="kpi">
            <dt className="kpi-label">Auditorías</dt>
            <dd className="kpi-value">{num(auditHistory.length)}</dd>
            <dd className="kpi-context">En {selectedWarehouse?.nombre ?? 'este almacén'}</dd>
          </div>
          <div className="kpi">
            <dt className="kpi-label">Completas</dt>
            <dd className="kpi-value">{num(completas)}</dd>
            <dd className="kpi-context">Todos los productos revisados</dd>
          </div>
          <div className="kpi">
            <dt className="kpi-label">Parciales</dt>
            <dd className="kpi-value">{num(parciales)}</dd>
            <dd className="kpi-context">Cerradas con productos pendientes</dd>
          </div>
          <div className="kpi">
            <dt className="kpi-label">Exactitud promedio</dt>
            <dd className="kpi-value">
              {eriPromedio === null ? 'Sin dato' : `${eriPromedio.toLocaleString('es-PE', { maximumFractionDigits: 1 })} %`}
            </dd>
            <dd className="kpi-context">Paletas encontradas sobre esperadas</dd>
          </div>
        </dl>

        {loading ? (
          <p className="mp-state">Cargando auditorías…</p>
        ) : auditHistory.length === 0 ? (
          <div className="mp-state mp-state-empty">
            <p>
              Aún no hay auditorías en {selectedWarehouse?.nombre ?? 'este almacén'}. Al iniciar una, el sistema lista las
              paletas activas de cada producto para que las leas.
            </p>
          </div>
        ) : (
          <section className="loc-panel" aria-labelledby="au-history">
            <h2 id="au-history" className="loc-panel-title">
              Historial
            </h2>
            <div className="table-wrap">
              <table className="mp-table">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Auditor</th>
                    <th scope="col" className="num-col">
                      Productos
                    </th>
                    <th scope="col" className="num-col">
                      Paletas
                    </th>
                    <th scope="col" className="num-col">
                      Exactitud
                    </th>
                    <th scope="col">Estado</th>
                    <th scope="col">Observaciones</th>
                  </tr>
                </thead>
                <tbody>
                  {auditHistory.map((a) => {
                    const completa = a.estado === 'COMPLETADA'
                    return (
                      <tr key={a.id_auditoria}>
                        <td className="mv-date">{fecha(a.fecha_inicio)}</td>
                        <td>{a.usuario_nombre || 'Sin dato'}</td>
                        <td className="num-col">
                          {a.productos_auditados} de {a.total_productos}
                        </td>
                        <td className="num-col">
                          {a.paletas_auditadas} de {a.paletas_esperadas}
                        </td>
                        <td className="num-col">
                          <span className="inv-stock-value">{Number(a.porcentaje_eri).toLocaleString('es-PE')} %</span>
                        </td>
                        <td>
                          <span className={`pf-level ${completa ? 'is-success' : 'is-warning'}`}>{completa ? 'Completa' : 'Parcial'}</span>
                        </td>
                        <td className="au-notes">{a.observaciones || 'Sin observaciones'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </section>
    )
  }

  /* ============================== AUDITORÍA EN CURSO ============================== */
  return (
    <section className="products-page rc-order au-page">
      <button type="button" className="link-back" onClick={() => setConfirmExit(true)}>
        Salir de la auditoría
      </button>

      <header className="page-head">
        <div>
          <h1 className="page-title">Auditoría de {activeSession.almacen_nombre}</h1>
          <ul className="pf-meta">
            <li>
              <span className="pf-level is-brand">En curso</span>
            </li>
            <li>Iniciada el {fecha(activeSession.fecha_inicio)}</li>
            {activeSession.usuario_nombre && <li>{activeSession.usuario_nombre}</li>}
          </ul>
        </div>
        <div className="page-head-actions">
          <button type="button" className="button" onClick={() => setShowFinishModal(true)}>
            Cerrar auditoría
          </button>
        </div>
      </header>

      {notices}

      <dl className="kpi-strip is-3" aria-label="Avance de la auditoría">
        <div className="kpi">
          <dt className="kpi-label">Paletas leídas</dt>
          <dd className="kpi-value">{pctPaletas} %</dd>
          <dd className="kpi-meter" aria-hidden="true">
            <span className={`kpi-meter-fill${pctPaletas === 100 ? ' is-success' : ''}`} style={{ width: `${pctPaletas}%` }} />
          </dd>
          <dd className="kpi-context">
            {num(activeSession.paletas_auditadas)} de {num(activeSession.paletas_esperadas)}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Productos cerrados</dt>
          <dd className="kpi-value">
            {activeSession.productos_auditados} de {activeSession.total_productos}
          </dd>
          <dd className="kpi-context">Con nota de confirmación</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Productos pendientes</dt>
          <dd className="kpi-value">{num(pendingProductsCount)}</dd>
          <dd className="kpi-context">{pendingProductsCount > 0 ? 'Si cierras ahora, queda parcial' : 'Lista para cerrar completa'}</dd>
        </div>
      </dl>

      {selectedProductId && currentProductItem ? (
        /* ---------- Paleta por paleta de un producto ---------- */
        <>
          <section className="mi-step" aria-labelledby="au-product-title">
            <div className="mi-step-head">
              <div>
                <button type="button" className="link-back" onClick={() => setSelectedProductId(null)}>
                  Volver a la lista de productos
                </button>
                <h2 id="au-product-title" className="mi-step-title au-product-title">
                  {currentProductItem.nombre}
                </h2>
                <p className="rc-step-text">
                  {currentProductItem.sku}, {currentProductItem.paletas_leidas} de {currentProductItem.paletas_esperadas} paletas
                  leídas
                </p>
              </div>
              <span className={`pf-level ${currentProductItem.estado === 'AUDITADO' ? 'is-success' : 'is-warning'}`}>
                {currentProductItem.estado === 'AUDITADO' ? 'Cerrado' : 'Pendiente'}
              </span>
            </div>

            <form className="au-scan" onSubmit={(e) => void handleScanSubmit(e)}>
              <div className="mp-segmented" role="group" aria-label="Cómo se lee">
                {(['RFID', 'CODIGO_BARRAS', 'MANUAL'] as ScanMethod[]).map((m) => (
                  <button key={m} type="button" aria-pressed={scanMethod === m} onClick={() => setScanMethod(m)}>
                    {METODO[m]}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder={scanMethod === 'CODIGO_BARRAS' ? 'Escanea el código de barras' : 'Lee o escribe el tag'}
                aria-label="Tag o código de la paleta"
                autoFocus
                autoComplete="off"
                spellCheck={false}
              />
              <button type="submit" className="button" disabled={!scanInput.trim()}>
                Validar
              </button>
            </form>
          </section>

          <section className="loc-panel" aria-labelledby="au-readings">
            <h2 id="au-readings" className="loc-panel-title">
              Paletas esperadas
              <span className="tab-count">{currentProductReadings.length}</span>
            </h2>
            <div className="table-wrap">
              <table className="mp-table">
                <thead>
                  <tr>
                    <th scope="col">Estado</th>
                    <th scope="col">Tag</th>
                    <th scope="col">Dónde debería estar</th>
                    <th scope="col">Tipo</th>
                    <th scope="col" className="num-col">
                      Paquetes
                    </th>
                    <th scope="col">Lectura</th>
                    <th scope="col">
                      <span className="visually-hidden">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...currentProductReadings]
                    .sort((a, b) => Number(a.leido) - Number(b.leido))
                    .map((r) => (
                      <tr key={r.id_lectura}>
                        <td>
                          <span className={`pf-level ${r.leido ? 'is-success' : 'is-warning'}`}>{r.leido ? 'Leída' : 'Pendiente'}</span>
                        </td>
                        <td>
                          <span className="sku-badge">{r.uid_tag}</span>
                          {r.codigo_barras && r.codigo_barras !== r.uid_tag && <span className="mp-sub">{r.codigo_barras}</span>}
                        </td>
                        <td>
                          {r.tipo_ubicacion === 'CAMPO' ? <span className="inv-campo">Zona de campo</span> : r.codigo_ubicacion_esperada}
                        </td>
                        <td>{r.tipo_paleta === 'COMPLETO' ? 'Completa' : 'Pucho'}</td>
                        <td className="num-col">{r.cantidad_paquetes}</td>
                        <td className="mv-date">
                          {r.fecha_lectura
                            ? `${new Date(r.fecha_lectura).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}, ${METODO[r.metodo_lectura ?? 'MANUAL']}`
                            : 'Sin leer'}
                        </td>
                        <td className="inv-actions">
                          {!r.leido && (
                            <button
                              type="button"
                              className="btn-detail"
                              title="Registra la paleta como vista sin leer su tag"
                              onClick={() => void handleScanSubmit(undefined, r.uid_tag, 'MANUAL')}
                            >
                              Marcar vista
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>

          {allPalletsScannedForCurrent && currentProductItem.estado !== 'AUDITADO' && (
            <form className="mi-step au-confirm" onSubmit={handleConfirmProduct}>
              <h2 className="mi-step-title">Cerrar este producto</h2>
              <p className="rc-step-text">Se leyeron todas sus paletas. Deja una nota sobre lo que viste para cerrarlo.</p>
              <label className="rc-notes">
                Nota de confirmación
                <textarea
                  required
                  rows={2}
                  value={confirmationNote}
                  onChange={(e) => setConfirmationNote(e.target.value)}
                  placeholder="Ej. Estiba conforme, embalaje intacto."
                />
              </label>
              <div>
                <button type="submit" className="button" disabled={savingProductConfirm || !confirmationNote.trim()}>
                  {savingProductConfirm ? 'Guardando…' : 'Cerrar producto'}
                </button>
              </div>
            </form>
          )}
        </>
      ) : (
        /* ---------- Lista de productos ---------- */
        <section className="mi-step" aria-labelledby="au-products">
          <h2 id="au-products" className="mi-step-title">
            Productos a auditar
            <span className="tab-count">{auditProducts.length}</span>
          </h2>
          <p className="rc-step-text">Audita un producto a la vez: lee sus paletas y ciérralo con una nota.</p>
          <ul className="rc-lines">
            {[...auditProducts]
              .sort((a, b) => Number(a.estado === 'AUDITADO') - Number(b.estado === 'AUDITADO'))
              .map((p) => {
                const cerrado = p.estado === 'AUDITADO'
                const pct = p.paletas_esperadas > 0 ? Math.round((p.paletas_leidas / p.paletas_esperadas) * 100) : 0
                return (
                  <li key={p.id_producto} className="rc-line">
                    <div className="mc-row-body">
                      <span className="mc-row-name">{p.nombre}</span>
                      <span className="mc-row-desc">
                        {p.sku}
                        {p.nota_confirmacion ? `. Nota: ${p.nota_confirmacion}` : ''}
                      </span>
                    </div>
                    <div className="rc-progress">
                      <div className="rc-progress-top">
                        <span>
                          <strong>{p.paletas_leidas}</strong> de {p.paletas_esperadas} paletas
                        </span>
                        <span className={`pf-level ${cerrado ? 'is-success' : pct > 0 ? 'is-brand' : ''}`}>
                          {cerrado ? 'Cerrado' : pct === 100 ? 'Falta la nota' : pct > 0 ? 'En curso' : 'Pendiente'}
                        </span>
                      </div>
                      <span className="kpi-meter rc-meter" aria-hidden="true">
                        <span className={`kpi-meter-fill${cerrado ? ' is-success' : ''}`} style={{ width: `${pct}%` }} />
                      </span>
                    </div>
                    <div className="mc-row-actions">
                      <button type="button" className="btn-detail" onClick={() => setSelectedProductId(p.id_producto)}>
                        {cerrado ? 'Revisar' : 'Auditar'}
                      </button>
                    </div>
                  </li>
                )
              })}
          </ul>
        </section>
      )}

      {/* Cerrar auditoría */}
      {showFinishModal && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="au-finish-title">
          <div className="modal-window confirm-dialog">
            <h2 id="au-finish-title" className="confirm-title">
              {pendingProductsCount > 0 ? 'Cerrar la auditoría como parcial' : 'Cerrar la auditoría'}
            </h2>
            <p className="confirm-text">
              {pendingProductsCount > 0
                ? `Quedan ${pendingProductsCount} ${pendingProductsCount === 1 ? 'producto' : 'productos'} sin cerrar. Se guarda como parcial y queda en el historial.`
                : 'Todos los productos están cerrados. Se guarda como completa.'}
            </p>
            <label className="rc-notes">
              Observaciones (opcional)
              <textarea
                rows={3}
                value={generalObservations}
                onChange={(e) => setGeneralObservations(e.target.value)}
                placeholder="Estado de los racks, novedades o por qué se cierra parcial."
              />
            </label>
            <div className="confirm-actions">
              <button type="button" className="button secondary" onClick={() => setShowFinishModal(false)} disabled={finishingAudit}>
                Seguir auditando
              </button>
              <button type="button" className="button" onClick={handleFinishAudit} disabled={finishingAudit}>
                {finishingAudit ? 'Guardando…' : 'Cerrar auditoría'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Salir sin cerrar */}
      {confirmExit && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="au-exit-title">
          <div className="modal-window confirm-dialog">
            <h2 id="au-exit-title" className="confirm-title">
              ¿Salir sin cerrar la auditoría?
            </h2>
            <p className="confirm-text">
              Las lecturas de esta auditoría no se guardan en el historial hasta que la cierres, y no podrás retomarla
              desde esta pantalla.
            </p>
            <div className="confirm-actions">
              <button type="button" className="button secondary" onClick={() => setConfirmExit(false)}>
                Seguir auditando
              </button>
              <button
                type="button"
                className="button danger"
                onClick={() => {
                  setConfirmExit(false)
                  setActiveSession(null)
                  setSelectedProductId(null)
                  setSuccessMsg(null)
                }}
              >
                Salir sin cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
