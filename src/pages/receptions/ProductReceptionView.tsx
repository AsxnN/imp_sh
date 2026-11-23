import { useState, useMemo } from 'react'
import type { ImportOrder, ImportOrderDetail, OrderReceptionState } from '../../types/receptions'
import type { WarehouseOption } from '../../services/receptionService'
import type { OrderPackingPlan, PalletTagItem } from '../../services/packingListService'
import { PalletStickerModal, type PalletStickerData } from '../../components/PalletStickerModal'

interface Props {
  order: ImportOrder
  warehouse?: WarehouseOption | null
  orderDetail: ImportOrderDetail
  receptionState: OrderReceptionState
  packingPlan: OrderPackingPlan | null
  onConfirmPallet: (payload: {
    uid_tag: string
    tipo: 'COMPLETO' | 'PUCHO'
    cajas: number
    unidades: number
    codigo_barras?: string
  }) => Promise<{ uid_tag: string; cajas: number; unidades: number }>
  onBack: () => void
}

export function ProductReceptionView({
  order,
  warehouse,
  orderDetail,
  receptionState,
  packingPlan,
  onConfirmPallet,
  onBack
}: Props) {
  const product = orderDetail.producto
  const regla = product?.regla_empaque
  const unidadesPorCaja = regla?.unidades_por_caja || 50
  const cajasPorPaleta = regla?.cajas_por_paleta || 40

  const isOrderLiquidated = order.estado === 'RECIBIDA' || receptionState.estado_recepcion === 'LIQUIDADA'

  // 1. Obtener códigos separados específicos para este producto
  const productPlan = useMemo(() => {
    if (!packingPlan?.productos) return null
    return packingPlan.productos.find((p) => p.id_producto === orderDetail.id_producto) || null
  }, [packingPlan, orderDetail.id_producto])

  const productSeparatedTags: PalletTagItem[] = useMemo(() => {
    return productPlan?.paletas || []
  }, [productPlan])

  const contingencyTags: PalletTagItem[] = useMemo(() => {
    return packingPlan?.etiquetas_reserva || []
  }, [packingPlan])

  // Conjunto de códigos ya utilizados en esta orden
  const usedTagsSet = useMemo(() => {
    return new Set(receptionState.paletas_recibidas.map((p) => p.uid_tag.trim().toUpperCase()))
  }, [receptionState.paletas_recibidas])

  // Paletas recepcionadas específicamente para este producto
  const receivedForThisProduct = useMemo(() => {
    return receptionState.paletas_recibidas.filter((p) => p.id_producto === orderDetail.id_producto)
  }, [receptionState.paletas_recibidas, orderDetail.id_producto])

  // Códigos pendientes disponibles para este producto
  const availableProductTags = useMemo(() => {
    return productSeparatedTags.filter((t) => !usedTagsSet.has(t.uid_tag.trim().toUpperCase()))
  }, [productSeparatedTags, usedTagsSet])

  // Etiquetas de reserva aún disponibles
  const availableContingencyTags = useMemo(() => {
    return contingencyTags.filter((t) => !usedTagsSet.has(t.uid_tag.trim().toUpperCase()))
  }, [contingencyTags, usedTagsSet])

  // Regla: la contingencia solo se habilita cuando el lote separado del producto se agotó
  const contingenciaHabilitada = availableProductTags.length === 0

  // 2. Estado del formulario de ingreso de paleta
  const [selectedTagValue, setSelectedTagValue] = useState<string>('')
  const [manualScanInput, setManualScanInput] = useState<string>('')
  const [loadType, setLoadType] = useState<'COMPLETO' | 'PUCHO'>('COMPLETO')
  const [puchoBoxes, setPuchoBoxes] = useState<number>(1)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [formSuccess, setFormSuccess] = useState<string | null>(null)
  const [selectedSticker, setSelectedSticker] = useState<PalletStickerData | null>(null)

  // Abrir vista previa e impresión de sticker térmico de la paleta
  const handleOpenSticker = (p: {
    uid_tag: string
    cajas: number
    unidades: number
    fecha_hora?: string
  }) => {
    const pesoCaja = regla?.peso_caja_kg || 0
    const pesoTotal = pesoCaja > 0 ? p.cajas * pesoCaja + 25 : null

    setSelectedSticker({
      almacenNombre: warehouse?.nombre || 'ALMACÉN GENERAL',
      empresa: 'SHALOM',
      tagRfid: p.uid_tag,
      ordenNumero: order.numero_orden,
      sku: product?.sku || '',
      productoNombre: product?.nombre || '',
      cajas: p.cajas,
      unidades: p.unidades,
      cajasPorCamada: regla?.cajas_por_camada,
      camadas: regla?.numero_camadas,
      pesoTotalKg: pesoTotal,
      pareto: product?.clasificacion_abc || 'B',
      fecha: p.fecha_hora || order.fecha_emision
    })
  }

  // Código activo a validar (ya sea del desplegable o del input)
  const activeCodeToValidate = (manualScanInput.trim() || selectedTagValue.trim()).toUpperCase()

  // Validación estricta del código
  const codeValidation = useMemo(() => {
    if (!activeCodeToValidate) return null

    // ¿Ya fue usado?
    if (usedTagsSet.has(activeCodeToValidate)) {
      return {
        valid: false,
        reason: `El código [${activeCodeToValidate}] ya fue utilizado y recepcionado en esta orden. No se puede reutilizar.`
      }
    }

    // ¿Es un código separado para este producto?
    const isProductSeparated = productSeparatedTags.some(
      (t) => t.uid_tag.trim().toUpperCase() === activeCodeToValidate
    )
    if (isProductSeparated) {
      return {
        valid: true,
        type: 'SEPARADO_PRODUCTO' as const,
        label: 'Código reservado oficial para este producto'
      }
    }

    // ¿Es un código de contingencia/reserva de Operaciones?
    const isContingency = contingencyTags.some(
      (t) => t.uid_tag.trim().toUpperCase() === activeCodeToValidate
    )
    if (isContingency) {
      if (!contingenciaHabilitada) {
        const pendientes = availableProductTags.length
        return {
          valid: false,
          reason: `El código [${activeCodeToValidate}] es de contingencia y todavía no se puede usar. Primero termina el lote separado de este producto: ${pendientes === 1 ? 'queda 1 código' : `quedan ${pendientes} códigos`} (siguiente: ${availableProductTags[0].uid_tag}).`
        }
      }
      return {
        valid: true,
        type: 'CONTINGENCIA' as const,
        label: 'Etiqueta de reserva para excedentes de Operaciones'
      }
    }

    // Si no está en ninguno: BLOQUEO ESTRICTO
    return {
      valid: false,
      reason: `El código [${activeCodeToValidate}] no pertenece a los códigos separados para este producto ni a las etiquetas de reserva de esta orden.`
    }
  }, [activeCodeToValidate, usedTagsSet, productSeparatedTags, contingencyTags, contingenciaHabilitada, availableProductTags])

  // Al elegir del desplegable de códigos pendientes
  const handleSelectDropdownCode = (val: string) => {
    setSelectedTagValue(val)
    setManualScanInput(val)
    setFormError(null)

    // Auto-completar tipo de carga y cajas teóricas si es un código conocido
    const foundProdTag = productSeparatedTags.find((t) => t.uid_tag.trim().toUpperCase() === val.toUpperCase())
    if (foundProdTag) {
      if (foundProdTag.tipo === 'PUCHO') {
        setLoadType('PUCHO')
        setPuchoBoxes(foundProdTag.cajas > 0 ? foundProdTag.cajas : 1)
      } else {
        setLoadType('COMPLETO')
        setPuchoBoxes(cajasPorPaleta)
      }
    }
  }

  // Manejar cambio en input de escaneo / pistola
  const handleManualInputChange = (val: string) => {
    setManualScanInput(val)
    setSelectedTagValue(val)
    setFormError(null)

    const clean = val.trim().toUpperCase()
    const foundProdTag = productSeparatedTags.find((t) => t.uid_tag.trim().toUpperCase() === clean)
    if (foundProdTag) {
      if (foundProdTag.tipo === 'PUCHO') {
        setLoadType('PUCHO')
        setPuchoBoxes(foundProdTag.cajas > 0 ? foundProdTag.cajas : 1)
      } else {
        setLoadType('COMPLETO')
        setPuchoBoxes(cajasPorPaleta)
      }
    }
  }

  // Confirmar y recepcionar la paleta
  const handleConfirmSubmit = async () => {
    setFormError(null)
    setFormSuccess(null)

    if (!activeCodeToValidate) {
      setFormError('Escanea o elige el tag de la paleta.')
      return
    }

    if (!codeValidation || !codeValidation.valid) {
      setFormError(codeValidation?.reason || 'Código no válido para la recepción.')
      return
    }

    const calculatedBoxes = loadType === 'COMPLETO' ? cajasPorPaleta : puchoBoxes
    if (calculatedBoxes <= 0) {
      setFormError('La cantidad de cajas debe ser mayor a cero.')
      return
    }

    const calculatedUnits = calculatedBoxes * unidadesPorCaja

    setIsSubmitting(true)
    try {
      const registrada = await onConfirmPallet({
        uid_tag: activeCodeToValidate,
        tipo: loadType,
        cajas: calculatedBoxes,
        unidades: calculatedUnits
      })

      setFormSuccess(
        `Paleta ${registrada.uid_tag} registrada en la orden ${order.numero_orden}: ${registrada.cajas} cajas, ${registrada.unidades.toLocaleString('es-PE')} unidades.`
      )
      // Limpiar selección para la siguiente paleta
      setSelectedTagValue('')
      setManualScanInput('')
      setLoadType('COMPLETO')
      setPuchoBoxes(1)
    } catch (err: any) {
      setFormError(err.message || 'Error al recepcionar la paleta en el sistema.')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Métricas acumuladas del producto
  const projectedUnits = Number(orderDetail.cantidad_pedida) || 0
  const receivedUnits = receivedForThisProduct.reduce((acc, p) => acc + p.unidades, 0)
  const receivedBoxes = receivedForThisProduct.reduce((acc, p) => acc + p.cajas, 0)
  const diferenciaUnits = receivedUnits - projectedUnits
  const pct = projectedUnits > 0 ? Math.min(100, Math.round((receivedUnits / projectedUnits) * 100)) : 0
  const liberatedTagsForProduct = productSeparatedTags.filter((t) => !usedTagsSet.has(t.uid_tag.trim().toUpperCase()))
  const num = (n: number) => n.toLocaleString('es-PE')
  const cajasForm = loadType === 'COMPLETO' ? cajasPorPaleta : puchoBoxes
  const unidadesForm = cajasForm * unidadesPorCaja
  const siguienteTag = availableProductTags[0]?.uid_tag ?? null
  const paletasPrevistas = productSeparatedTags.length
  const balance =
    diferenciaUnits === 0
      ? { label: 'Completo', tone: 'is-success' }
      : diferenciaUnits < 0
        ? { label: `Faltan ${num(Math.abs(diferenciaUnits))} unidades`, tone: 'is-warning' }
        : { label: `Sobran ${num(diferenciaUnits)} unidades`, tone: 'is-brand' }

  return (
    <section className="rc-order rc-product" aria-labelledby="rc-product-title">
      <button type="button" className="link-back" onClick={onBack}>
        Volver a la orden {order.numero_orden}
      </button>

      <header className="page-head">
        <div>
          <h1 id="rc-product-title" className="page-title">
            {product?.nombre ?? 'Producto'}
          </h1>
          <ul className="pf-meta">
            <li>
              <span className="sku-badge">{product?.sku}</span>
            </li>
            <li>Orden {order.numero_orden}</li>
            <li>
              Contenedor{' '}
              {receptionState.numero_contenedor_seleccionado ? (
                receptionState.numero_contenedor_seleccionado
              ) : (
                <span className="loc-warn">sin vincular</span>
              )}
            </li>
            <li>
              {unidadesPorCaja} u por caja, {cajasPorPaleta} cajas por paleta
            </li>
          </ul>
        </div>
      </header>

      {isOrderLiquidated && (
        <div className="notice-bar is-success" role="status">
          <span>La orden ya está liquidada. Esta ficha es solo de consulta.</span>
        </div>
      )}

      {/* Avance del producto */}
      <dl className="kpi-strip" aria-label="Avance del producto">
        <div className="kpi">
          <dt className="kpi-label">Unidades recibidas</dt>
          <dd className="kpi-value">{pct} %</dd>
          <dd className="kpi-meter" aria-hidden="true">
            <span className={`kpi-meter-fill${pct === 100 ? ' is-success' : ''}`} style={{ width: `${pct}%` }} />
          </dd>
          <dd className="kpi-context">
            {num(receivedUnits)} de {num(projectedUnits)}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Paletas registradas</dt>
          <dd className="kpi-value">{num(receivedForThisProduct.length)}</dd>
          <dd className="kpi-context">{paletasPrevistas > 0 ? `De ${num(paletasPrevistas)} previstas` : 'Sin plan de paletizado'}</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Cajas</dt>
          <dd className="kpi-value">{num(receivedBoxes)}</dd>
          <dd className="kpi-context">{productPlan ? `De ${num(productPlan.cajas_totales)} previstas` : 'Recibidas'}</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">{isOrderLiquidated ? 'Balance' : 'Tags pendientes'}</dt>
          {isOrderLiquidated ? (
            <dd className="kpi-value rc-kpi-text">
              <span className={`pf-level ${balance.tone}`}>{balance.label}</span>
            </dd>
          ) : (
            <dd className="kpi-value">{num(availableProductTags.length)}</dd>
          )}
          <dd className="kpi-context">
            {isOrderLiquidated
              ? `${num(liberatedTagsForProduct.length)} ${liberatedTagsForProduct.length === 1 ? 'tag liberado' : 'tags liberados'}`
              : siguienteTag
                ? `Siguiente: ${siguienteTag}`
                : 'Lote separado completo'}
          </dd>
        </div>
      </dl>

      {/* Registro de paleta */}
      {!isOrderLiquidated && (
        <section className="mi-step rc-register" aria-labelledby="rc-register-title">
          <h2 id="rc-register-title" className="mi-step-title">
            Registrar una paleta
          </h2>

          {formError && (
            <p className="mi-alert is-danger" role="alert">
              {formError}
            </p>
          )}
          {formSuccess && (
            <p className="mi-alert is-success" role="status">
              {formSuccess}
            </p>
          )}

          <div className="rc-register-grid">
            <div className="mc-form rc-register-fields">
              <label>
                Tag de la paleta
                <input
                  type="text"
                  value={manualScanInput}
                  onChange={(e) => handleManualInputChange(e.target.value)}
                  placeholder={siguienteTag ? `Escanea o escribe, por ejemplo ${siguienteTag}` : 'Escanea o escribe el tag'}
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(codeValidation && !codeValidation.valid)}
                  aria-describedby="rc-tag-help"
                />
              </label>
              <label>
                O elige uno reservado
                <select
                  className="mp-select"
                  value={selectedTagValue}
                  onChange={(e) => handleSelectDropdownCode(e.target.value)}
                >
                  <option value="">Elige un tag</option>
                  {availableProductTags.length > 0 && (
                    <optgroup label={`Reservados para este producto (${availableProductTags.length})`}>
                      {availableProductTags.map((t) => (
                        <option key={t.uid_tag} value={t.uid_tag}>
                          {t.uid_tag}, {t.tipo === 'PUCHO' ? `pucho de ${t.cajas} cajas` : `completa de ${t.cajas} cajas`}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {contingenciaHabilitada && availableContingencyTags.length > 0 && (
                    <optgroup label={`De reserva para excedentes (${availableContingencyTags.length})`}>
                      {availableContingencyTags.map((t) => (
                        <option key={t.uid_tag} value={t.uid_tag}>
                          {t.uid_tag}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>

              <p id="rc-tag-help" className={`rc-tag-help${codeValidation ? (codeValidation.valid ? ' is-ok' : ' is-bad') : ''}`}>
                {codeValidation
                  ? codeValidation.valid
                    ? codeValidation.type === 'CONTINGENCIA'
                      ? 'Tag de reserva para excedentes: válido.'
                      : 'Tag reservado para este producto: válido.'
                    : codeValidation.reason
                  : contingenciaHabilitada
                    ? availableContingencyTags.length > 0
                      ? 'Ya se usaron todos los tags de este producto. Si llegan más paletas, usa uno de reserva.'
                      : 'Ya se usaron todos los tags de este producto y no quedan tags de reserva en la orden.'
                    : 'Los tags de reserva se habilitan cuando se usen todos los de este producto.'}
              </p>

              <fieldset className="rc-load">
                <legend>Qué trae la paleta</legend>
                <div className="mp-segmented" role="group" aria-label="Tipo de paleta">
                  <button type="button" aria-pressed={loadType === 'COMPLETO'} onClick={() => setLoadType('COMPLETO')}>
                    Completa <span>{cajasPorPaleta} cajas</span>
                  </button>
                  <button type="button" aria-pressed={loadType === 'PUCHO'} onClick={() => setLoadType('PUCHO')}>
                    Pucho
                  </button>
                </div>
                {loadType === 'PUCHO' && (
                  <label className="rc-boxes">
                    Cajas en el pucho
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, cajasPorPaleta - 1)}
                      value={puchoBoxes}
                      onChange={(e) => setPuchoBoxes(Math.max(0, parseInt(e.target.value) || 0))}
                    />
                  </label>
                )}
              </fieldset>
            </div>

            <aside className="mv-summary rc-confirm" aria-live="polite">
              <p className="mp-preview-title">Se registrará</p>
              <p className="rc-confirm-tag">
                {activeCodeToValidate ? <span className="sku-badge">{activeCodeToValidate}</span> : <span className="pf-empty">Sin tag</span>}
              </p>
              <dl className="mp-preview-list">
                <div>
                  <dt>Tipo</dt>
                  <dd>{loadType === 'COMPLETO' ? 'Paleta completa' : 'Pucho'}</dd>
                </div>
                <div>
                  <dt>Cajas</dt>
                  <dd>{num(cajasForm)}</dd>
                </div>
                <div>
                  <dt>Unidades</dt>
                  <dd>{num(unidadesForm)}</dd>
                </div>
                <div>
                  <dt>Queda en</dt>
                  <dd>{warehouse?.nombre ?? 'Almacén'}, zona de campo</dd>
                </div>
              </dl>
              <button
                type="button"
                className="button mv-submit"
                onClick={() => void handleConfirmSubmit()}
                disabled={isSubmitting || !codeValidation?.valid || cajasForm <= 0}
              >
                {isSubmitting ? 'Registrando…' : 'Registrar paleta'}
              </button>
            </aside>
          </div>
        </section>
      )}

      {/* Paletas registradas */}
      <section className="loc-panel" aria-labelledby="rc-pallets-title">
        <header className="loc-panel-head">
          <h2 id="rc-pallets-title" className="loc-panel-title">
            Paletas registradas
            <span className="tab-count">{receivedForThisProduct.length}</span>
          </h2>
        </header>

        {receivedForThisProduct.length === 0 ? (
          <p className="pf-empty">
            {isOrderLiquidated ? 'Esta orden no tiene paletas ligadas a este producto.' : 'Aún no registras paletas de este producto.'}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="mp-table">
              <thead>
                <tr>
                  <th scope="col">Tag</th>
                  <th scope="col">Tipo</th>
                  <th scope="col" className="num-col">
                    Cajas
                  </th>
                  <th scope="col" className="num-col">
                    Unidades
                  </th>
                  <th scope="col">Contenedor</th>
                  <th scope="col">Registrada</th>
                  <th scope="col">
                    <span className="visually-hidden">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {receivedForThisProduct.map((p, idx) => (
                  <tr key={p.uid_tag + idx}>
                    <td>
                      <span className="sku-badge">{p.uid_tag}</span>
                    </td>
                    <td>{p.tipo === 'PUCHO' ? <span className="loc-warn">Pucho</span> : 'Completa'}</td>
                    <td className="num-col">{num(p.cajas)}</td>
                    <td className="num-col">{num(p.unidades)}</td>
                    <td>{p.numero_contenedor || 'Sin dato'}</td>
                    <td className="mv-date">{p.fecha_hora}</td>
                    <td className="inv-actions">
                      <button type="button" className="btn-detail" onClick={() => handleOpenSticker(p)}>
                        Imprimir etiqueta
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {isOrderLiquidated && liberatedTagsForProduct.length > 0 && (
          <p className="rc-step-text">
            Tags liberados sin usar: {liberatedTagsForProduct.map((t) => t.uid_tag).join(', ')}.
          </p>
        )}
      </section>

      <PalletStickerModal isOpen={!!selectedSticker} onClose={() => setSelectedSticker(null)} data={selectedSticker} />
    </section>
  )
}
