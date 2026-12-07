import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { BuscadorOpciones } from '../../../components/BuscadorOpciones'
import { supabase } from '../../../lib/supabase'
import { locationService } from '../../../services/locationService'
import { MODO_INFO, capitalizar, concordar, formatoNumero, nombreEmpaque, normalizarModo } from '../../products/empaque'
import type { InventoryItem, ProductOption } from '../types'

export type StockModalMode = 'ingreso' | 'conteo'

type ExcedentePendiente = { id_excedente: number; cajas: number; fecha: string; numero_orden: string }

type Props = {
  isOpen: boolean
  mode: StockModalMode
  onClose: () => void
  warehouseId: number | null
  warehouseName?: string
  warehousePrefix?: string
  allProducts: ProductOption[]
  inventory: InventoryItem[]
  initialProductId?: string
  onSaved: (msg: string) => void
}

/**
 * Ingreso de stock según el modo de manejo del producto (todo vía RPC atómica):
 *  - Paletizado:  paleta completa o pucho (empaques cerrados + 1 abierto) con tag RFID
 *  - Por caja:    cajas cerradas + unidades sueltas (sin tag)
 *  - Suelto en campo: cantidad entera en la zona de campo (sin cajas ni tag)
 *  - Serializado: equipo por número de serie (sin tag)
 * Modo "conteo": conteo físico absoluto de un producto Por caja o Suelto en campo.
 */
export function StockEntryAdjustModal(props: Props) {
  if (!props.isOpen) return null
  // Se monta de nuevo en cada apertura: el formulario siempre empieza limpio
  return <StockForm key={`${props.mode}-${props.initialProductId ?? ''}`} {...props} />
}

function StockForm({
  mode,
  onClose,
  warehouseId,
  warehouseName,
  warehousePrefix,
  allProducts,
  inventory,
  initialProductId,
  onSaved
}: Props) {
  const productosElegibles = useMemo(
    () => (mode === 'conteo' ? allProducts.filter((p) => ['PICKING_CAJA', 'SUELTO_CAMPO'].includes(normalizarModo(p.modo_manejo))) : allProducts),
    [allProducts, mode]
  )
  const opcionesProducto = useMemo(
    () =>
      productosElegibles.map((p) => ({
        value: String(p.id_producto),
        titulo: p.nombre,
        detalle: `${p.sku} · ${MODO_INFO[normalizarModo(p.modo_manejo)].label}`
      })),
    [productosElegibles]
  )
  const cantidadesDe = (id: string) => {
    const inv = inventory.find((i) => String(i.id_producto) === id)
    return mode === 'conteo'
      ? {
          empaques: String(inv?.cajas_cerradas ?? 0),
          sueltas: String(inv?.unidades_caja_abierta ?? 0),
          cantidad: String(Number(inv?.stock_real) || 0)
        }
      : { empaques: '0', sueltas: '0', cantidad: '' }
  }

  const [productId, setProductId] = useState(
    () => initialProductId || (productosElegibles[0] ? String(productosElegibles[0].id_producto) : '')
  )
  const [tipoPaleta, setTipoPaleta] = useState<'COMPLETO' | 'PUCHO'>('COMPLETO')
  const [uidTag, setUidTag] = useState('')
  const [empaques, setEmpaques] = useState(() => cantidadesDe(productId).empaques)
  const [sueltas, setSueltas] = useState(() => cantidadesDe(productId).sueltas)
  const [cantidad, setCantidad] = useState(() => cantidadesDe(productId).cantidad)
  const [numeroSerie, setNumeroSerie] = useState('')
  const [estadoSerie, setEstadoSerie] = useState<'DISPONIBLE' | 'EN_MANTENIMIENTO'>('DISPONIBLE')
  const [motivo, setMotivo] = useState(mode === 'conteo' ? 'Conteo físico' : 'Ingreso de stock')
  const [saving, setSaving] = useState(false)
  const [sugiriendo, setSugiriendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendientes, setPendientes] = useState<ExcedentePendiente[]>([])
  const [excedenteId, setExcedenteId] = useState('')

  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const producto = productosElegibles.find((p) => String(p.id_producto) === productId) ?? null
  const modo = normalizarModo(producto?.modo_manejo)
  const tipo = producto?.tipo_empaque || 'CAJA'
  const upc = Math.max(1, producto?.unidades_por_caja || 1)
  const porPaleta = Math.max(1, producto?.cajas_por_paleta || 1)
  const actual = inventory.find((i) => String(i.id_producto) === productId)
  const stockActual = Number(actual?.stock_real) || 0

  // Excedentes anotados en recepción que esperan subirse al ERP
  useEffect(() => {
    if (mode !== 'ingreso' || modo !== 'PALETIZADO' || !warehouseId || !productId) return
    let vivo = true
    void supabase
      .from('excedente_recepcion')
      .select('id_excedente, cajas, fecha, orden_importacion(numero_orden)')
      .eq('id_producto', Number(productId))
      .eq('id_almacen', warehouseId)
      .eq('estado', 'PENDIENTE_ERP')
      .order('fecha')
      .then(({ data }) => {
        if (!vivo) return
        setPendientes(
          ((data ?? []) as unknown as { id_excedente: number; cajas: number; fecha: string; orden_importacion: { numero_orden: string } | null }[]).map(
            (r) => ({ id_excedente: r.id_excedente, cajas: r.cajas, fecha: r.fecha, numero_orden: r.orden_importacion?.numero_orden ?? '' })
          )
        )
      })
    return () => {
      vivo = false
    }
  }, [mode, modo, warehouseId, productId])
  const excedente = pendientes.find((p) => String(p.id_excedente) === excedenteId) ?? null

  const nEmpaques = Math.max(0, Math.floor(Number(empaques) || 0))
  const nSueltas = Math.max(0, Math.floor(Number(sueltas) || 0))
  const paletaCompleta = modo === 'PALETIZADO' && tipoPaleta === 'COMPLETO'
  const esSuelto = modo === 'SUELTO_CAMPO'
  // Suelto en campo: una sola cantidad, siempre en números enteros
  const cantidadNum = cantidad.trim() === '' ? NaN : Number(cantidad)
  const cantidadEntera = Number.isInteger(cantidadNum) ? cantidadNum : 0
  const um = (producto?.unidad_medida || 'unidad').toLowerCase()
  const umPlural = ['unidad', 'und', 'u', 'un'].includes(um) ? 'unidades' : um.endsWith('s') ? um : `${um}${/[aeiou]$/.test(um) ? 's' : 'es'}`

  const unidades = excedente ? excedente.cajas * upc : modo === 'SERIALIZADO' ? 1 : esSuelto ? Math.max(0, cantidadEntera) : paletaCompleta ? porPaleta * upc : nEmpaques * upc + nSueltas
  const diferencia = unidades - stockActual

  const singular = nombreEmpaque(tipo, 1)
  const plural = nombreEmpaque(tipo, 2)
  const cerradas = concordar(tipo, 2, 'cerrad')
  const abierta = concordar(tipo, 1, 'abiert')

  function validar(): string | null {
    if (!warehouseId) return 'Elige un almacén.'
    if (!producto) return 'Elige un producto.'
    if (esSuelto) {
      if (cantidad.trim() === '' || !Number.isFinite(cantidadNum)) return 'Escribe la cantidad.'
      if (!Number.isInteger(cantidadNum)) return 'La cantidad va en números enteros.'
      if (cantidadNum < 0) return 'La cantidad no puede ser negativa.'
      if (mode === 'ingreso' && cantidadNum === 0) return 'Indica cuántas entran.'
      return null
    }
    if (modo !== 'SERIALIZADO' && !producto.tiene_regla) return 'El producto no tiene regla de empaque. Complétala en Maestros y empaque.'
    if (modo === 'SERIALIZADO') return numeroSerie.trim() ? null : 'Escribe el número de serie.'
    if (excedente) return null
    if (modo === 'PALETIZADO' && !uidTag.trim()) return 'Escribe o sugiere el código del tag RFID.'
    const necesitaCantidad = mode === 'ingreso' && !paletaCompleta
    if (necesitaCantidad && nEmpaques === 0 && nSueltas === 0) return `Indica al menos ${singular === 'caja' ? 'una' : 'un'} ${singular} o unidades sueltas.`
    if (nSueltas >= upc && !paletaCompleta) {
      return `Las unidades sueltas deben ser menos de ${upc}: con ${upc} se completa ${singular === 'caja' ? 'una' : 'un'} ${singular}.`
    }
    if (modo === 'PALETIZADO' && tipoPaleta === 'PUCHO' && nEmpaques >= porPaleta) {
      return `Un pucho tiene menos de ${porPaleta} ${plural}; con esa cantidad es una paleta completa.`
    }
    return null
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const msg = validar()
    if (msg) return setError(msg)
    setSaving(true)
    setError(null)
    try {
      if (mode === 'conteo' && esSuelto) {
        const { data, error: rpcErr } = await supabase.rpc('ajustar_stock_suelto', {
          p_id_producto: producto!.id_producto,
          p_id_almacen: warehouseId,
          p_cantidad: cantidadEntera,
          p_motivo: motivo
        })
        if (rpcErr) throw rpcErr
        onSaved(`Guardaste el conteo de ${producto!.sku}: ${formatoNumero(Number(data?.stock_nuevo) || 0)} ${umPlural}.`)
      } else if (mode === 'conteo') {
        const { data, error: rpcErr } = await supabase.rpc('ajustar_conteo_cajas', {
          p_id_producto: producto!.id_producto,
          p_id_almacen: warehouseId,
          p_cajas_cerradas: nEmpaques,
          p_unidades_caja_abierta: nSueltas,
          p_motivo: motivo
        })
        if (rpcErr) throw rpcErr
        onSaved(`Guardaste el conteo de ${producto!.sku}: ${formatoNumero(Number(data?.stock_nuevo) || 0)} unidades.`)
      } else if (excedente) {
        // Excedente anotado: entra uniéndose al pucho y queda marcado como ingresado
        const tags = uidTag
          .split(/[\s,;]+/)
          .map((t) => t.trim().toUpperCase())
          .filter(Boolean)
        const { data, error: rpcErr } = await supabase.rpc('ingresar_excedente_pendiente', {
          p_id_excedente: excedente.id_excedente,
          p_tags: tags,
          p_motivo: motivo
        })
        if (rpcErr) throw rpcErr
        onSaved(
          `Ingresaste el excedente de la orden ${excedente.numero_orden}: ${describirPaletas(data?.paletas)} (+${formatoNumero(Number(data?.unidades) || 0)} u).`
        )
      } else if (modo === 'PALETIZADO' && tipoPaleta === 'PUCHO' && nSueltas === 0) {
        // Un solo pucho por producto: si ya hay uno en el almacén, las cajas se le unen; el tag solo se usa si sobran
        const { data, error: rpcErr } = await supabase.rpc('sumar_cajas_paletizado', {
          p_id_producto: producto!.id_producto,
          p_id_almacen: warehouseId,
          p_cajas: nEmpaques,
          p_tags: [uidTag.trim().toUpperCase()],
          p_motivo: motivo
        })
        if (rpcErr) throw rpcErr
        const detalle = describirPaletas(data?.paletas)
        onSaved(
          `Registraste el ingreso en ${warehouseName ?? 'el almacén'}: ${detalle} (+${formatoNumero(Number(data?.unidades) || 0)} u).`
        )
      } else {
        const datos =
          modo === 'SERIALIZADO'
            ? { numero_serie: numeroSerie.trim(), estado: estadoSerie }
            : esSuelto
              ? { cantidad: cantidadEntera }
              : modo === 'PICKING_CAJA'
                ? { cajas: nEmpaques, unidades_sueltas: nSueltas }
                : { uid_tag: uidTag.trim().toUpperCase(), tipo_paleta: tipoPaleta, empaques: nEmpaques, unidades_sueltas: nSueltas }
        const { data, error: rpcErr } = await supabase.rpc('registrar_ingreso_inventario', {
          p_id_producto: producto!.id_producto,
          p_id_almacen: warehouseId,
          p_datos: datos,
          p_motivo: motivo
        })
        if (rpcErr) throw rpcErr
        onSaved(
          `Registraste el ingreso en ${warehouseName ?? 'el almacén'}: ${data?.detalle ?? ''} (+${formatoNumero(Number(data?.unidades) || 0)} u).`
        )
      }
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : ((err as { message?: string })?.message ?? 'No se pudo guardar.'))
    } finally {
      setSaving(false)
    }
  }

  function describirPaletas(raw: unknown) {
    const paletas = (raw ?? []) as { uid_tag: string; cajas: number; tipo: string; unido: boolean }[]
    return paletas
      .map((p) =>
        p.unido
          ? `${p.cajas} ${plural} al pucho ${p.uid_tag}${p.tipo === 'COMPLETO' ? ', que queda como paleta completa' : ''}`
          : p.tipo === 'COMPLETO'
            ? `paleta completa ${p.uid_tag}`
            : `pucho ${p.uid_tag} con ${p.cajas} ${plural}`
      )
      .join('; ')
  }

  const sugerirTag = async () => {
    if (!warehouseId) return
    setSugiriendo(true)
    try {
      setUidTag(await locationService.suggestNextRfidTag(warehouseId, warehousePrefix))
    } finally {
      setSugiriendo(false)
    }
  }

  const cambiarProducto = (id: string) => {
    setProductId(id)
    setError(null)
    setPendientes([])
    setExcedenteId('')
    const c = cantidadesDe(id)
    setEmpaques(c.empaques)
    setSueltas(c.sueltas)
    setCantidad(c.cantidad)
  }

  const regla =
    modo === 'SERIALIZADO'
      ? 'Se registra 1 equipo por número de serie, sin tag RFID.'
      : esSuelto
        ? `Se cuenta en ${umPlural}, en números enteros, en la zona de campo. Sin cajas, paletas ni tag.`
        : !producto?.tiene_regla
        ? 'Falta definir cómo viene paletizado este producto (Maestros y empaque).'
        : modo === 'PICKING_CAJA'
          ? `1 ${singular} = ${formatoNumero(upc)} u. Se controla por ${singular}, sin paletas ni tag.`
          : `1 ${singular} = ${formatoNumero(upc)} u y 1 paleta = ${porPaleta} ${plural} (${formatoNumero(porPaleta * upc)} u).`

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window pf-window loc-modal st-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-modal-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="stock-modal-title" className="pf-title">
              {mode === 'conteo' ? 'Ajustar conteo' : 'Ingresar stock'}
            </h2>
            <p className="loc-modal-sub">Almacén {warehouseName ?? 'sin elegir'}</p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose}>
            Cerrar
          </button>
        </header>

        <form className="mc-form pf-section" onSubmit={handleSubmit} noValidate>
          <div className="mc-field">
            <span className="mc-field-label">Producto</span>
            {productosElegibles.length === 0 ? (
              <p className="us-help is-warning">No hay productos por caja ni sueltos en campo.</p>
            ) : (
              <BuscadorOpciones
                opciones={opcionesProducto}
                value={productId}
                onChange={cambiarProducto}
                placeholder="Buscar por nombre o SKU"
                ariaLabel="Buscar producto"
                singular="producto"
                plural="productos"
                textoCambiar="Cambiar producto"
              />
            )}
            {producto && (
              <span className={producto.tiene_regla || modo === 'SERIALIZADO' || esSuelto ? 'us-help' : 'us-help is-warning'}>
                <strong>{MODO_INFO[modo].label}.</strong> {regla}
              </span>
            )}
          </div>

          {/* Paletizado */}
          {mode === 'ingreso' && modo === 'PALETIZADO' && pendientes.length > 0 && (
            <label>
              Excedente anotado en recepción
              <select className="mp-select" value={excedenteId} onChange={(e) => setExcedenteId(e.target.value)}>
                <option value="">No, es otro ingreso</option>
                {pendientes.map((p) => (
                  <option key={p.id_excedente} value={p.id_excedente}>
                    Orden {p.numero_orden}: {p.cajas} {nombreEmpaque(tipo, p.cajas)}, anotado el {new Date(p.fecha).toLocaleDateString('es-PE')}
                  </option>
                ))}
              </select>
              <span className="us-help">
                {excedente
                  ? `Entran ${excedente.cajas} ${nombreEmpaque(tipo, excedente.cajas)}: se unen al pucho y el excedente queda como ingresado.`
                  : `Hay ${pendientes.length} excedente${pendientes.length === 1 ? '' : 's'} pendiente${pendientes.length === 1 ? '' : 's'} de subir al ERP. Elígelo si es lo que ingresas ahora.`}
              </span>
            </label>
          )}

          {mode === 'ingreso' && modo === 'PALETIZADO' && excedente && (
            <label>
              Códigos del tag RFID, si se forman paletas nuevas
              <span className="us-password">
                <input
                  value={uidTag}
                  onChange={(e) => setUidTag(e.target.value.toUpperCase())}
                  placeholder={`${warehousePrefix ?? 'TAG'}00001, ${warehousePrefix ?? 'TAG'}00002`}
                />
                <button type="button" className="btn-detail" onClick={() => void sugerirTag()} disabled={sugiriendo}>
                  {sugiriendo ? 'Buscando…' : 'Sugerir el siguiente'}
                </button>
              </span>
              <span className="us-help">Si todo cabe en el pucho que ya existe, no se usa ninguno. Varios códigos, separados por coma.</span>
            </label>
          )}

          {mode === 'ingreso' && modo === 'PALETIZADO' && !excedente && (
            <>
              <fieldset className="mc-modes st-two">
                <legend>Qué llega</legend>
                {(
                  [
                    ['COMPLETO', 'Paleta completa', `${porPaleta} ${plural} ${cerradas}, ${formatoNumero(porPaleta * upc)} u`],
                    ['PUCHO', 'Pucho', `Menos de ${porPaleta} ${plural}; si ya hay un pucho, se le unen`]
                  ] as const
                ).map(([valor, titulo, texto]) => (
                  <label key={valor} className={`mc-mode${tipoPaleta === valor ? ' is-selected' : ''}`}>
                    <input type="radio" name="st-tipo" checked={tipoPaleta === valor} onChange={() => setTipoPaleta(valor)} />
                    <span className="mc-mode-title">{titulo}</span>
                    <span className="mc-mode-text">{texto}</span>
                  </label>
                ))}
              </fieldset>
              <label>
                Código del tag RFID
                <span className="us-password">
                  <input
                    value={uidTag}
                    onChange={(e) => setUidTag(e.target.value.toUpperCase())}
                    placeholder={`${warehousePrefix ?? 'TAG'}00001`}
                  />
                  <button type="button" className="btn-detail" onClick={() => void sugerirTag()} disabled={sugiriendo}>
                    {sugiriendo ? 'Buscando…' : 'Sugerir el siguiente'}
                  </button>
                </span>
              </label>
              {tipoPaleta === 'PUCHO' && (
                <div className="ct-row">
                  <label>
                    {capitalizar(plural)} {cerradas}
                    <input type="number" min="0" step="1" value={empaques} onChange={(e) => setEmpaques(e.target.value)} />
                  </label>
                  <label>
                    Unidades sueltas
                    <input type="number" min="0" max={upc - 1} step="1" value={sueltas} onChange={(e) => setSueltas(e.target.value)} />
                    <span className="us-help">
                      En 1 {singular} {abierta}, menos de {upc}.
                    </span>
                  </label>
                </div>
              )}
            </>
          )}

          {/* Por caja: ingreso o conteo */}
          {modo === 'PICKING_CAJA' && (
            <>
              {mode === 'conteo' && actual && (
                <p className="pf-note">
                  Registrado: {actual.cajas_cerradas ?? 0} {plural} {cerradas} y {actual.unidades_caja_abierta ?? 0} u en 1 {singular}{' '}
                  {abierta}, en total {formatoNumero(stockActual)} u. Escribe lo que cuentas ahora.
                </p>
              )}
              <div className="ct-row">
                <label>
                  {capitalizar(plural)} {cerradas}
                  <input type="number" min="0" step="1" value={empaques} onChange={(e) => setEmpaques(e.target.value)} />
                </label>
                <label>
                  Unidades en {singular === 'caja' ? 'la' : 'el'} {singular} {abierta}
                  <input type="number" min="0" max={upc - 1} step="1" value={sueltas} onChange={(e) => setSueltas(e.target.value)} />
                  <span className="us-help">Menos de {upc}.</span>
                </label>
              </div>
              {mode === 'ingreso' && (
                <p className="us-help">
                  Si las sueltas completan {singular === 'caja' ? 'la' : 'el'} {singular} {abierta} que ya existe, se cuenta como{' '}
                  {singular} {concordar(tipo, 1, 'cerrad')}.
                </p>
              )}
            </>
          )}

          {/* Suelto en campo: ingreso o conteo */}
          {esSuelto && (
            <>
              {mode === 'conteo' && (
                <p className="pf-note">
                  Registrado: {formatoNumero(stockActual)} {umPlural} en la zona de campo. Escribe lo que cuentas ahora.
                </p>
              )}
              <label>
                {mode === 'conteo' ? 'Cantidad contada' : 'Cantidad que entra'}
                <input
                  type="number"
                  inputMode="numeric"
                  min={mode === 'conteo' ? 0 : 1}
                  step="1"
                  value={cantidad}
                  onChange={(e) => setCantidad(e.target.value)}
                  placeholder="0"
                />
                <span className="us-help">En {umPlural}, solo números enteros.</span>
              </label>
            </>
          )}

          {/* Serializado */}
          {mode === 'ingreso' && modo === 'SERIALIZADO' && (
            <div className="ct-row">
              <label>
                Número de serie de fábrica
                <input value={numeroSerie} onChange={(e) => setNumeroSerie(e.target.value)} placeholder="SN-GEN-2026-0042" />
              </label>
              <label>
                Estado al ingresar
                <select
                  className="mp-select"
                  value={estadoSerie}
                  onChange={(e) => setEstadoSerie(e.target.value as 'DISPONIBLE' | 'EN_MANTENIMIENTO')}
                >
                  <option value="DISPONIBLE">Disponible</option>
                  <option value="EN_MANTENIMIENTO">En mantenimiento</option>
                </select>
              </label>
            </div>
          )}

          <label>
            Motivo
            <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ingreso por importación IMP-2026-004" />
          </label>

          {producto && (
            <dl className="st-result">
              <div>
                <dt>{mode === 'conteo' ? 'Stock después del conteo' : 'Unidades que ingresan'}</dt>
                <dd>
                  {formatoNumero(unidades)} {esSuelto ? umPlural : 'u'}
                </dd>
              </div>
              {mode === 'conteo' && (
                <div>
                  <dt>Diferencia con lo registrado</dt>
                  <dd className={diferencia < 0 ? 'is-down' : diferencia > 0 ? 'is-up' : undefined}>
                    {diferencia === 0
                      ? 'Sin cambios'
                      : `${diferencia > 0 ? '+' : '−'}${formatoNumero(Math.abs(diferencia))} ${esSuelto ? umPlural : 'u'}`}
                  </dd>
                </div>
              )}
            </dl>
          )}

          {error && (
            <p className="mi-alert is-danger" role="alert">
              {error}
            </p>
          )}

          <div className="mc-form-actions">
            <button type="button" className="button secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="button" disabled={saving || !producto}>
              {saving ? 'Guardando…' : mode === 'conteo' ? 'Guardar conteo' : 'Registrar ingreso'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
