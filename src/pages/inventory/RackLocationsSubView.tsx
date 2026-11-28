import { useEffect, useState, useMemo } from 'react'
import { BuscadorOpciones } from '../../components/BuscadorOpciones'
import { locationService } from '../../services/locationService'
import type { LocationType, PalletRecord, RackCell, WarehouseLane } from '../../types/locations'
import { capitalizar } from '../products/empaque'

type ProductOption = {
  id_producto: number
  sku: string
  nombre: string
  unidades_por_caja: number
  cajas_por_paleta: number
  modo_manejo?: string
  ubicacion_permitida?: 'CAMPO' | 'RACK' | 'AMBAS'
}

type Props = {
  warehouseId: number
  warehouseName: string
  products: ProductOption[]
}

export function RackLocationsSubView({ warehouseId, warehouseName, products }: Props) {
  const [lanes, setLanes] = useState<WarehouseLane[]>([])
  const [cells, setCells] = useState<RackCell[]>([])
  const [pallets, setPallets] = useState<PalletRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // Modal para Configurar Carril Drive-In
  const [showLaneModal, setShowLaneModal] = useState(false)
  const [modalLaneCode, setModalLaneCode] = useState('C01')
  const [modalLaneName, setModalLaneName] = useState('Carril 01')
  const [modalLevels, setModalLevels] = useState<{ numero_nivel: number; capacidad_paletas: number }[]>([
    { numero_nivel: 1, capacidad_paletas: 5 },
    { numero_nivel: 2, capacidad_paletas: 5 },
    { numero_nivel: 3, capacidad_paletas: 4 }
  ])
  const [savingLane, setSavingLane] = useState(false)
  const [resettingLaneId, setResettingLaneId] = useState<number | null>(null)

  // Modal para ubicar una paleta existente: solo se escanea su tag
  const [showAssignModal, setShowAssignModal] = useState(false)
  const [targetCell, setTargetCell] = useState<RackCell | null>(null)
  const [tagInput, setTagInput] = useState('')
  const [assignProduct, setAssignProduct] = useState('')
  const [assignError, setAssignError] = useState<string | null>(null)
  const [savingAssign, setSavingAssign] = useState(false)

  const [palletSearch, setPalletSearch] = useState('')
  const [activeTab, setActiveTab] = useState<'mapa' | 'paletas'>('mapa')

  // Mapa compacto de carriles: búsqueda, filtro y carril seleccionado
  const [laneQuery, setLaneQuery] = useState('')
  const [laneFilter, setLaneFilter] = useState<'TODOS' | 'CON_ESPACIO' | 'LLENOS' | 'VACIOS'>('TODOS')
  const [selectedLaneId, setSelectedLaneId] = useState<number | null>(null)

  // Confirmación de acciones que liberan ubicaciones
  const [confirm, setConfirm] = useState<{ title: string; text: string; confirmLabel: string; run: () => Promise<void> } | null>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)

  // Cargar datos al cambiar de almacén
  const loadData = async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const [lData, cData, pData] = await Promise.all([
        locationService.getWarehouseLanes(warehouseId),
        locationService.getWarehouseCells(warehouseId),
        locationService.getWarehousePallets(warehouseId)
      ])
      setLanes(lData)
      setCells(cData)
      setPallets(pData)
    } catch (err: any) {
      setErrorMsg(`Error cargando ubicaciones: ${err.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouseId])

  // Cerrar modales con tecla Escape
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setShowAssignModal(false)
        setShowLaneModal(false)
        setConfirm(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Celdas agrupadas por carril y nivel para la visualización gráfica
  const rackCells = useMemo(() => {
    return cells.filter((c) => c.tipo_ubicacion === 'RACK')
  }, [cells])

  // Resumen por carril para el mapa compacto (niveles de arriba hacia abajo, posiciones P01 → frente)
  const laneSummaries = useMemo(() => {
    return lanes.map((lane) => {
      const niveles = [...lane.niveles]
        .sort((a, b) => b.numero_nivel - a.numero_nivel)
        .map((lvl) => ({
          nivel: lvl,
          celdas: rackCells
            .filter((c) => c.id_carril === lane.id_carril && c.id_nivel === lvl.id_nivel)
            .sort((a, b) => (a.posicion_fondo || 0) - (b.posicion_fondo || 0))
        }))
      const todas = niveles.flatMap((n) => n.celdas)
      const ocupadas = todas.filter((c) => c.paleta_ocupante)
      const textoBusqueda = [
        lane.codigo_carril,
        lane.nombre,
        ...ocupadas.flatMap((c) => [c.paleta_ocupante!.producto_sku, c.paleta_ocupante!.producto_nombre, c.paleta_ocupante!.uid_tag])
      ]
        .join(' ')
        .toUpperCase()
      const conteo = new Map<string, number>()
      for (const c of ocupadas) {
        const k = c.paleta_ocupante!.producto_sku || c.paleta_ocupante!.producto_nombre
        conteo.set(k, (conteo.get(k) || 0) + 1)
      }
      const principal = [...conteo.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
      return {
        lane,
        niveles,
        total: todas.length,
        ocupadas: ocupadas.length,
        puchos: ocupadas.filter((c) => c.paleta_ocupante!.tipo_paleta === 'PUCHO').length,
        principal,
        productosDistintos: conteo.size,
        textoBusqueda
      }
    })
  }, [lanes, rackCells])

  const visibleLaneSummaries = useMemo(() => {
    return laneSummaries.filter((s) => {
      if (laneFilter === 'CON_ESPACIO') return s.ocupadas < s.total
      if (laneFilter === 'LLENOS') return s.total > 0 && s.ocupadas === s.total
      if (laneFilter === 'VACIOS') return s.ocupadas === 0
      return true
    })
  }, [laneSummaries, laneFilter])

  const laneQueryUpper = laneQuery.trim().toUpperCase()
  const laneMatches = (s: (typeof laneSummaries)[number]) => !laneQueryUpper || s.textoBusqueda.includes(laneQueryUpper)
  const matchingLaneCount = laneQueryUpper ? visibleLaneSummaries.filter(laneMatches).length : visibleLaneSummaries.length

  const selectedLane = useMemo(() => {
    return lanes.find((l) => l.id_carril === selectedLaneId) ?? visibleLaneSummaries[0]?.lane ?? lanes[0] ?? null
  }, [lanes, selectedLaneId, visibleLaneSummaries])

  const campoCells = useMemo(() => {
    return (
      cells.find((c) => c.tipo_ubicacion === 'CAMPO' || c.codigo_ubicacion?.includes('CAMPO')) || {
        id_celda: 9999 + warehouseId,
        id_almacen: warehouseId,
        tipo_ubicacion: 'CAMPO' as LocationType,
        id_carril: null,
        id_nivel: null,
        posicion_fondo: null,
        codigo_ubicacion: `ALM${warehouseId}-CAMPO`,
        descripcion: 'Zona de Piso / Estiba Libre para Productos Sobredimensionados',
        activo: true,
        paleta_ocupante: null
      }
    )
  }, [cells, warehouseId])

  const campoPallets = useMemo(() => {
    return pallets.filter(
      (p) =>
        p.tipo_ubicacion === 'CAMPO' ||
        p.codigo_ubicacion?.includes('CAMPO') ||
        (campoCells && Number(p.id_celda) === Number(campoCells.id_celda)) ||
        Number(p.id_celda) === 9999 + warehouseId ||
        p.notas === 'ZONA_CAMPO' ||
        p.notas?.toUpperCase().includes('CAMPO')
    )
  }, [pallets, campoCells, warehouseId])

  const unassignedPallets = useMemo(() => {
    return pallets.filter((p) => {
      if (p.tipo_ubicacion === 'CAMPO' || p.codigo_ubicacion?.includes('CAMPO')) return false
      if (campoCells && Number(p.id_celda) === Number(campoCells.id_celda)) return false
      if (Number(p.id_celda) === 9999 + warehouseId) return false
      if (p.notas === 'ZONA_CAMPO' || p.notas?.toUpperCase().includes('CAMPO')) return false
      return !p.id_celda
    })
  }, [pallets, campoCells, warehouseId])

  // Destino de la ventana de ubicar
  const isTargetRack = targetCell?.tipo_ubicacion === 'RACK'
  const isTargetCampo = targetCell?.tipo_ubicacion === 'CAMPO' || targetCell?.codigo_ubicacion?.includes('CAMPO')

  // Paletas que se pueden elegir en la ventana de ubicar, agrupadas y filtrables por producto
  const assignGroups = useMemo(
    () =>
      [
        { titulo: 'Sin ubicar', lista: unassignedPallets },
        ...(isTargetRack ? [{ titulo: 'En zona de campo', lista: campoPallets }] : [])
      ].filter((g) => g.lista.length > 0),
    [unassignedPallets, campoPallets, isTargetRack]
  )

  const assignProductOptions = useMemo(() => {
    const map = new Map<string, { id: string; nombre: string; sku: string; count: number }>()
    for (const g of assignGroups) {
      for (const p of g.lista) {
        const id = String(p.id_producto)
        const actual = map.get(id)
        if (actual) actual.count += 1
        else map.set(id, { id, nombre: p.producto?.nombre ?? 'Sin producto', sku: p.producto?.sku ?? '', count: 1 })
      }
    }
    return [...map.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [assignGroups])

  const assignGroupsVisibles = useMemo(
    () =>
      assignGroups
        .map((g) => ({
          ...g,
          lista: (assignProduct ? g.lista.filter((p) => String(p.id_producto) === assignProduct) : g.lista)
            .slice()
            .sort((a, b) => a.uid_tag.localeCompare(b.uid_tag, 'es', { numeric: true }))
        }))
        .filter((g) => g.lista.length > 0),
    [assignGroups, assignProduct]
  )
  // Con un producto elegido se muestran todas sus paletas; sin filtro, solo las primeras
  const assignTope = assignProduct ? Infinity : 12

  const campoIds = useMemo(() => new Set(campoPallets.map((p) => p.id_etiqueta)), [campoPallets])
  const ubicacionDe = (p: PalletRecord) =>
    campoIds.has(p.id_etiqueta)
      ? 'Zona de campo'
      : p.id_celda
        ? p.codigo_ubicacion || cells.find((c) => Number(c.id_celda) === Number(p.id_celda))?.codigo_ubicacion || 'Rack'
        : null

  // La paleta se identifica solo por su tag (o código de barras): de ahí salen producto, tipo y paquetes
  const tagBuscado = tagInput.trim().toUpperCase()
  const paletaEncontrada = useMemo(() => {
    if (!tagBuscado) return null
    return (
      pallets.find(
        (p) => p.uid_tag.toUpperCase() === tagBuscado || (p.codigo_barras || '').toUpperCase() === tagBuscado
      ) ?? null
    )
  }, [pallets, tagBuscado])

  const productoEncontrado = useMemo(
    () => (paletaEncontrada ? products.find((pr) => pr.id_producto === paletaEncontrada.id_producto) ?? null : null),
    [paletaEncontrada, products]
  )

  const soloCampo = useMemo(() => {
    if (!paletaEncontrada) return false
    const modo = productoEncontrado?.modo_manejo || paletaEncontrada.producto?.modo_manejo
    const ubic =
      productoEncontrado?.ubicacion_permitida ||
      paletaEncontrada.producto?.ubicacion_permitida ||
      (modo === 'SERIALIZADO' ? 'CAMPO' : 'AMBAS')
    return modo === 'SERIALIZADO' && ubic === 'CAMPO'
  }, [paletaEncontrada, productoEncontrado])

  const yaEstaAqui = Boolean(
    paletaEncontrada &&
      targetCell &&
      (isTargetCampo ? campoIds.has(paletaEncontrada.id_etiqueta) : Number(paletaEncontrada.id_celda) === Number(targetCell.id_celda))
  )
  const isAssignBlocked = Boolean(isTargetRack && soloCampo)
  const ubicacionActual = paletaEncontrada ? ubicacionDe(paletaEncontrada) : null

  // Métricas del almacén
  const metrics = useMemo(() => {
    const totalSlots = rackCells.length
    const occupiedSlots = rackCells.filter((c) => c.paleta_ocupante !== null).length
    const freeSlots = totalSlots - occupiedSlots
    const totalCampo = campoPallets.length
    return { totalSlots, occupiedSlots, freeSlots, totalCampo }
  }, [rackCells, campoPallets])

  // Paletas filtradas por búsqueda
  const filteredPallets = useMemo(() => {
    if (!palletSearch.trim()) return pallets
    const q = palletSearch.toLowerCase().trim()
    return pallets.filter((p) => {
      const sku = p.producto?.sku?.toLowerCase() || ''
      const name = p.producto?.nombre?.toLowerCase() || ''
      const tag = p.uid_tag?.toLowerCase() || ''
      const barcode = p.codigo_barras?.toLowerCase() || ''
      const ubi = p.codigo_ubicacion?.toLowerCase() || ''
      return sku.includes(q) || name.includes(q) || tag.includes(q) || barcode.includes(q) || ubi.includes(q)
    })
  }, [pallets, palletSearch])

  // Abrir modal para nuevo carril
  function handleOpenNewLane() {
    const nextNum = (lanes.length + 1).toString().padStart(2, '0')
    setModalLaneCode(`C${nextNum}`)
    setModalLaneName(`Carril ${nextNum}`)
    setModalLevels([
      { numero_nivel: 1, capacidad_paletas: 5 },
      { numero_nivel: 2, capacidad_paletas: 5 },
      { numero_nivel: 3, capacidad_paletas: 4 }
    ])
    setShowLaneModal(true)
  }

  // Abrir modal para editar carril existente
  function handleEditLane(lane: WarehouseLane) {
    setModalLaneCode(lane.codigo_carril)
    setModalLaneName(lane.nombre)
    setModalLevels(
      lane.niveles.map((n) => ({
        numero_nivel: n.numero_nivel,
        capacidad_paletas: n.capacidad_paletas
      }))
    )
    setShowLaneModal(true)
  }

  // Agregar nivel al carril
  function handleAddLevel() {
    const nextLevel = modalLevels.length + 1
    setModalLevels([...modalLevels, { numero_nivel: nextLevel, capacidad_paletas: 4 }])
  }

  // Eliminar último nivel
  function handleRemoveLevel(index: number) {
    if (modalLevels.length <= 1) return
    const updated = modalLevels.filter((_, i) => i !== index).map((lvl, idx) => ({
      ...lvl,
      numero_nivel: idx + 1
    }))
    setModalLevels(updated)
  }

  // Guardar configuración de carril
  async function handleSaveLane(e: React.FormEvent) {
    e.preventDefault()
    if (!modalLaneCode.trim()) return

    setSavingLane(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      await locationService.configureLane(
        warehouseId,
        modalLaneCode,
        modalLaneName,
        modalLevels
      )
      setSuccessMsg(`Carril ${modalLaneCode} y sus celdas configuradas exitosamente.`)
      setShowLaneModal(false)
      await loadData()
    } catch (err: any) {
      setErrorMsg(`Error guardando carril: ${err.message}`)
    } finally {
      setSavingLane(false)
    }
  }

  // Abrir modal de asignación para una celda
  function handleOpenAssign(cell: RackCell) {
    setTargetCell(cell)
    setTagInput('')
    setAssignProduct('')
    setAssignError(null)
    setShowAssignModal(true)
  }

  // Ubicar (o mover) la paleta escaneada
  async function handleSaveAssign(e: React.FormEvent) {
    e.preventDefault()
    if (!targetCell || !paletaEncontrada || isAssignBlocked || yaEstaAqui) return
    setSavingAssign(true)
    setAssignError(null)
    setErrorMsg(null)
    setSuccessMsg(null)
    const destino = isTargetCampo ? 'la zona de campo' : targetCell.codigo_ubicacion
    try {
      await locationService.assignPalletToCell(paletaEncontrada.id_etiqueta, targetCell.id_celda, warehouseId)
      setSuccessMsg(
        ubicacionActual
          ? `Moviste ${paletaEncontrada.uid_tag} de ${ubicacionActual.toLowerCase() === 'zona de campo' ? 'la zona de campo' : ubicacionActual} a ${destino}.`
          : `Ubicaste ${paletaEncontrada.uid_tag} en ${destino}.`
      )
      setShowAssignModal(false)
      setTargetCell(null)
      await loadData()
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'No se pudo ubicar la paleta.')
    } finally {
      setSavingAssign(false)
    }
  }

  // Liberar la ubicación de una paleta (la paleta sigue en el almacén)
  function handleUnassign(palletId: number | undefined | null, codigo: string, cellId?: number | null) {
    setConfirm({
      title: `¿Liberar ${codigo}?`,
      text: 'La paleta sigue en el almacén y conserva su stock, pero queda sin ubicación hasta que la vuelvas a asignar.',
      confirmLabel: 'Liberar ubicación',
      run: async () => {
        await locationService.unassignPallet(palletId, cellId, warehouseId)
        setSuccessMsg(`${capitalizar(codigo)} quedó libre.`)
      }
    })
  }

  // Vaciar todas las posiciones de un carril
  function handleResetLane(lane: WarehouseLane) {
    const ocupadas = rackCells.filter((c) => c.id_carril === lane.id_carril && c.paleta_ocupante !== null).length
    if (ocupadas === 0) return
    setConfirm({
      title: `¿Vaciar el carril ${lane.codigo_carril}?`,
      text: `Se liberan ${ocupadas} ${ocupadas === 1 ? 'posición' : 'posiciones'}. Las paletas siguen en el almacén con su stock, pero quedan sin ubicación.`,
      confirmLabel: 'Vaciar carril',
      run: async () => {
        setResettingLaneId(lane.id_carril)
        try {
          const res = await locationService.unassignLane(lane.id_carril, warehouseId)
          setSuccessMsg(`Carril ${lane.codigo_carril} vacío: se liberaron ${res.count} ${res.count === 1 ? 'paleta' : 'paletas'}.`)
        } finally {
          setResettingLaneId(null)
        }
      }
    })
  }

  async function runConfirm() {
    if (!confirm) return
    setConfirmBusy(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      await confirm.run()
      setConfirm(null)
      await loadData()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
      setConfirm(null)
    } finally {
      setConfirmBusy(false)
    }
  }

  const pctRack = metrics.totalSlots > 0 ? Math.round((metrics.occupiedSlots / metrics.totalSlots) * 100) : 0
  const sinUbicar = unassignedPallets.length
  const campoPuedeSubir = metrics.totalCampo > 0 && metrics.freeSlots > 0
  const tipoPaleta = (t: string) => (t === 'COMPLETO' ? 'Completa' : 'Pucho')

  return (
    <section className="loc-view" aria-label={`Ubicaciones de ${warehouseName}`}>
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

      {/* Barra: vista + resumen + acciones */}
      <div className="loc-bar">
        <div className="mp-segmented" role="group" aria-label="Forma de ver las ubicaciones">
          <button type="button" aria-pressed={activeTab === 'mapa'} onClick={() => setActiveTab('mapa')}>
            Plano
          </button>
          <button type="button" aria-pressed={activeTab === 'paletas'} onClick={() => setActiveTab('paletas')}>
            Lista de paletas <span>{pallets.length}</span>
          </button>
        </div>
        <p className="loc-summary">
          <strong>{metrics.occupiedSlots}</strong> de {metrics.totalSlots} posiciones de rack ocupadas ({pctRack} %),{' '}
          <strong>{metrics.totalCampo}</strong> {metrics.totalCampo === 1 ? 'paleta' : 'paletas'} en zona de campo
          {sinUbicar > 0 && (
            <>
              {' '}y <strong className="loc-warn">{sinUbicar} sin ubicar</strong>
            </>
          )}
          .
        </p>
        <div className="loc-bar-actions">
          <button type="button" className="button secondary button-sm" onClick={handleOpenNewLane}>
            Configurar carril
          </button>
          <button type="button" className="button secondary button-sm" onClick={() => void handleOpenAssign(campoCells)}>
            Ubicar paleta en campo
          </button>
        </div>
      </div>

      {loading ? (
        <p className="mp-state">Cargando racks y ubicaciones…</p>
      ) : activeTab === 'mapa' ? (
        <>
          {/* Carriles */}
          {lanes.length === 0 ? (
            <div className="mp-state mp-state-empty">
              <p>
                {warehouseName} aún no tiene carriles de rack. Crea el primero indicando cuántos niveles tiene y cuántas
                paletas caben de fondo en cada nivel.
              </p>
              <button type="button" className="button" onClick={handleOpenNewLane}>
                Crear primer carril
              </button>
            </div>
          ) : (
            <section className="loc-panel" aria-labelledby="loc-lanes-title">
              <header className="loc-panel-head">
                <h2 id="loc-lanes-title" className="loc-panel-title">
                  Racks drive-in
                  <span className="tab-count">{lanes.length}</span>
                </h2>
                <div className="loc-legend" aria-hidden="true">
                  <span className="lane-legend">
                    <span className="lane-dot ocupada" />
                    Completa
                  </span>
                  <span className="lane-legend">
                    <span className="lane-dot pucho" />
                    Pucho
                  </span>
                  <span className="lane-legend">
                    <span className="lane-dot" />
                    Libre
                  </span>
                </div>
              </header>

              {lanes.length > 1 && (
                <>
                  <div className="mp-toolbar">
                    <input
                      type="search"
                      className="mp-search"
                      value={laneQuery}
                      onChange={(e) => setLaneQuery(e.target.value)}
                      placeholder="Buscar carril, SKU, producto o tag"
                      aria-label="Buscar carril, SKU, producto o tag"
                    />
                    <select
                      className="mp-select"
                      value={laneFilter}
                      onChange={(e) => setLaneFilter(e.target.value as typeof laneFilter)}
                      aria-label="Filtrar carriles"
                    >
                      <option value="TODOS">Todos los carriles</option>
                      <option value="CON_ESPACIO">Con espacio</option>
                      <option value="LLENOS">Llenos</option>
                      <option value="VACIOS">Vacíos</option>
                    </select>
                    {laneQueryUpper && (
                      <span className="mp-count">
                        {matchingLaneCount} {matchingLaneCount === 1 ? 'carril coincide' : 'carriles coinciden'}
                      </span>
                    )}
                  </div>

                  {visibleLaneSummaries.length === 0 ? (
                    <p className="pf-empty">Ningún carril cumple el filtro.</p>
                  ) : (
                    <div className="lane-map">
                      {visibleLaneSummaries.map((s) => {
                        const pct = s.total > 0 ? Math.round((s.ocupadas / s.total) * 100) : 0
                        const seleccionado = selectedLane?.id_carril === s.lane.id_carril
                        return (
                          <button
                            key={s.lane.id_carril}
                            type="button"
                            className={`lane-tile${seleccionado ? ' selected' : ''}${laneMatches(s) ? '' : ' dimmed'}`}
                            onClick={() => setSelectedLaneId(s.lane.id_carril)}
                            aria-pressed={seleccionado}
                            aria-label={`${s.lane.nombre}: ${s.ocupadas} de ${s.total} ocupadas`}
                          >
                            <span className="lane-tile-head">
                              <strong>{s.lane.codigo_carril}</strong>
                              <span className={pct === 100 ? 'loc-full' : undefined}>{pct} %</span>
                            </span>
                            <span className="lane-tile-grid">
                              {s.niveles.map((n) => (
                                <span key={n.nivel.id_nivel} className="lane-tile-row">
                                  {n.celdas.map((c) => (
                                    <span
                                      key={c.id_celda}
                                      className={`lane-dot${c.paleta_ocupante ? (c.paleta_ocupante.tipo_paleta === 'PUCHO' ? ' pucho' : ' ocupada') : ''}`}
                                    />
                                  ))}
                                </span>
                              ))}
                            </span>
                            <span className="lane-tile-foot">
                              {s.principal
                                ? `${s.principal}${s.productosDistintos > 1 ? ` y ${s.productosDistintos - 1} más` : ''}`
                                : 'Vacío'}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </>
              )}

              {selectedLane &&
                (() => {
                  const lane = selectedLane
                  const sortedLevels = [...lane.niveles].sort((a, b) => b.numero_nivel - a.numero_nivel)
                  const enCarril = rackCells.filter((c) => c.id_carril === lane.id_carril)
                  const ocupadas = enCarril.filter((c) => c.paleta_ocupante !== null).length
                  // Todas las filas usan la misma cuadrícula: el fondo (P01) queda alineado a la derecha
                  const maxFondo = Math.max(1, ...enCarril.map((c) => c.posicion_fondo || 1))
                  const columnas = { gridTemplateColumns: `repeat(${maxFondo}, minmax(136px, 1fr))` }
                  return (
                    <article className="loc-lane" aria-labelledby={`loc-lane-${lane.id_carril}`}>
                      <header className="loc-lane-head">
                        <div>
                          <h3 id={`loc-lane-${lane.id_carril}`} className="loc-lane-title">
                            {lane.nombre}
                            {lane.nombre !== lane.codigo_carril && <span className="sku-badge">{lane.codigo_carril}</span>}
                          </h3>
                          <p className="loc-lane-sub">
                            {ocupadas} de {enCarril.length} posiciones ocupadas en {sortedLevels.length}{' '}
                            {sortedLevels.length === 1 ? 'nivel' : 'niveles'}. Se carga por el frente: la primera paleta
                            en entrar queda al fondo y sale última.
                          </p>
                        </div>
                        <div className="loc-lane-actions">
                          <button type="button" className="btn-detail" onClick={() => handleEditLane(lane)}>
                            Editar niveles
                          </button>
                          <button
                            type="button"
                            className="btn-detail-danger"
                            onClick={() => handleResetLane(lane)}
                            disabled={ocupadas === 0 || resettingLaneId === lane.id_carril}
                          >
                            {resettingLaneId === lane.id_carril ? 'Vaciando…' : 'Vaciar carril'}
                          </button>
                        </div>
                      </header>

                      <div className="loc-rack">
                        <div className="loc-rack-axis" aria-hidden="true">
                          <span />
                          <span className="loc-rack-axis-label">
                            <span>Frente, por donde entra el montacargas</span>
                            <span>Fondo</span>
                          </span>
                        </div>
                        {sortedLevels.map((lvl) => {
                          const lvlCells = rackCells
                            .filter((c) => c.id_carril === lane.id_carril && c.id_nivel === lvl.id_nivel)
                            .sort((a, b) => (b.posicion_fondo || 0) - (a.posicion_fondo || 0))
                          return (
                            <div key={lvl.id_nivel} className="loc-level">
                              <div className="loc-level-label">
                                <strong>Nivel {lvl.numero_nivel}</strong>
                                <span>
                                  {lvl.numero_nivel === 1 ? 'Piso, ' : ''}
                                  {lvl.capacidad_paletas} de fondo
                                </span>
                              </div>
                              <ul className="loc-cells" style={columnas} aria-label={`Nivel ${lvl.numero_nivel}`}>
                                {lvlCells.map((cell) => {
                                  const p = cell.paleta_ocupante
                                  return (
                                    <li
                                      key={cell.id_celda}
                                      className={`loc-cell${p ? (p.tipo_paleta === 'PUCHO' ? ' is-pucho' : ' is-full') : ''}`}
                                      title={cell.codigo_ubicacion}
                                      style={{ gridColumn: maxFondo - (cell.posicion_fondo || 1) + 1 }}
                                    >
                                      <span className="loc-cell-top">
                                        <span className="loc-cell-pos">P{cell.posicion_fondo?.toString().padStart(2, '0')}</span>
                                        {p && <span className="loc-cell-tag">{p.uid_tag}</span>}
                                      </span>
                                      {p ? (
                                        <>
                                          <span className="loc-cell-name" title={`${p.producto_nombre} (${p.producto_sku})`}>
                                            {p.producto_nombre}
                                          </span>
                                          <span className="loc-cell-qty">
                                            {p.producto_sku}, {p.cantidad_paquetes} paq.{p.tipo_paleta === 'PUCHO' ? ', pucho' : ''}
                                          </span>
                                          <button
                                            type="button"
                                            className="loc-cell-btn"
                                            onClick={() => handleUnassign(p.id_etiqueta, cell.codigo_ubicacion, cell.id_celda)}
                                          >
                                            Liberar
                                          </button>
                                        </>
                                      ) : (
                                        <>
                                          <span className="loc-cell-free">Libre</span>
                                          <button
                                            type="button"
                                            className="loc-cell-btn is-assign"
                                            onClick={() => void handleOpenAssign(cell)}
                                          >
                                            Asignar
                                          </button>
                                        </>
                                      )}
                                    </li>
                                  )
                                })}
                              </ul>
                            </div>
                          )
                        })}
                      </div>
                    </article>
                  )
                })()}
            </section>
          )}

          {/* Zona de campo */}
          <section className="loc-panel" aria-labelledby="loc-campo-title">
            <header className="loc-panel-head">
              <div>
                <h2 id="loc-campo-title" className="loc-panel-title">
                  Zona de campo
                  <span className="tab-count">{campoPallets.length}</span>
                </h2>
                <p className="loc-panel-sub">
                  Piso libre, sin posiciones fijas. Para maquinaria, carga sobredimensionada o paletas que aún no suben al
                  rack.
                </p>
              </div>
            </header>

            {campoPuedeSubir && (
              <p className="mi-alert is-warning" role="status">
                Hay {metrics.freeSlots} {metrics.freeSlots === 1 ? 'posición libre' : 'posiciones libres'} en rack. Para subir
                una paleta, usa Quitar de campo y luego Asignar en la posición que elijas.
              </p>
            )}

            {campoPallets.length === 0 ? (
              <p className="pf-empty">No hay paletas en la zona de campo.</p>
            ) : (
              <div className="table-wrap">
                <table className="mp-table">
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col">Tag</th>
                      <th scope="col">Tipo</th>
                      <th scope="col" className="num-col">
                        Paquetes
                      </th>
                      <th scope="col">
                        <span className="visually-hidden">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {campoPallets.map((p) => (
                      <tr key={p.id_etiqueta}>
                        <td>
                          <span className="mp-main inv-name">{p.producto?.nombre ?? 'Producto'}</span>
                          <span className="mp-sub">{p.producto?.sku}</span>
                        </td>
                        <td>
                          <span className="sku-badge">{p.uid_tag}</span>
                        </td>
                        <td>{tipoPaleta(p.tipo_paleta)}</td>
                        <td className="num-col">{p.cantidad_paquetes}</td>
                        <td className="inv-actions">
                          <button
                            type="button"
                            className="btn-detail"
                            onClick={() => handleUnassign(p.id_etiqueta, `la paleta ${p.uid_tag} de la zona de campo`, p.id_celda)}
                          >
                            Quitar de campo
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        /* Lista de paletas */
        <section className="loc-panel" aria-label="Lista de paletas activas">
          <div className="mp-toolbar">
            <input
              type="search"
              className="mp-search"
              placeholder="Buscar por SKU, producto, tag, código de barras o ubicación"
              value={palletSearch}
              onChange={(e) => setPalletSearch(e.target.value)}
              aria-label="Buscar paleta"
            />
            <span className="mp-count">
              {filteredPallets.length === pallets.length
                ? `${pallets.length} ${pallets.length === 1 ? 'paleta activa' : 'paletas activas'}`
                : `${filteredPallets.length} de ${pallets.length} paletas`}
            </span>
          </div>

          {filteredPallets.length === 0 ? (
            <p className="pf-empty">
              {palletSearch ? 'Ninguna paleta coincide con la búsqueda.' : `${warehouseName} no tiene paletas activas.`}
            </p>
          ) : (
            <div className="table-wrap">
              <table className="mp-table">
                <thead>
                  <tr>
                    <th scope="col">Tag</th>
                    <th scope="col">Producto</th>
                    <th scope="col">Tipo</th>
                    <th scope="col" className="num-col">
                      Paquetes
                    </th>
                    <th scope="col">Ubicación</th>
                    <th scope="col">
                      <span className="visually-hidden">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPallets.map((p) => {
                    const isCampo = p.tipo_ubicacion === 'CAMPO' || p.codigo_ubicacion?.includes('CAMPO')
                    return (
                      <tr key={p.id_etiqueta}>
                        <td>
                          <span className="sku-badge">{p.uid_tag}</span>
                          {p.codigo_barras && p.codigo_barras !== p.uid_tag && (
                            <span className="mp-sub">Código de barras {p.codigo_barras}</span>
                          )}
                        </td>
                        <td>
                          <span className="mp-main inv-name">{p.producto?.nombre ?? 'Producto'}</span>
                          <span className="mp-sub">{p.producto?.sku}</span>
                        </td>
                        <td>{tipoPaleta(p.tipo_paleta)}</td>
                        <td className="num-col">{p.cantidad_paquetes}</td>
                        <td>
                          {isCampo ? (
                            <span className="inv-campo">Zona de campo</span>
                          ) : p.codigo_ubicacion ? (
                            p.codigo_ubicacion
                          ) : (
                            <span className="loc-warn">Sin ubicación</span>
                          )}
                        </td>
                        <td className="inv-actions">
                          {p.id_celda ? (
                            <button
                              type="button"
                              className="btn-detail"
                              onClick={() =>
                                handleUnassign(
                                  p.id_etiqueta,
                                  isCampo ? `la paleta ${p.uid_tag} de la zona de campo` : p.codigo_ubicacion || 'la ubicación',
                                  p.id_celda
                                )
                              }
                            >
                              Liberar
                            </button>
                          ) : (
                            <button type="button" className="btn-detail" onClick={() => void handleOpenAssign(campoCells)}>
                              Ubicar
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
        </section>
      )}

      {/* Formulario: configurar carril */}
      {showLaneModal && (
        <div className="modal-overlay" onClick={() => setShowLaneModal(false)}>
          <div
            className="modal-window pf-window loc-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="loc-lane-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="pf-head">
              <div className="pf-head-main">
                <h2 id="loc-lane-modal-title" className="pf-title">
                  {lanes.some((l) => l.codigo_carril === modalLaneCode) ? `Editar carril ${modalLaneCode}` : 'Configurar carril'}
                </h2>
                <p className="loc-modal-sub">Cada nivel puede tener distinta profundidad. Las posiciones se generan solas.</p>
              </div>
              <button type="button" className="button secondary button-sm" onClick={() => setShowLaneModal(false)}>
                Cerrar
              </button>
            </header>

            <form className="mc-form pf-section" onSubmit={handleSaveLane}>
              <div className="loc-form-row">
                <label>
                  Código
                  <input
                    type="text"
                    required
                    value={modalLaneCode}
                    onChange={(e) => setModalLaneCode(e.target.value.toUpperCase())}
                    placeholder="C01"
                  />
                </label>
                <label>
                  Nombre
                  <input
                    type="text"
                    value={modalLaneName}
                    onChange={(e) => setModalLaneName(e.target.value)}
                    placeholder="Carril 01, entrada principal"
                  />
                </label>
              </div>

              <fieldset className="loc-levels">
                <legend>Niveles, el más alto arriba</legend>
                <button type="button" className="link-button" onClick={handleAddLevel} disabled={modalLevels.length >= 15}>
                  Agregar nivel arriba
                </button>
                <ul className="loc-levels-list">
                  {modalLevels.map((lvl, idx) => (
                    <li key={lvl.numero_nivel} className="loc-level-edit">
                      <span className="loc-level-edit-name">
                        Nivel {lvl.numero_nivel}
                        {lvl.numero_nivel === 1 && <span className="loc-level-edit-note">piso</span>}
                      </span>
                      <label className="loc-level-edit-field">
                        <input
                          type="number"
                          min="1"
                          max="20"
                          value={lvl.capacidad_paletas}
                          aria-label={`Paletas de fondo en el nivel ${lvl.numero_nivel}`}
                          onChange={(e) => {
                            const val = Math.max(1, parseInt(e.target.value) || 1)
                            setModalLevels(modalLevels.map((l, i) => (i === idx ? { ...l, capacidad_paletas: val } : l)))
                          }}
                        />
                        paletas de fondo
                      </label>
                      {modalLevels.length > 1 && (
                        <button type="button" className="link-button" onClick={() => handleRemoveLevel(idx)}>
                          Quitar
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </fieldset>

              <p className="pf-note">
                Se generan {modalLevels.reduce((acc, curr) => acc + curr.capacidad_paletas, 0)} posiciones con códigos como{' '}
                {modalLaneCode || 'C01'}-N01-P01.
              </p>

              <div className="mc-form-actions">
                <button type="submit" className="button" disabled={savingLane}>
                  {savingLane ? 'Guardando…' : 'Guardar carril'}
                </button>
                <button type="button" className="button secondary" onClick={() => setShowLaneModal(false)} disabled={savingLane}>
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Formulario: ubicar paleta */}
      {showAssignModal && targetCell && (
        <div className="modal-overlay" onClick={() => setShowAssignModal(false)}>
          <div
            className="modal-window pf-window loc-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="loc-assign-title"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="pf-head">
              <div className="pf-head-main">
                <h2 id="loc-assign-title" className="pf-title">
                  {isTargetCampo ? 'Ubicar paleta en zona de campo' : `Ubicar paleta en ${targetCell.codigo_ubicacion}`}
                </h2>
                <p className="loc-modal-sub">
                  {isTargetCampo
                    ? 'Escanea el tag de la paleta. Acepta cualquier producto, también la maquinaria.'
                    : 'Escanea el tag de la paleta. No admite equipos que solo se guardan en campo.'}
                </p>
              </div>
              <button type="button" className="button secondary button-sm" onClick={() => setShowAssignModal(false)}>
                Cerrar
              </button>
            </header>

            <form className="mc-form pf-section" onSubmit={handleSaveAssign}>
              <label>
                Tag de la paleta
                <input
                  className="ub-tag"
                  value={tagInput}
                  onChange={(e) => {
                    setTagInput(e.target.value.toUpperCase())
                    setAssignError(null)
                  }}
                  placeholder="Escanea o escribe el tag, por ejemplo IMP00012"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  aria-describedby="ub-tag-result"
                />
              </label>

              <div id="ub-tag-result" aria-live="polite">
                {!tagBuscado ? (
                  <p className="us-help">Con el tag se sabe el producto, si es paleta completa o pucho y cuántos paquetes tiene.</p>
                ) : !paletaEncontrada ? (
                  <p className="mi-alert is-warning">
                    <strong>No hay una paleta activa con el tag {tagBuscado} en {warehouseName}.</strong> Las paletas se registran
                    al recibir la mercadería (Recepciones) o con Ingresar stock en Inventario.
                  </p>
                ) : (
                  <div className="ub-found">
                    <dl className="pf-facts">
                      <div className="pf-fact-wide">
                        <dt>Producto</dt>
                        <dd>
                          {paletaEncontrada.producto?.nombre ?? productoEncontrado?.nombre ?? 'Sin producto'}
                          <span className="mp-sub">SKU {paletaEncontrada.producto?.sku ?? productoEncontrado?.sku ?? '—'}</span>
                        </dd>
                      </div>
                      <div>
                        <dt>Tipo</dt>
                        <dd>
                          <span className={`pf-level ${paletaEncontrada.tipo_paleta === 'PUCHO' ? 'is-warning' : 'is-brand'}`}>
                            {paletaEncontrada.tipo_paleta === 'PUCHO' ? 'Pucho' : 'Paleta completa'}
                          </span>
                        </dd>
                      </div>
                      <div>
                        <dt>Paquetes</dt>
                        <dd>
                          {paletaEncontrada.cantidad_paquetes.toLocaleString('es-PE')}
                          {paletaEncontrada.tipo_paleta === 'PUCHO' && (paletaEncontrada.unidades_sueltas ?? 0) > 0 && (
                            <span className="mp-sub">y {paletaEncontrada.unidades_sueltas} u sueltas</span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>Unidades</dt>
                        <dd>{paletaEncontrada.cantidad_actual.toLocaleString('es-PE')}</dd>
                      </div>
                      <div>
                        <dt>Dónde está</dt>
                        <dd>{ubicacionActual ?? 'Sin ubicar'}</dd>
                      </div>
                    </dl>
                    {yaEstaAqui ? (
                      <p className="mi-alert is-success">Esta paleta ya está en esta ubicación.</p>
                    ) : isAssignBlocked ? (
                      <p className="mi-alert is-danger" role="alert">
                        Es maquinaria que solo se guarda en zona de campo. Ubícala en campo.
                      </p>
                    ) : (
                      ubicacionActual && (
                        <p className="pf-note">
                          Se mueve de {ubicacionActual === 'Zona de campo' ? 'la zona de campo' : ubicacionActual} a{' '}
                          {isTargetCampo ? 'la zona de campo' : targetCell.codigo_ubicacion}.
                        </p>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Atajos para cuando no hay lector: filtrar por producto y tocar una paleta llena el tag */}
              {assignProductOptions.length > 0 && (
                <div className="mc-field">
                  <span className="mc-field-label">Producto</span>
                  <BuscadorOpciones
                    opciones={assignProductOptions.map((o) => ({
                      value: o.id,
                      titulo: o.nombre,
                      detalle: `${o.sku ? `${o.sku} · ` : ''}${o.count} ${o.count === 1 ? 'paleta' : 'paletas'} para ubicar`
                    }))}
                    value={assignProduct}
                    onChange={(v) => {
                      setAssignProduct(v)
                      setAssignError(null)
                    }}
                    placeholder="Buscar producto por nombre o SKU"
                    ariaLabel="Buscar producto"
                    singular="producto"
                    plural="productos"
                    textoCambiar="Ver todos"
                  />
                  <span className="mc-field-hint">
                    Escribe y elige un producto para ver solo sus paletas y tocar la que vas a ubicar.
                  </span>
                </div>
              )}

              {assignGroupsVisibles.map((g) => (
                  <fieldset key={g.titulo} className="fx-group">
                    <legend>
                      {g.titulo} ({g.lista.length})
                    </legend>
                    <div className={`fx-tokens${assignProduct ? ' ub-chips-scroll' : ''}`}>
                      {g.lista.slice(0, assignTope).map((p) => (
                        <button
                          key={p.id_etiqueta}
                          type="button"
                          className="fx-token ub-chip"
                          aria-pressed={paletaEncontrada?.id_etiqueta === p.id_etiqueta}
                          onClick={() => {
                            setTagInput(p.uid_tag)
                            setAssignError(null)
                          }}
                        >
                          {p.uid_tag}
                          <span className="ub-chip-sub">
                            {p.producto?.sku}
                            {p.tipo_paleta === 'PUCHO' ? ', pucho' : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                    {g.lista.length > assignTope && (
                      <span className="us-help">
                        Y {g.lista.length - assignTope} más: elige el producto arriba o escribe su tag.
                      </span>
                    )}
                  </fieldset>
                ))}

              {assignError && (
                <p className="mi-alert is-danger" role="alert">
                  {assignError}
                </p>
              )}

              <div className="mc-form-actions">
                <button type="button" className="button secondary" onClick={() => setShowAssignModal(false)} disabled={savingAssign}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="button"
                  disabled={savingAssign || !paletaEncontrada || isAssignBlocked || yaEstaAqui}
                >
                  {savingAssign
                    ? 'Guardando…'
                    : !paletaEncontrada
                      ? 'Escanea una paleta'
                      : ubicacionActual && !yaEstaAqui
                        ? `Mover ${paletaEncontrada.uid_tag} aquí`
                        : `Ubicar ${paletaEncontrada.uid_tag}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmación */}
      {confirm && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="loc-confirm-title">
          <div className="modal-window confirm-dialog">
            <h2 id="loc-confirm-title" className="confirm-title">
              {confirm.title}
            </h2>
            <p className="confirm-text">{confirm.text}</p>
            <div className="confirm-actions">
              <button type="button" className="button secondary" onClick={() => setConfirm(null)} disabled={confirmBusy}>
                Cancelar
              </button>
              <button type="button" className="button danger" onClick={() => void runConfirm()} disabled={confirmBusy}>
                {confirmBusy ? 'Guardando…' : confirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
