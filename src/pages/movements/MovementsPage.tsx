import { useState, useEffect, useMemo, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../auth/AuthProvider'
import { locationService } from '../../services/locationService'
import { destinoSalidaService, type DestinoSalida } from '../../services/destinoSalidaService'
import type { PalletRecord } from '../../types/locations'
import type {
  Warehouse,
  MovementLog,
  MovementsSummary,
  MovementTab,
  DestinationMode,
  TipoSalida
} from './types'
import { WarehouseSelectorBar } from '../inventory/WarehouseSelectorBar'
import type { Warehouse as InvWarehouse } from '../inventory/types'
import { MovementsKpiStrip } from './MovementsKpiStrip'
import { claseMovimiento } from './clasificacion'
import { TransferOrDispatchSubView } from './subviews/TransferOrDispatchSubView'
import { ActivePalletsSubView } from './subviews/ActivePalletsSubView'
import { MovementHistorySubView } from './subviews/MovementHistorySubView'
import { MovementDetailModal } from './modals/MovementDetailModal'
import { WhatsAppReportModal, type ReporteEnvio } from './modals/WhatsAppReportModal'

export function MovementsPage({ onGoToDestinations }: { onBack?: () => void; onGoToDestinations?: () => void }) {
  const { profile } = useAuth()
  const isAdmin = Boolean(profile?.roles.includes('ADMINISTRADOR'))
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<number | null>(null)
  const [activePallets, setActivePallets] = useState<PalletRecord[]>([])
  const [movements, setMovements] = useState<MovementLog[]>([])
  const [destinosSalida, setDestinosSalida] = useState<DestinoSalida[]>([])

  const [loading, setLoading] = useState(true)
  const [loadingPallets, setLoadingPallets] = useState(false)
  const [currentTab, setCurrentTab] = useState<MovementTab>('operar')

  // Formulario unificado de movimiento
  const [selectedPalletId, setSelectedPalletId] = useState<string>('')
  const [destinationMode, setDestinationMode] = useState<DestinationMode>('SEDE')
  const [targetWarehouseId, setTargetWarehouseId] = useState<string>('')
  const [destinoSalidaId, setDestinoSalidaId] = useState<string>('')
  const [tipoSalida, setTipoSalida] = useState<TipoSalida>('VENTA_CLIENTE')
  const [destinatario, setDestinatario] = useState('')
  const [documentoRef, setDocumentoRef] = useState('')
  const [motivo, setMotivo] = useState('')
  const [dispatchUnits, setDispatchUnits] = useState<string>('')
  const [executing, setExecuting] = useState(false)

  // Mensajes de estado
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Modal de auditoría de detalle de movimiento
  const [inspectedMovement, setInspectedMovement] = useState<MovementLog | null>(null)
  // Reporte por WhatsApp del último movimiento (prueba; la foto no se guarda)
  const [reporteWhatsApp, setReporteWhatsApp] = useState<ReporteEnvio | null>(null)

  // Cargar almacenes activos
  async function loadWarehouses() {
    setLoading(true)
    setErrorMsg(null)
    const { data, error } = await supabase
      .from('almacen')
      .select('id_almacen, nombre, tipo, capacidad_m3, activo, prefijo_rfid')
      .eq('activo', true)
      .order('nombre')

    if (error) {
      setErrorMsg(`Error cargando almacenes: ${error.message}`)
      setLoading(false)
      return
    }

    const list = (data as Warehouse[]) || []
    setWarehouses(list)
    if (list.length > 0 && !selectedWarehouseId) {
      setSelectedWarehouseId(list[0].id_almacen)
    }
    setLoading(false)
  }

  // Cargar paletas y bitácora de movimientos
  async function loadWarehouseData(whId: number) {
    setLoadingPallets(true)
    setErrorMsg(null)

    // 1. Paletas activas en la sede
    try {
      const pList = await locationService.getWarehousePallets(whId)
      setActivePallets(pList)
    } catch {
      setActivePallets([])
    }

    // 2. Historial de movimientos
    const { data: movData, error: movErr } = await supabase
      .from('movimiento')
      .select(`
        id_movimiento,
        tipo,
        cantidad_afectada,
        fecha_hora,
        motivo,
        destino_almacen,
        producto ( sku, nombre, clasificacion_abc, unidad_medida ),
        destino:destino_almacen ( nombre ),
        destino_salida:id_destino_salida ( nombre ),
        etiqueta_rfid ( uid_tag ),
        usuario ( nombre_completo )
      `)
      .order('fecha_hora', { ascending: false })
      .limit(60)

    if (!movErr && movData) {
      setMovements(movData as unknown as MovementLog[])
    }

    setLoadingPallets(false)
  }

  useEffect(() => {
    void loadWarehouses()
    destinoSalidaService
      .listar()
      .then((l) => setDestinosSalida(l.filter((d) => d.activo)))
      .catch(() => setDestinosSalida([]))
  }, [])

  useEffect(() => {
    if (selectedWarehouseId !== null) {
      void loadWarehouseData(selectedWarehouseId)
      setSelectedPalletId('')
      const dests = warehouses.filter((w) => w.id_almacen !== selectedWarehouseId)
      setTargetWarehouseId(dests.length > 0 ? String(dests[0].id_almacen) : '')
      setDestinatario('')
      setDocumentoRef('')
      setMotivo('')
    }
  }, [selectedWarehouseId, warehouses])

  const selectedWarehouse = warehouses.find((w) => w.id_almacen === selectedWarehouseId) || null
  const availableDestinations = warehouses.filter((w) => w.id_almacen !== selectedWarehouseId)

  // Paleta seleccionada en el formulario
  const currentPallet = useMemo(() => {
    if (!selectedPalletId) return null
    return activePallets.find((p) => String(p.id_etiqueta) === selectedPalletId) || null
  }, [selectedPalletId, activePallets])

  // Al elegir una paleta, la cantidad de salida parte del total de la paleta
  function selectPallet(id: string) {
    setSelectedPalletId(id)
    const p = activePallets.find((x) => String(x.id_etiqueta) === id)
    setDispatchUnits(p ? String(p.cantidad_actual || p.cantidad_paquetes || 1) : '')
  }

  // Si la opción elegida no está disponible (sin otro almacén o sin destinos), se usa la siguiente que sí lo está
  const effectiveMode: DestinationMode =
    destinationMode === 'INTERNAL' && availableDestinations.length === 0
      ? destinosSalida.length > 0
        ? 'SEDE'
        : 'OUTSIDE'
      : destinationMode === 'SEDE' && destinosSalida.length === 0
        ? 'OUTSIDE'
        : destinationMode

  // Resumen métrico para el KPI strip
  const summary: MovementsSummary = useMemo(() => {
    // Misma clasificación que el historial: un traslado se cuenta una vez (su salida)
    const clases = movements.map((m) => ({ m, c: claseMovimiento(m) }))
    const salidas = clases.filter((x) => x.c === 'SALIDA')
    const envios = clases.filter((x) => x.c === 'ENVIO')
    return {
      totalPaletas: activePallets.length,
      totalTransferencias: clases.filter((x) => x.c === 'TRASLADO_SALE').length,
      totalSalidas: salidas.length,
      totalEnvios: envios.length,
      totalUnidadesMovidas: [...salidas, ...envios].reduce((acc, x) => acc + (Number(x.m.cantidad_afectada) || 0), 0)
    }
  }, [activePallets, movements])

  // Transición directa al seleccionar una paleta desde la pestaña "paletas"
  const handleSelectPalletFromList = (palletId: string) => {
    selectPallet(palletId)
    setCurrentTab('operar')
  }

  // Ejecución del movimiento (Transferencia o Salida externa)
  async function handleExecuteMovement(e: FormEvent) {
    e.preventDefault()
    if (!selectedWarehouseId || !currentPallet) {
      setErrorMsg('Elige la paleta que vas a mover.')
      return
    }

    setExecuting(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    const producto = currentPallet.producto?.nombre ?? 'Producto sin nombre'

    try {
      if (effectiveMode === 'INTERNAL') {
        // --- CASO A: TRANSFERENCIA ENTRE ÁREAS INTERNAS ---
        const targetWhId = parseInt(targetWarehouseId)
        if (!targetWhId) {
          throw new Error('Selecciona el almacén o área interna de destino.')
        }

        const targetWh = warehouses.find((w) => w.id_almacen === targetWhId)
        const finalMotivo = motivo.trim() || `Transferencia a ${targetWh?.nombre || 'otra sede'}`

        const res = await locationService.transferPallet(
          currentPallet.uid_tag,
          selectedWarehouseId,
          targetWhId,
          finalMotivo
        )

        let msg = `Paleta ${currentPallet.uid_tag} trasladada a ${targetWh?.nombre}. Su tag nuevo es ${res.uid_destino}.`
        if (res.uid_pucho_restante) {
          msg += ` El pucho restante quedó con el tag ${res.uid_pucho_restante}.`
        }
        if (res.alerta_generada) {
          msg += ' Se completó una paleta entera: verifícala en el almacén de destino.'
        }

        setSuccessMsg(msg)
        setReporteWhatsApp({
          producto,
          unidades:
            Number(res.unidades_transferidas) ||
            Number(currentPallet.cantidad_actual) ||
            Number(currentPallet.cantidad_paquetes) ||
            1
        })
      } else {
        // --- CASO B: ENVÍO A UNA SEDE (solo se anota) O SALIDA FUERA DE LA EMPRESA ---
        const esSede = effectiveMode === 'SEDE'
        const destinoSel = esSede ? destinosSalida.find((d) => String(d.id_destino) === destinoSalidaId) : undefined
        if (esSede && !destinoSel) {
          throw new Error('Elige a qué sede o área va la paleta.')
        }
        const totalUnits = Number(currentPallet.cantidad_actual) || Number(currentPallet.cantidad_paquetes) || 1
        const requestedUnits = Number(dispatchUnits) || totalUnits
        const units = Math.max(1, Math.min(requestedUnits, totalUnits))
        const cajas = Number(currentPallet.cantidad_paquetes) || 1

        const res = await locationService.dispatchPalletOutside({
          palletId: currentPallet.id_etiqueta,
          uidTag: currentPallet.uid_tag,
          warehouseId: selectedWarehouseId,
          productId: currentPallet.id_producto,
          units,
          cajas,
          tipoSalida: esSede ? 'ENVIO_SEDE' : tipoSalida,
          destinatario: esSede ? undefined : destinatario.trim() || undefined,
          documento: documentoRef.trim() || undefined,
          motivo: motivo.trim() || (destinoSel ? `Envío a ${destinoSel.nombre}` : 'Salida definitiva fuera de la empresa'),
          destinoSalida: destinoSel ? { id: destinoSel.id_destino, nombre: destinoSel.nombre } : undefined
        })

        setSuccessMsg(res.mensaje)
        setReporteWhatsApp({ producto, unidades: units })
      }

      // Limpiar formulario y recargar datos de la sede
      setSelectedPalletId('')
      setTargetWarehouseId('')
      setDestinatario('')
      setDocumentoRef('')
      setMotivo('')
      await loadWarehouseData(selectedWarehouseId)
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo registrar el movimiento.')
    } finally {
      setExecuting(false)
    }
  }

  if (loading) {
    return <p className="mp-state">Cargando almacenes y movimientos…</p>
  }

  const tabs: { id: MovementTab; label: string; count?: number }[] = [
    { id: 'operar', label: 'Mover o dar salida' },
    { id: 'paletas', label: 'Paletas', count: activePallets.length },
    { id: 'historial', label: 'Historial', count: movements.length }
  ]

  return (
    <section className="products-page mv-page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Movimientos</h1>
          <p className="page-lead">
            Envía paletas a Store, Abastecimiento u otra sede, trasládalas entre almacenes o regístralas cuando salen de la
            empresa. Todo queda en el kardex.
          </p>
        </div>
        <div className="page-head-actions">
          <button
            className="button secondary"
            type="button"
            disabled={!selectedWarehouseId || loadingPallets}
            onClick={() => selectedWarehouseId && void loadWarehouseData(selectedWarehouseId)}
          >
            {loadingPallets ? 'Actualizando…' : 'Actualizar'}
          </button>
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
      {successMsg && (
        <div className="notice-bar is-success" role="status">
          <span>{successMsg}</span>
          <button type="button" className="notice-bar-close" onClick={() => setSuccessMsg(null)}>
            Cerrar
          </button>
        </div>
      )}

      {warehouses.length === 0 ? (
        <div className="mp-state mp-state-empty">
          <p>No hay almacenes activos. Regístralos en Inventario, pestaña Configuración.</p>
        </div>
      ) : (
        <>
          <WarehouseSelectorBar
            warehouses={warehouses as InvWarehouse[]}
            selectedWarehouseId={selectedWarehouseId}
            onSelectWarehouse={setSelectedWarehouseId}
          />

          <MovementsKpiStrip
            summary={summary}
            activeWarehouseName={selectedWarehouse?.nombre}
            sampleSize={movements.length}
          />

          <nav className="module-tabs" aria-label="Secciones de movimientos">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                className={currentTab === t.id ? 'active' : ''}
                aria-current={currentTab === t.id ? 'page' : undefined}
                onClick={() => setCurrentTab(t.id)}
              >
                {t.label}
                {t.count !== undefined && <span className="tab-count">{t.count}</span>}
              </button>
            ))}
          </nav>

          {currentTab === 'operar' && (
            <TransferOrDispatchSubView
              selectedWarehouse={selectedWarehouse}
              availableDestinations={availableDestinations}
              destinosSalida={destinosSalida}
              destinoSalidaId={destinoSalidaId}
              onChangeDestinoSalidaId={setDestinoSalidaId}
              onGoToDestinations={isAdmin ? onGoToDestinations : undefined}
              activePallets={activePallets}
              selectedPalletId={selectedPalletId}
              onSelectPalletId={selectPallet}
              destinationMode={effectiveMode}
              onChangeDestinationMode={setDestinationMode}
              targetWarehouseId={targetWarehouseId}
              onChangeTargetWarehouseId={setTargetWarehouseId}
              tipoSalida={tipoSalida}
              onChangeTipoSalida={setTipoSalida}
              destinatario={destinatario}
              onChangeDestinatario={setDestinatario}
              documentoRef={documentoRef}
              onChangeDocumentoRef={setDocumentoRef}
              motivo={motivo}
              onChangeMotivo={setMotivo}
              dispatchUnits={dispatchUnits}
              onChangeDispatchUnits={setDispatchUnits}
              executing={executing}
              onSubmit={handleExecuteMovement}
            />
          )}

          {currentTab === 'paletas' && (
            <ActivePalletsSubView
              warehouseName={selectedWarehouse?.nombre}
              pallets={activePallets}
              loading={loadingPallets}
              onSelectPalletForOperation={handleSelectPalletFromList}
            />
          )}

          {currentTab === 'historial' && (
            <MovementHistorySubView movements={movements} onInspectMovement={setInspectedMovement} />
          )}
        </>
      )}

      <MovementDetailModal movement={inspectedMovement} onClose={() => setInspectedMovement(null)} />
      <WhatsAppReportModal reporte={reporteWhatsApp} onClose={() => setReporteWhatsApp(null)} />
    </section>
  )
}
