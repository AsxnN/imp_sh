import { useState, useMemo, useEffect } from 'react'
import * as XLSX from 'xlsx'
import type { ProjectionOrder, CalculatedProjectionRow } from '../../../types/projections'
import { packingListService } from '../../../services/packingListService'
import { projectionService } from '../../../services/projectionService'
import { OcErpEvidenceForm, OcErpEvidenceView, type OcErpDraft } from '../components/OcErpEvidence'

export type DecisionState = 'PENDIENTE' | 'CAMBIANDO' | 'APROBADO_100' | 'APROBADO_RECALCULO'

export interface ApprovedItemRow {
  id_item: number
  id_producto: number | null
  sku: string
  nombre_producto: string
  promedio_consumo: number
  stock_real: number
  compra_proyectada: number
  unidades_por_caja: number
  cajas_por_paleta: number
  cajas_proyectadas: number
  paletas_completas_proyectadas: number
  pucho_cajas_proyectadas: number

  // Flujo interactivo de decisión y recálculo
  estado_decision: DecisionState
  cantidad_editable: string
  cajas_calculadas_temp?: number
  paletas_calculadas_temp?: number
  puchos_calculados_temp?: number

  cantidad_aprobada: number
  motivo_recorte: string
  cajas_aprobadas: number
  paletas_completas_aprobadas: number
  pucho_cajas_aprobadas: number
  pucho_unidades_aprobadas: number
  total_bultos_aprobados: number
  estado_aprobacion: 'APROBADO_TOTAL' | 'RECORTADO' | 'EXCLUIDO' | 'INCREMENTADO'
  porcentaje_aprobado: number
}

interface ProjectionSummaryApprovalSubViewProps {
  order: ProjectionOrder
  calculatedRows: CalculatedProjectionRow[]
  onBack: () => void
  onConfirmApproval: (approvedRows: ApprovedItemRow[], ocErp: OcErpDraft) => Promise<void>
  isEmitting?: boolean
  readOnly?: boolean
}

type ReglaProducto = { id_producto: number; sku: string; unidades_por_caja: number; cajas_por_paleta: number }
type ReglasCatalogo = { byId: Map<number, ReglaProducto>; byName: Map<string, ReglaProducto> }

/** Regla de empaque del producto: por id y, si la fila no trae id, por nombre. */
function buscarRegla(reglas: ReglasCatalogo, idProducto: number | null | undefined, nombre: string): ReglaProducto | null {
  return (idProducto ? reglas.byId.get(idProducto) : undefined) ?? reglas.byName.get((nombre || '').trim().toUpperCase()) ?? null
}

/** Recalcula cajas, paletas y pucho (proyectados y aprobados) con la regla dada. */
function derivarEmpaque(row: ApprovedItemRow, unidCaja: number, cajasPal: number): ApprovedItemRow {
  const uc = Math.max(1, unidCaja)
  const cp = Math.max(1, cajasPal)
  const cajasProy = Math.ceil(row.compra_proyectada / uc)
  const cajasAprob = Math.ceil(row.cantidad_aprobada / uc)
  const paletasAprob = Math.floor(cajasAprob / cp)
  const puchoAprob = cajasAprob % cp
  return {
    ...row,
    unidades_por_caja: uc,
    cajas_por_paleta: cp,
    cajas_proyectadas: cajasProy,
    paletas_completas_proyectadas: Math.floor(cajasProy / cp),
    pucho_cajas_proyectadas: cajasProy % cp,
    cajas_aprobadas: cajasAprob,
    paletas_completas_aprobadas: paletasAprob,
    pucho_cajas_aprobadas: puchoAprob,
    pucho_unidades_aprobadas: Math.max(0, row.cantidad_aprobada - paletasAprob * cp * uc),
    total_bultos_aprobados: paletasAprob + (puchoAprob > 0 ? 1 : 0),
    cajas_calculadas_temp: cajasAprob,
    paletas_calculadas_temp: paletasAprob,
    puchos_calculados_temp: puchoAprob
  }
}

export function ProjectionSummaryApprovalSubView({
  order,
  calculatedRows,
  onBack,
  onConfirmApproval,
  isEmitting = false,
  readOnly = false
}: ProjectionSummaryApprovalSubViewProps) {
  const [rows, setRows] = useState<ApprovedItemRow[]>([])
  const [reglas, setReglas] = useState<ReglasCatalogo>({ byId: new Map(), byName: new Map() })
  const [searchFilter, setSearchFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'APROBADOS' | 'PENDIENTES'>('ALL')
  const [isSavingAvance, setIsSavingAvance] = useState(false)
  const [saveStatusMsg, setSaveStatusMsg] = useState<string | null>(null)

  const isOrderEmitted = readOnly || order.estado === 'TRANSITO' || order.estado === 'RECIBIDA'

  // Respaldo del ERP: obligatorio para aprobar (la base lo exige con trg_validar_aprobacion_orden)
  const [ocErp, setOcErp] = useState<OcErpDraft>({ numero: '', file: null })
  const ocErpLista = ocErp.numero.trim().length > 0 && ocErp.file !== null && ocErp.file.size <= 10 * 1024 * 1024

  // Cargar reglas de empaque reales del catálogo
  useEffect(() => {
    let mounted = true
    packingListService
      .getProductRules()
      .then(({ byId, byName }) => {
        if (!mounted) return
        const convertir = (r: { id_producto: number; sku: string; modo: string; unidades_por_caja: number | null; cajas_por_paleta: number | null }): ReglaProducto => ({
          id_producto: r.id_producto,
          sku: r.sku,
          unidades_por_caja: r.unidades_por_caja || 1,
          cajas_por_paleta: r.modo === 'PALETIZADO' ? r.cajas_por_paleta || 1 : 1
        })
        setReglas({
          byId: new Map([...byId].map(([k, v]) => [k, convertir(v)])),
          byName: new Map([...byName].map(([k, v]) => [k, convertir(v)]))
        })
      })
      .catch((err) => console.warn('No se pudieron cargar las reglas de empaque:', err))
    return () => {
      mounted = false
    }
  }, [])

  // Inicializar o restaurar las filas de aprobación
  useEffect(() => {
    // Si la orden ya cuenta con un snapshot de aprobación guardado, restaurarlo
    const savedApproval = order.snapshot_proyeccion?.approval_summary as ApprovedItemRow[] | undefined
    if (savedApproval && savedApproval.length > 0) {
      setRows(
        savedApproval.map((r) => {
          let decState: DecisionState = r.estado_decision
          if (!decState) {
            decState = isOrderEmitted
              ? r.cantidad_aprobada === r.compra_proyectada
                ? 'APROBADO_100'
                : 'APROBADO_RECALCULO'
              : 'PENDIENTE'
          }
          const base: ApprovedItemRow = {
            ...r,
            estado_decision: decState,
            cantidad_editable: r.cantidad_editable !== undefined ? r.cantidad_editable : String(r.cantidad_aprobada),
            cajas_calculadas_temp: r.cajas_calculadas_temp !== undefined ? r.cajas_calculadas_temp : r.cajas_aprobadas,
            paletas_calculadas_temp: r.paletas_calculadas_temp !== undefined ? r.paletas_calculadas_temp : r.paletas_completas_aprobadas,
            puchos_calculados_temp: r.puchos_calculados_temp !== undefined ? r.puchos_calculados_temp : r.pucho_cajas_aprobadas
          }
          // Aprobaciones guardadas sin id de producto quedaron con regla 1:1: se recalculan con la regla real.
          // Las cantidades y decisiones no cambian; solo cajas, paletas y pucho.
          const regla = buscarRegla(reglas, r.id_producto, r.nombre_producto)
          if (!regla) return base
          return derivarEmpaque(
            { ...base, id_producto: r.id_producto ?? regla.id_producto, sku: regla.sku },
            regla.unidades_por_caja,
            regla.cajas_por_paleta
          )
        })
      )
      return
    }

    // Si no, construir a partir de calculatedRows
    const initialRows: ApprovedItemRow[] = calculatedRows.map((calc) => {
      const regla = buscarRegla(reglas, calc.id_producto, calc.nombre_producto)
      const prodId = calc.id_producto || regla?.id_producto || null
      const unidCaja = Math.max(1, regla?.unidades_por_caja ?? 1)
      const cajasPal = Math.max(1, regla?.cajas_por_paleta ?? 1)

      const compraProy = calc.compra_sugerida
      const cajasProy = Math.ceil(compraProy / unidCaja)
      const palCompletasProy = Math.floor(cajasProy / cajasPal)
      const puchoProy = cajasProy % cajasPal

      return {
        id_item: calc.id_item,
        id_producto: prodId,
        sku: regla?.sku ?? '—',
        nombre_producto: calc.nombre_producto,
        promedio_consumo: calc.promedio_final,
        stock_real: calc.stock_real,
        compra_proyectada: compraProy,
        unidades_por_caja: unidCaja,
        cajas_por_paleta: cajasPal,
        cajas_proyectadas: cajasProy,
        paletas_completas_proyectadas: palCompletasProy,
        pucho_cajas_proyectadas: puchoProy,
        cantidad_aprobada: isOrderEmitted ? compraProy : 0,
        motivo_recorte: '',
        cajas_aprobadas: isOrderEmitted ? cajasProy : 0,
        paletas_completas_aprobadas: isOrderEmitted ? palCompletasProy : 0,
        pucho_cajas_aprobadas: isOrderEmitted ? puchoProy : 0,
        pucho_unidades_aprobadas: isOrderEmitted ? puchoProy * unidCaja : 0,
        total_bultos_aprobados: isOrderEmitted ? palCompletasProy + (puchoProy > 0 ? 1 : 0) : 0,
        estado_aprobacion: 'APROBADO_TOTAL',
        porcentaje_aprobado: isOrderEmitted ? 100 : 0,
        estado_decision: isOrderEmitted ? 'APROBADO_100' : 'PENDIENTE',
        cantidad_editable: String(compraProy),
        cajas_calculadas_temp: cajasProy,
        paletas_calculadas_temp: palCompletasProy,
        puchos_calculados_temp: puchoProy
      }
    })

    setRows(initialRows)
  }, [calculatedRows, reglas, order, isOrderEmitted])

  // Persistir estado de aprobación en snapshot y Supabase
  const persistApprovalState = async (updatedRows: ApprovedItemRow[]) => {
    try {
      const snap = {
        ...(order.snapshot_proyeccion || {}),
        approval_summary: updatedRows
      }
      projectionService.saveSnapshotToStorage(order.id_orden, order.numero_orden, snap)
      await projectionService.updateOrder(order.id_orden, {
        numero_orden: order.numero_orden,
        snapshot_proyeccion: snap
      })
    } catch (e) {
      console.warn('Error al persistir avance de aprobación:', e)
    }
  }

  // Guardar avance manual
  const handleManualSaveAvance = async () => {
    setIsSavingAvance(true)
    setSaveStatusMsg(null)
    try {
      await persistApprovalState(rows)
      const approvedCount = rows.filter(
        (r) => r.estado_decision === 'APROBADO_100' || r.estado_decision === 'APROBADO_RECALCULO'
      ).length
      setSaveStatusMsg(`Avance guardado con éxito (${approvedCount} de ${rows.length} productos confirmados).`)
      setTimeout(() => setSaveStatusMsg(null), 4000)
    } catch (err: any) {
      setSaveStatusMsg(`Error al guardar avance: ${err.message}`)
    } finally {
      setIsSavingAvance(false)
    }
  }

  // 1. Aprobar al 100% directamente
  const handleAprobar100 = (idItem: number) => {
    if (isOrderEmitted) return
    const updated = rows.map((r) => {
      if (r.id_item !== idItem) return r

      const unidCaja = Math.max(1, r.unidades_por_caja)
      const cajasPal = Math.max(1, r.cajas_por_paleta)
      const cant = r.compra_proyectada
      const cajas = Math.ceil(cant / unidCaja)
      const paletas = Math.floor(cajas / cajasPal)
      const puchos = cajas % cajasPal
      const puchoUnid = puchos > 0 ? puchos * unidCaja : 0
      const totalBultos = paletas + (puchos > 0 ? 1 : 0)

      return {
        ...r,
        estado_decision: 'APROBADO_100' as DecisionState,
        cantidad_editable: String(cant),
        cantidad_aprobada: cant,
        cajas_calculadas_temp: cajas,
        paletas_calculadas_temp: paletas,
        puchos_calculados_temp: puchos,
        cajas_aprobadas: cajas,
        paletas_completas_aprobadas: paletas,
        pucho_cajas_aprobadas: puchos,
        pucho_unidades_aprobadas: puchoUnid,
        total_bultos_aprobados: totalBultos,
        estado_aprobacion: 'APROBADO_TOTAL' as const,
        porcentaje_aprobado: 100,
        motivo_recorte: ''
      }
    })
    setRows(updated)
    void persistApprovalState(updated)
  }

  // 2. Iniciar modo de cambio
  const handleIniciarCambio = (idItem: number) => {
    if (isOrderEmitted) return
    setRows((prev) =>
      prev.map((r) => {
        if (r.id_item !== idItem) return r
        const currentQty =
          r.cantidad_aprobada > 0 && r.estado_decision !== 'PENDIENTE'
            ? r.cantidad_aprobada
            : r.compra_proyectada
        const unidCaja = Math.max(1, r.unidades_por_caja)
        const cajasPal = Math.max(1, r.cajas_por_paleta)
        const cajas = Math.ceil(currentQty / unidCaja)
        const paletas = Math.floor(cajas / cajasPal)
        const puchos = cajas % cajasPal

        return {
          ...r,
          estado_decision: 'CAMBIANDO' as DecisionState,
          cantidad_editable: String(currentQty),
          cajas_calculadas_temp: cajas,
          paletas_calculadas_temp: paletas,
          puchos_calculados_temp: puchos
        }
      })
    )
  }

  // 3. Cancelar modo de cambio (revertir a PENDIENTE)
  const handleCancelarCambio = (idItem: number) => {
    if (isOrderEmitted) return
    setRows((prev) =>
      prev.map((r) => {
        if (r.id_item !== idItem) return r
        return {
          ...r,
          estado_decision: 'PENDIENTE' as DecisionState
        }
      })
    )
  }

  // 4. Cambiar valor en input de cantidad editable
  const handleEditableQtyChange = (idItem: number, valueStr: string) => {
    if (isOrderEmitted) return
    setRows((prev) =>
      prev.map((r) => (r.id_item === idItem ? { ...r, cantidad_editable: valueStr } : r))
    )
  }

  // 5. Presionar Calcular (se puede presionar cuantas veces sea necesario)
  const handleCalcularFila = (idItem: number) => {
    if (isOrderEmitted) return
    setRows((prev) =>
      prev.map((r) => {
        if (r.id_item !== idItem) return r

        const cant = Math.max(0, parseInt(r.cantidad_editable || '0', 10) || 0)
        const unidCaja = Math.max(1, r.unidades_por_caja)
        const cajasPal = Math.max(1, r.cajas_por_paleta)
        const cajas = Math.ceil(cant / unidCaja)
        const paletas = Math.floor(cajas / cajasPal)
        const puchos = cajas % cajasPal

        return {
          ...r,
          cajas_calculadas_temp: cajas,
          paletas_calculadas_temp: paletas,
          puchos_calculados_temp: puchos
        }
      })
    )
  }

  // 6. Confirmar y aprobar recálculo
  const handleAprobarRecalculo = (idItem: number) => {
    if (isOrderEmitted) return
    const updated = rows.map((r) => {
      if (r.id_item !== idItem) return r

      const cant = Math.max(0, parseInt(r.cantidad_editable || '0', 10) || 0)
      const unidCaja = Math.max(1, r.unidades_por_caja)
      const cajasPal = Math.max(1, r.cajas_por_paleta)
      const cajas = Math.ceil(cant / unidCaja)
      const paletas = Math.floor(cajas / cajasPal)
      const puchos = cajas % cajasPal
      const puchoUnid = puchos > 0 ? puchos * unidCaja : 0
      const totalBultos = paletas + (puchos > 0 ? 1 : 0)

      let estado: ApprovedItemRow['estado_aprobacion'] = 'APROBADO_TOTAL'
      if (cant === 0) {
        estado = 'EXCLUIDO'
      } else if (cant < r.compra_proyectada) {
        estado = 'RECORTADO'
      } else if (cant > r.compra_proyectada) {
        estado = 'INCREMENTADO'
      }

      const pct = r.compra_proyectada > 0 ? Math.round((cant / r.compra_proyectada) * 100) : 100

      return {
        ...r,
        estado_decision: 'APROBADO_RECALCULO' as DecisionState,
        cantidad_aprobada: cant,
        cajas_calculadas_temp: cajas,
        paletas_calculadas_temp: paletas,
        puchos_calculados_temp: puchos,
        cajas_aprobadas: cajas,
        paletas_completas_aprobadas: paletas,
        pucho_cajas_aprobadas: puchos,
        pucho_unidades_aprobadas: puchoUnid,
        total_bultos_aprobados: totalBultos,
        estado_aprobacion: estado,
        porcentaje_aprobado: pct
      }
    })
    setRows(updated)
    void persistApprovalState(updated)
  }

  // 7. Cancelar aprobación para permitir volver a recalcular
  const handleCancelarAprobacion = (idItem: number) => {
    if (isOrderEmitted) return
    const updated = rows.map((r) => {
      if (r.id_item !== idItem) return r
      return {
        ...r,
        estado_decision: 'CAMBIANDO' as DecisionState,
        cantidad_editable: String(r.cantidad_aprobada)
      }
    })
    setRows(updated)
    void persistApprovalState(updated)
  }

  // Acción masiva: Aprobar todos al 100%
  const handleApproveAll100 = () => {
    if (isOrderEmitted) return
    const updated = rows.map((r) => {
      const unidCaja = Math.max(1, r.unidades_por_caja)
      const cajasPal = Math.max(1, r.cajas_por_paleta)
      const cant = r.compra_proyectada
      const cajas = Math.ceil(cant / unidCaja)
      const paletas = Math.floor(cajas / cajasPal)
      const puchos = cajas % cajasPal
      return {
        ...r,
        estado_decision: 'APROBADO_100' as DecisionState,
        cantidad_editable: String(cant),
        cantidad_aprobada: cant,
        cajas_calculadas_temp: cajas,
        paletas_calculadas_temp: paletas,
        puchos_calculados_temp: puchos,
        cajas_aprobadas: cajas,
        paletas_completas_aprobadas: paletas,
        pucho_cajas_aprobadas: puchos,
        pucho_unidades_aprobadas: puchos * unidCaja,
        total_bultos_aprobados: paletas + (puchos > 0 ? 1 : 0),
        estado_aprobacion: 'APROBADO_TOTAL' as const,
        porcentaje_aprobado: 100,
        motivo_recorte: ''
      }
    })
    setRows(updated)
    void persistApprovalState(updated)
  }

  // Acción masiva: Excluir todos a 0
  const handleExcludeAll = () => {
    if (isOrderEmitted) return
    const updated = rows.map((r) => ({
      ...r,
      estado_decision: 'APROBADO_RECALCULO' as DecisionState,
      cantidad_editable: '0',
      cantidad_aprobada: 0,
      cajas_calculadas_temp: 0,
      paletas_calculadas_temp: 0,
      puchos_calculados_temp: 0,
      cajas_aprobadas: 0,
      paletas_completas_aprobadas: 0,
      pucho_cajas_aprobadas: 0,
      pucho_unidades_aprobadas: 0,
      total_bultos_aprobados: 0,
      estado_aprobacion: 'EXCLUIDO' as const,
      porcentaje_aprobado: 0,
      motivo_recorte: 'Exclusión masiva para este ciclo'
    }))
    setRows(updated)
    void persistApprovalState(updated)
  }

  // Métricas globales sumadas
  const metrics = useMemo(() => {
    let totalProyectadas = 0
    let totalAprobadas = 0
    let totalCajasAprobadas = 0
    let totalPaletasCompletas = 0
    let totalPuchos = 0
    let totalBultos = 0

    let aprobadosCount = 0

    for (const r of rows) {
      totalProyectadas += r.compra_proyectada
      const isApproved = r.estado_decision === 'APROBADO_100' || r.estado_decision === 'APROBADO_RECALCULO'
      if (isApproved) {
        aprobadosCount++
        totalAprobadas += r.cantidad_aprobada
        totalCajasAprobadas += r.cajas_aprobadas
        totalPaletasCompletas += r.paletas_completas_aprobadas
        totalPuchos += r.pucho_cajas_aprobadas
        totalBultos += r.total_bultos_aprobados
      }
    }

    const deltaUnidades = totalAprobadas - totalProyectadas
    const deltaPorcentaje = totalProyectadas > 0 ? ((totalAprobadas - totalProyectadas) / totalProyectadas) * 100 : 0
    const pendientesCount = rows.length - aprobadosCount

    return {
      skusCount: rows.length,
      aprobadosCount,
      pendientesCount,
      totalProyectadas,
      totalAprobadas,
      deltaUnidades,
      deltaPorcentaje,
      totalCajasAprobadas,
      totalPaletasCompletas,
      totalPuchos,
      totalBultos
    }
  }, [rows])

  // ¿Todos los productos están aprobados?
  const allApproved = useMemo(() => {
    return rows.length > 0 && metrics.aprobadosCount === rows.length
  }, [rows, metrics.aprobadosCount])

  // Filtrado reactivo de filas
  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (statusFilter === 'APROBADOS') {
        const isApp = r.estado_decision === 'APROBADO_100' || r.estado_decision === 'APROBADO_RECALCULO'
        if (!isApp) return false
      }
      if (statusFilter === 'PENDIENTES') {
        const isApp = r.estado_decision === 'APROBADO_100' || r.estado_decision === 'APROBADO_RECALCULO'
        if (isApp) return false
      }
      if (searchFilter.trim()) {
        const query = searchFilter.toLowerCase()
        const matchesSku = r.sku.toLowerCase().includes(query)
        const matchesName = r.nombre_producto.toLowerCase().includes(query)
        if (!matchesSku && !matchesName) return false
      }
      return true
    })
  }, [rows, searchFilter, statusFilter])

  // Exportar Excel Oficial para Contabilidad con Firmas
  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new()

    const dataAprobacion: (string | number)[][] = [
      ['IMPORTACIONES SHALOM S.A. — CONTROL PRESUPUESTAL Y APROBACIÓN DE COMPRA'],
      [`Orden de Importación: ${order.numero_orden}`, `Contenedor: ${order.tipo_contenedor || '40FT'}`, `Fecha: ${order.fecha_emision || new Date().toISOString().split('T')[0]}`],
      [`Estado: ${order.estado}`, `Total SKUs: ${metrics.skusCount}`, `Unidades Aprobadas: ${metrics.totalAprobadas.toLocaleString('es-PE')}`],
      [],
      [
        '#',
        'SKU',
        'Producto',
        'Consumo Prom.',
        'Stock Real',
        'Unid/Caja',
        'Cajas/Paleta',
        'Cantidad Proyectada (Logística)',
        'Cantidad Aprobada (Empresa)',
        'Δ Unidades',
        '% Aprobado',
        'Cajas Aprobadas',
        'Paletas Completas',
        'Cajas Pucho',
        'Estado Decisión',
        'Motivo / Justificación'
      ]
    ]

    rows.forEach((r, idx) => {
      dataAprobacion.push([
        idx + 1,
        r.sku,
        r.nombre_producto,
        r.promedio_consumo,
        r.stock_real,
        r.unidades_por_caja,
        r.cajas_por_paleta,
        r.compra_proyectada,
        r.cantidad_aprobada,
        r.cantidad_aprobada - r.compra_proyectada,
        `${r.porcentaje_aprobado}%`,
        r.cajas_aprobadas,
        r.paletas_completas_aprobadas,
        r.pucho_cajas_aprobadas,
        r.estado_decision,
        r.motivo_recorte || (r.estado_decision === 'APROBADO_100' ? 'Aprobado conforme al 100%' : '')
      ])
    })

    dataAprobacion.push([])
    dataAprobacion.push([
      'TOTALES',
      '',
      '',
      '',
      '',
      '',
      '',
      metrics.totalProyectadas,
      metrics.totalAprobadas,
      metrics.deltaUnidades,
      `${Math.round(metrics.deltaPorcentaje + 100)}%`,
      metrics.totalCajasAprobadas,
      metrics.totalPaletasCompletas,
      metrics.totalPuchos,
      '',
      ''
    ])

    dataAprobacion.push([])
    dataAprobacion.push([])
    dataAprobacion.push(['AUTORIZACIONES Y CONFORMIDAD OPERATIVA:'])
    dataAprobacion.push([])
    dataAprobacion.push([
      '_________________________________________',
      '',
      '_________________________________________',
      '',
      '_________________________________________'
    ])
    dataAprobacion.push([
      'RESPONSABLE DE LOGÍSTICA',
      '',
      'CONTABILIDAD / FINANZAS',
      '',
      'GERENCIA GENERAL'
    ])
    dataAprobacion.push([
      'Elaboró proyección y cálculo de estiba',
      '',
      'Validó disponibilidad presupuestal',
      '',
      'Aprobó emisión de orden de importación'
    ])

    const ws = XLSX.utils.aoa_to_sheet(dataAprobacion)

    ws['!cols'] = [
      { wch: 4 },
      { wch: 14 },
      { wch: 32 },
      { wch: 14 },
      { wch: 12 },
      { wch: 10 },
      { wch: 12 },
      { wch: 18 },
      { wch: 18 },
      { wch: 12 },
      { wch: 12 },
      { wch: 15 },
      { wch: 16 },
      { wch: 12 },
      { wch: 16 },
      { wch: 32 }
    ]

    XLSX.utils.book_append_sheet(wb, ws, 'Aprobacion_Contable')
    XLSX.writeFile(wb, `Aprobacion_Presupuestal_${order.numero_orden}.xlsx`)
  }

  // Confirmar y continuar hacia Packing List
  const handleConfirm = async () => {
    if (!allApproved) {
      alert(`Debe confirmar la totalidad de los productos antes de generar el Packing List. Faltan ${metrics.pendientesCount} productos por aprobar.`)
      return
    }
    if (metrics.totalAprobadas === 0) {
      alert('Debe autorizar al menos un producto con cantidad mayor a cero para poder generar el Packing List.')
      return
    }
    if (!ocErpLista) {
      alert('Registra el n.° de la orden de compra del ERP y sube su foto o PDF antes de aprobar.')
      return
    }
    await onConfirmApproval(rows, ocErp)
  }

  const num = (n: number) => n.toLocaleString('es-PE')
  const pctRevisados = metrics.skusCount > 0 ? Math.round((metrics.aprobadosCount / metrics.skusCount) * 100) : 0
  const deltaTexto =
    metrics.deltaUnidades === 0
      ? 'Igual a lo proyectado'
      : `${metrics.deltaUnidades > 0 ? '+' : '−'}${num(Math.abs(metrics.deltaUnidades))} (${metrics.deltaPorcentaje > 0 ? '+' : ''}${metrics.deltaPorcentaje.toLocaleString('es-PE', { maximumFractionDigits: 1 })} %) frente a lo proyectado`
  const fechaOrden = order.fecha_emision
    ? new Date(`${order.fecha_emision}T00:00:00`).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })
    : null
  const efecto =
    rows.length === 0
      ? 'Ningún producto de la matriz tiene compra sugerida mayor a cero. Vuelve a la matriz y revisa los consumos y el stock.'
      : !allApproved
        ? `Falta decidir ${metrics.pendientesCount} ${metrics.pendientesCount === 1 ? 'producto' : 'productos'}.`
        : !ocErpLista
          ? 'Falta el respaldo del ERP: registra el n.° de la orden de compra y sube su foto o PDF.'
          : 'Se sube la orden de compra del ERP, se guardan las cantidades autorizadas, la orden pasa a tránsito con tu nombre como aprobador y se abre el packing list.'

  const paletas = (completas: number, puchoCajas: number) => (
    <>
      {completas} {completas === 1 ? 'paleta' : 'paletas'}
      {puchoCajas > 0 && <span className="ap-pucho"> y pucho de {puchoCajas} cj</span>}
    </>
  )

  return (
    <section className="mx-view ap-view" aria-labelledby="ap-title">
      <button type="button" className="link-back" onClick={onBack}>
        Volver a la matriz
      </button>

      <header className="page-head">
        <div>
          <h1 id="ap-title" className="page-title">
            Aprobación de {order.numero_orden}
          </h1>
          <ul className="pf-meta">
            <li>
              <span className={`pf-level ${isOrderEmitted ? 'is-brand' : 'is-warning'}`}>
                {isOrderEmitted ? 'Aprobada y emitida' : 'Falta aprobación'}
              </span>
            </li>
            <li>Contenedor {order.tipo_contenedor ?? 'sin definir'}</li>
            {fechaOrden && <li>Emitida el {fechaOrden}</li>}
          </ul>
        </div>
        <div className="page-head-actions">
          {!isOrderEmitted && (
            <button type="button" className="button secondary" onClick={() => void handleManualSaveAvance()} disabled={isSavingAvance}>
              {isSavingAvance ? 'Guardando…' : 'Guardar avance'}
            </button>
          )}
          <button type="button" className="button secondary" onClick={handleExportExcel}>
            Descargar Excel para contabilidad
          </button>
        </div>
      </header>

      {saveStatusMsg && (
        <div className="notice-bar is-success" role="status">
          <span>{saveStatusMsg}</span>
        </div>
      )}

      {isOrderEmitted && (
        <section className="mx-locked" aria-label="Orden emitida">
          <p className="mx-locked-text">
            <strong>Orden emitida.</strong> Las cantidades proyectadas y autorizadas quedan fijas para control de
            existencias.
          </p>
        </section>
      )}

      {/* Indicadores de la decisión */}
      <dl className="kpi-strip" aria-label="Resumen de la aprobación">
        <div className="kpi">
          <dt className="kpi-label">Productos decididos</dt>
          <dd className="kpi-value">
            {metrics.aprobadosCount} de {metrics.skusCount}
          </dd>
          <dd className="kpi-meter" aria-hidden="true">
            <span className={`kpi-meter-fill${pctRevisados === 100 ? ' is-success' : ''}`} style={{ width: `${pctRevisados}%` }} />
          </dd>
          <dd className="kpi-context">
            {metrics.pendientesCount > 0 ? `Faltan ${metrics.pendientesCount}` : rows.length > 0 ? 'Todos decididos' : 'Sin productos'}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Unidades aprobadas</dt>
          <dd className="kpi-value">{num(metrics.totalAprobadas)}</dd>
          <dd className="kpi-context">
            De {num(metrics.totalProyectadas)} proyectadas
            <span className={`ap-delta${metrics.deltaUnidades < 0 ? ' is-down' : metrics.deltaUnidades > 0 ? ' is-up' : ''}`}>
              {deltaTexto}
            </span>
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Cajas aprobadas</dt>
          <dd className="kpi-value">{num(metrics.totalCajasAprobadas)}</dd>
          <dd className="kpi-context">A transportar</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Bultos</dt>
          <dd className="kpi-value">{num(metrics.totalBultos)}</dd>
          <dd className="kpi-context">
            {num(metrics.totalPaletasCompletas)} paletas completas
            {metrics.totalPuchos > 0 ? ` y ${num(metrics.totalPuchos)} cajas en puchos` : ', sin puchos'}
          </dd>
        </div>
      </dl>

      {/* Filtros y acciones en bloque */}
      <div className="mp-toolbar">
        <input
          type="search"
          className="mp-search"
          placeholder="Buscar por SKU o producto"
          value={searchFilter}
          onChange={(e) => setSearchFilter(e.target.value)}
          aria-label="Buscar producto"
        />
        <div className="mp-segmented" role="group" aria-label="Decisión">
          <button type="button" aria-pressed={statusFilter === 'ALL'} onClick={() => setStatusFilter('ALL')}>
            Todos <span>{metrics.skusCount}</span>
          </button>
          <button type="button" aria-pressed={statusFilter === 'PENDIENTES'} onClick={() => setStatusFilter('PENDIENTES')}>
            Por decidir <span>{metrics.pendientesCount}</span>
          </button>
          <button type="button" aria-pressed={statusFilter === 'APROBADOS'} onClick={() => setStatusFilter('APROBADOS')}>
            Decididos <span>{metrics.aprobadosCount}</span>
          </button>
        </div>
        {!isOrderEmitted && rows.length > 0 && (
          <div className="ap-bulk">
            <button type="button" className="btn-detail" onClick={handleApproveAll100}>
              Aprobar todo al 100 %
            </button>
            <button type="button" className="btn-detail-danger" onClick={handleExcludeAll}>
              Excluir todo
            </button>
          </div>
        )}
      </div>

      {/* Tabla: lo proyectado frente a lo aprobado */}
      <div className="table-wrap mx-wrap">
        <table className="mx-table ap-table">
          <thead>
            <tr className="ap-group">
              <th scope="colgroup" colSpan={1} className="mx-sticky-0 ap-name-col">
                <span className="visually-hidden">Producto</span>
              </th>
              <th scope="colgroup" colSpan={3} className="ap-g-proj">
                Proyectado por logística
              </th>
              <th scope="colgroup" colSpan={1} className="ap-g-dec">
                Decisión
              </th>
              <th scope="colgroup" colSpan={3} className="ap-g-ok">
                Lo que se compra
              </th>
            </tr>
            <tr>
              <th scope="col" className="mx-sticky-0 ap-name-col">
                Producto
              </th>
              <th scope="col" className="mx-num ap-g-proj">
                Unidades
              </th>
              <th scope="col" className="mx-num ap-g-proj">
                Cajas
              </th>
              <th scope="col" className="ap-g-proj">
                Paletas
              </th>
              <th scope="col" className="ap-g-dec">
                Acción
              </th>
              <th scope="col" className="mx-num ap-g-ok">
                Unidades
              </th>
              <th scope="col" className="mx-num ap-g-ok">
                Cajas
              </th>
              <th scope="col" className="ap-g-ok">
                Paletas
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={8} className="mx-empty">
                  {rows.length === 0 ? 'No hay productos con compra sugerida para aprobar.' : 'Ningún producto coincide con los filtros.'}
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                const isApproved100 = row.estado_decision === 'APROBADO_100'
                const isApprovedRecalc = row.estado_decision === 'APROBADO_RECALCULO'
                const isApproved = isApproved100 || isApprovedRecalc
                const isEditing = row.estado_decision === 'CAMBIANDO'
                const isPending = row.estado_decision === 'PENDIENTE'
                const estado = isApproved100
                  ? { label: 'Aprobado al 100 %', tone: 'is-success' }
                  : isApprovedRecalc
                    ? row.cantidad_aprobada === 0
                      ? { label: 'Excluido', tone: 'is-danger' }
                      : { label: `Ajustado al ${row.porcentaje_aprobado} %`, tone: 'is-warning' }
                    : isEditing
                      ? { label: 'Cambiando la cantidad', tone: 'is-brand' }
                      : { label: 'Por decidir', tone: '' }

                return (
                  <tr key={row.id_item} className={isEditing ? 'is-selected' : undefined}>
                    <th scope="row" className="mx-sticky-0 ap-name-col">
                      <span className="mp-main">{row.nombre_producto}</span>
                      <span className="mx-sub">
                        {row.sku}, {row.unidades_por_caja} u por caja, {row.cajas_por_paleta} cajas por paleta
                      </span>
                    </th>

                    <td className="mx-num ap-g-proj">{num(row.compra_proyectada)}</td>
                    <td className="mx-num ap-g-proj">{num(row.cajas_proyectadas)}</td>
                    <td className="ap-g-proj ap-pal">{paletas(row.paletas_completas_proyectadas, row.pucho_cajas_proyectadas)}</td>

                    <td className="ap-g-dec ap-dec">
                      <span className={`pf-level ${estado.tone}`}>{estado.label}</span>
                      {!isOrderEmitted && (
                        <span className="ap-dec-actions">
                          {isPending && (
                            <>
                              <button type="button" className="btn-detail" onClick={() => handleAprobar100(row.id_item)}>
                                Aprobar 100 %
                              </button>
                              <button type="button" className="btn-detail" onClick={() => handleIniciarCambio(row.id_item)}>
                                Cambiar cantidad
                              </button>
                            </>
                          )}
                          {isEditing && (
                            <button type="button" className="link-button" onClick={() => handleCancelarCambio(row.id_item)}>
                              Cancelar cambio
                            </button>
                          )}
                          {isApproved && (
                            <button type="button" className="link-button" onClick={() => handleCancelarAprobacion(row.id_item)}>
                              Deshacer
                            </button>
                          )}
                        </span>
                      )}
                    </td>

                    <td className="mx-num ap-g-ok">
                      {isEditing && !isOrderEmitted ? (
                        <span className="ap-edit">
                          <input
                            type="number"
                            className="mx-cell is-strong"
                            min={0}
                            value={row.cantidad_editable}
                            onChange={(e) => handleEditableQtyChange(row.id_item, e.target.value)}
                            aria-label={`Nueva cantidad de ${row.nombre_producto}`}
                          />
                          <span className="ap-edit-actions">
                            <button type="button" className="btn-detail" onClick={() => handleCalcularFila(row.id_item)}>
                              Calcular
                            </button>
                            <button type="button" className="btn-detail ap-confirm" onClick={() => handleAprobarRecalculo(row.id_item)}>
                              Aprobar
                            </button>
                          </span>
                        </span>
                      ) : isApproved ? (
                        <strong>{num(row.cantidad_aprobada)}</strong>
                      ) : (
                        <span className="mx-sub">Sin decidir</span>
                      )}
                    </td>
                    <td className="mx-num ap-g-ok">
                      {isEditing
                        ? row.cajas_calculadas_temp !== undefined
                          ? num(row.cajas_calculadas_temp)
                          : <span className="mx-sub">Pulsa Calcular</span>
                        : isApproved
                          ? num(row.cajas_aprobadas)
                          : ''}
                    </td>
                    <td className="ap-g-ok ap-pal">
                      {isEditing
                        ? row.paletas_calculadas_temp !== undefined
                          ? paletas(row.paletas_calculadas_temp ?? 0, row.puchos_calculados_temp ?? 0)
                          : ''
                        : isApproved
                          ? paletas(row.paletas_completas_aprobadas, row.pucho_cajas_aprobadas)
                          : ''}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Respaldo de la orden de compra del ERP */}
      {isOrderEmitted ? (
        <OcErpEvidenceView order={order} />
      ) : (
        <OcErpEvidenceForm value={ocErp} onChange={setOcErp} disabled={isEmitting} />
      )}

      {/* Confirmación final */}
      {!isOrderEmitted && (
        <section className="mi-step ap-footer" aria-labelledby="ap-footer-title">
          <h2 id="ap-footer-title" className="mi-step-title">
            Confirmar la aprobación
          </h2>
          <p className="rc-step-text">{efecto}</p>
          <div className="ap-footer-actions">
            <button type="button" className="button secondary" onClick={onBack}>
              Volver a la matriz
            </button>
            <button
              type="button"
              className="button"
              onClick={handleConfirm}
              disabled={!allApproved || !ocErpLista || isEmitting}
            >
              {isEmitting
                ? 'Emitiendo…'
                : rows.length === 0
                  ? 'Sin productos para aprobar'
                  : allApproved
                    ? `Aprobar ${num(metrics.totalAprobadas)} unidades y generar el packing list`
                    : `Faltan ${metrics.pendientesCount} por decidir`}
            </button>
          </div>
        </section>
      )}
    </section>
  )
}
