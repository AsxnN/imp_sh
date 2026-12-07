import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { EmpaqueJerarquia } from './components/EmpaqueJerarquia'
import { MODO_INFO, TIPOS_EMPAQUE, capitalizar, formatoNumero, leerRegla, nombreEmpaque, normalizarModo } from './empaque'
import { unidadSerializadaRepository } from './repositories/SerialUnitRepository'
import { getEstrategiaManejo } from './strategies/RegistroEstrategias'
import {
  getProductRule,
  getProductSerialProfile,
  type PerfilSerializado,
  type Product,
  type Rule,
  type UnidadSerializada
} from './types'

type ProductDetailModalProps = {
  product: Product | null
  onClose: () => void
  onPackagingUpdated?: () => void
  onDeleteProduct?: (prod: Product) => void
}

type StockInfo = {
  unidades: number
  minimo: number
  paletas: number
  semaforo: 'ROJO' | 'AMARILLO' | 'VERDE' | null
}

/** Peso de la paleta de madera y alto de su base, usados en las estimaciones. */
const PESO_PALETA_KG = 25
const ALTO_BASE_PALETA_CM = 15

const SEMAFORO: Record<'ROJO' | 'AMARILLO' | 'VERDE', { label: string; tone: string }> = {
  ROJO: { label: 'Crítico', tone: 'is-danger' },
  AMARILLO: { label: 'Bajo', tone: 'is-warning' },
  VERDE: { label: 'Normal', tone: 'is-success' }
}

const UBICACION: Record<string, string> = {
  CAMPO: 'Solo zona de campo',
  RACK: 'Solo en rack',
  AMBAS: 'Rack o zona de campo'
}

const ESTADO_UNIDAD: Record<string, { label: string; tone: string }> = {
  DISPONIBLE: { label: 'Disponible', tone: 'is-success' },
  EN_MANTENIMIENTO: { label: 'En mantenimiento', tone: 'is-warning' },
  DESPACHADA: { label: 'Despachada', tone: '' },
  BAJA: { label: 'De baja', tone: 'is-danger' }
}

const num = (n: number, d = 0) => n.toLocaleString('es-PE', { maximumFractionDigits: d, minimumFractionDigits: d })

export function ProductDetailModal({ product, onClose, onPackagingUpdated, onDeleteProduct }: ProductDetailModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const { profile } = useAuth()
  const isAdmin = Boolean(profile?.roles.includes('ADMINISTRADOR'))
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  const rule: Rule | null = useMemo(() => getProductRule(product), [product])
  const serialProfile: PerfilSerializado | null = useMemo(() => getProductSerialProfile(product), [product])

  const modoManejo = normalizarModo(product?.categoria?.modo_manejo)
  const isSerializado = modoManejo === 'SERIALIZADO'
  const usaPaleta = modoManejo === 'PALETIZADO'
  const esSuelto = modoManejo === 'SUELTO_CAMPO'
  const productId = product?.id_producto ?? null
  const imagePath = rule?.imagen_armado_path ?? null

  // Datos cargados aparte (se guardan con la clave que los originó)
  const [stock, setStock] = useState<{ id: Product['id_producto']; info: StockInfo | null } | null>(null)
  const [units, setUnits] = useState<{ id: Product['id_producto']; list: UnidadSerializada[] } | null>(null)
  const [image, setImage] = useState<{ path: string; url: string | null } | null>(null)

  // Empaque
  const [editingPacking, setEditingPacking] = useState(false)
  const [savingPacking, setSavingPacking] = useState(false)
  const [packingError, setPackingError] = useState<string | null>(null)
  const [formTipo, setFormTipo] = useState('CAJA')
  const [formUnits, setFormUnits] = useState('')
  const [formBoxesLayer, setFormBoxesLayer] = useState('')
  const [formLayers, setFormLayers] = useState('')
  const [formNotes, setFormNotes] = useState('')
  const [formLargo, setFormLargo] = useState('')
  const [formAncho, setFormAncho] = useState('')
  const [formAlto, setFormAlto] = useState('')
  const [formPeso, setFormPeso] = useState('')

  // Stock mínimo (solo Administrador)
  const [editingMin, setEditingMin] = useState(false)
  const [minValue, setMinValue] = useState('')
  const [savingMin, setSavingMin] = useState(false)
  const [minError, setMinError] = useState<string | null>(null)

  // Unidades serializadas
  const [showAddUnidad, setShowAddUnidad] = useState(false)
  const [nuevaSerie, setNuevaSerie] = useState('')
  const [guardandoUnidad, setGuardandoUnidad] = useState(false)
  const [errorUnidad, setErrorUnidad] = useState<string | null>(null)

  // Cerrar con Escape y enfocar el botón de cierre al abrir
  useEffect(() => {
    if (!productId) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [productId])

  // Stock real en almacén
  useEffect(() => {
    if (productId == null) return
    let active = true
    void Promise.all([
      supabase.from('inventario').select('stock_real, stock_minimo, estado_semaforo').eq('id_producto', productId),
      supabase
        .from('etiqueta_rfid')
        .select('id_etiqueta', { count: 'exact', head: true })
        .eq('id_producto', productId)
        .eq('estado', 'ACTIVA')
    ]).then(([inv, pal]) => {
      if (!active) return
      if (inv.error) {
        setStock({ id: productId, info: null })
        return
      }
      const rows = (inv.data ?? []) as { stock_real: number | null; stock_minimo: number | null; estado_semaforo: string | null }[]
      const orden = ['ROJO', 'AMARILLO', 'VERDE'] as const
      const peor = orden.find((s) => rows.some((r) => r.estado_semaforo === s)) ?? null
      setStock({
        id: productId,
        info: {
          unidades: rows.reduce((a, r) => a + Number(r.stock_real ?? 0), 0),
          minimo: rows.reduce((a, r) => a + Number(r.stock_minimo ?? 0), 0),
          paletas: pal.count ?? 0,
          semaforo: peor
        }
      })
    })
    return () => {
      active = false
    }
  }, [productId])

  // Unidades físicas de equipos serializados
  useEffect(() => {
    if (!isSerializado || productId == null) return
    let active = true
    unidadSerializadaRepository
      .obtenerPorProducto(productId)
      .then((list) => {
        if (active) setUnits({ id: productId, list })
      })
      .catch((err: unknown) => {
        if (!active) return
        setErrorUnidad(err instanceof Error ? err.message : 'No se pudieron cargar las unidades.')
        setUnits({ id: productId, list: [] })
      })
    return () => {
      active = false
    }
  }, [isSerializado, productId])

  // URL firmada del diagrama de armado
  useEffect(() => {
    if (!imagePath) return
    let active = true
    supabase.storage
      .from('esquemas-empaque')
      .createSignedUrl(imagePath, 3600)
      .then(({ data, error }) => {
        if (active) setImage({ path: imagePath, url: !error && data?.signedUrl ? data.signedUrl : null })
      })
      .catch(() => {
        if (active) setImage({ path: imagePath, url: null })
      })
    return () => {
      active = false
    }
  }, [imagePath])

  if (!product) return null

  const stockInfo = stock?.id === product.id_producto ? stock.info : undefined
  const loadingStock = stock?.id !== product.id_producto
  const unidadesSeriales = units?.id === product.id_producto ? units.list : []

  const minTexto = minValue.trim()
  const minValido = /^\d+$/.test(minTexto)

  function abrirMinimo() {
    setMinValue(stockInfo && stockInfo.minimo > 0 ? String(Math.round(stockInfo.minimo)) : '')
    setMinError(null)
    setEditingMin(true)
  }

  async function guardarMinimo(e: FormEvent) {
    e.preventDefault()
    if (!product || !minValido) return
    setSavingMin(true)
    setMinError(null)
    const { data, error } = await supabase.rpc('fijar_stock_minimo', {
      p_id_producto: product.id_producto,
      p_minimo: Number(minTexto)
    })
    setSavingMin(false)
    if (error) {
      setMinError(error.code === '42501' ? 'Solo el Administrador puede cambiar el stock mínimo.' : error.message)
      return
    }
    const r = data as { stock_minimo: number; stock_real: number; estado_semaforo: StockInfo['semaforo'] }
    setStock({
      id: product.id_producto,
      info: {
        unidades: stockInfo?.unidades ?? Number(r.stock_real),
        paletas: stockInfo?.paletas ?? 0,
        minimo: Number(r.stock_minimo),
        semaforo: r.estado_semaforo
      }
    })
    setEditingMin(false)
  }
  const loadingUnidades = isSerializado && units?.id !== product.id_producto
  const loadingImage = !!imagePath && image?.path !== imagePath
  const signedImageUrl = image?.path === imagePath ? image.url : null

  const regla = leerRegla(rule)
  const empSingular = nombreEmpaque(regla.tipoEmpaque, 1)
  const empPlural = nombreEmpaque(regla.tipoEmpaque, 2)
  const formSingular = nombreEmpaque(formTipo, 1)
  const formPlural = nombreEmpaque(formTipo, 2)
  const filas = rule?.numero_camadas ?? rule?.camitas_por_paleta ?? 0

  const volumenCajaM3 =
    rule?.largo_caja_cm && rule?.ancho_caja_cm && rule?.alto_caja_cm
      ? (rule.largo_caja_cm * rule.ancho_caja_cm * rule.alto_caja_cm) / 1_000_000
      : null
  const volumenPaletaM3 = volumenCajaM3 ? volumenCajaM3 * regla.empaquesPorPaleta : null
  const pesoPaletaKg = rule?.peso_caja_kg ? rule.peso_caja_kg * regla.empaquesPorPaleta + PESO_PALETA_KG : null
  const altoPaletaCm = rule?.alto_caja_cm && filas ? rule.alto_caja_cm * filas + ALTO_BASE_PALETA_CM : null
  const tieneMedidas = !!(rule?.largo_caja_cm || rule?.ancho_caja_cm || rule?.alto_caja_cm || rule?.peso_caja_kg)

  const serialVolumenM3 =
    serialProfile?.largo_cm && serialProfile?.ancho_cm && serialProfile?.alto_cm
      ? (serialProfile.largo_cm * serialProfile.ancho_cm * serialProfile.alto_cm) / 1_000_000
      : null
  const pesoEquipo = serialProfile?.peso_unitario_kg ?? product.peso_unitario_kg ?? null

  const um = (product.unidad_medida ?? '').trim().toLowerCase()
  const unidadMedida = !um || ['unidad', 'und', 'u', 'un'].includes(um) ? 'unidades' : um
  const abc = product.clasificacion_abc ? String(product.clasificacion_abc).toUpperCase() : null
  const titleId = `pf-title-${product.id_producto}`

  function openEditor() {
    setFormTipo(rule?.tipo_empaque || 'CAJA')
    setFormUnits(String(rule?.unidades_por_caja ?? ''))
    setFormBoxesLayer(String(rule?.cajas_por_camada ?? ''))
    setFormLayers(String(rule?.numero_camadas ?? ''))
    setFormNotes(rule?.notas_armado ?? '')
    setFormLargo(rule?.largo_caja_cm ? String(rule.largo_caja_cm) : '')
    setFormAncho(rule?.ancho_caja_cm ? String(rule.ancho_caja_cm) : '')
    setFormAlto(rule?.alto_caja_cm ? String(rule.alto_caja_cm) : '')
    setFormPeso(rule?.peso_caja_kg ? String(rule.peso_caja_kg) : '')
    setPackingError(null)
    setEditingPacking(true)
  }

  async function handleSavePackaging(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!product) return
    setSavingPacking(true)
    setPackingError(null)
    try {
      await getEstrategiaManejo(modoManejo).guardarPerfil(product.id_producto, {
        tipo_empaque: formTipo,
        unidades_por_caja: formUnits,
        cajas_por_camada: formBoxesLayer,
        numero_camadas: formLayers,
        permite_puchos: usaPaleta,
        notas_armado: formNotes,
        largo_caja_cm: formLargo,
        ancho_caja_cm: formAncho,
        alto_caja_cm: formAlto,
        peso_caja_kg: formPeso
      })
      setEditingPacking(false)
      onPackagingUpdated?.()
    } catch (err: unknown) {
      setPackingError(err instanceof Error ? err.message : 'No se pudo guardar el empaque.')
    } finally {
      setSavingPacking(false)
    }
  }

  async function handleAddSerialUnit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!product || !nuevaSerie.trim()) return
    setGuardandoUnidad(true)
    setErrorUnidad(null)
    try {
      // La maquinaria se identifica solo por número de serie (sin tag RFID)
      await unidadSerializadaRepository.guardar({
        id_producto: product.id_producto,
        numero_serie: nuevaSerie.trim(),
        id_etiqueta: null,
        estado: 'DISPONIBLE'
      })
      setNuevaSerie('')
      setShowAddUnidad(false)
      const list = await unidadSerializadaRepository.obtenerPorProducto(product.id_producto)
      setUnits({ id: product.id_producto, list })
    } catch (err: unknown) {
      setErrorUnidad(err instanceof Error ? err.message : 'No se pudo registrar la unidad.')
    } finally {
      setGuardandoUnidad(false)
    }
  }

  const semaforo = stockInfo?.semaforo ? SEMAFORO[stockInfo.semaforo] : null

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window pf-window"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Encabezado */}
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id={titleId} className="pf-title">
              {product.nombre ?? product.descripcion}
            </h2>
            <ul className="pf-meta">
              <li>
                <span className="sku-badge">{product.sku}</span>
              </li>
              <li>{product.categoria?.nombre ?? 'Sin categoría'}</li>
              <li title={MODO_INFO[modoManejo].resumen}>{MODO_INFO[modoManejo].label}</li>
              {abc && (
                <li>
                  <span className={`mp-abc${abc === 'A' ? ' mp-abc-a' : abc === 'B' ? ' mp-abc-b' : ''}`}>{abc}</span>{' '}
                  Clase {abc}
                </li>
              )}
              {product.activo === false && (
                <li>
                  <span className="mc-tag">Inactivo</span>
                </li>
              )}
            </ul>
          </div>
          <button ref={closeRef} className="button secondary button-sm" type="button" onClick={onClose}>
            Cerrar
          </button>
        </header>

        {/* Situación en almacén */}
        <dl className="pf-stock" aria-label="Situación en almacén">
          <div>
            <dt>En almacén</dt>
            <dd>{loadingStock ? '…' : stockInfo ? `${num(stockInfo.unidades)} ${unidadMedida}` : 'Sin dato'}</dd>
          </div>
          {usaPaleta && (
            <div>
              <dt>Paletas activas</dt>
              <dd>{loadingStock ? '…' : stockInfo ? num(stockInfo.paletas) : 'Sin dato'}</dd>
            </div>
          )}
          {isSerializado && (
            <div>
              <dt>Unidades registradas</dt>
              <dd>{loadingUnidades ? '…' : num(unidadesSeriales.length)}</dd>
            </div>
          )}
          <div>
            <dt>Stock mínimo</dt>
            {editingMin ? (
              <dd>
                <form className="pf-min-form" onSubmit={guardarMinimo}>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    aria-label={`Stock mínimo en ${unidadMedida}`}
                    aria-invalid={minTexto !== '' && !minValido}
                    value={minValue}
                    autoFocus
                    onChange={(e) => setMinValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        setEditingMin(false)
                      }
                    }}
                  />
                  <button type="submit" className="btn-detail" disabled={savingMin || !minValido}>
                    {savingMin ? 'Guardando…' : 'Guardar'}
                  </button>
                  <button type="button" className="btn-detail" disabled={savingMin} onClick={() => setEditingMin(false)}>
                    Cancelar
                  </button>
                </form>
                {minTexto !== '' && !minValido && <span className="pf-min-hint">Escribe unidades enteras, sin decimales.</span>}
                {minError && (
                  <span className="pf-min-hint is-danger" role="alert">
                    {minError}
                  </span>
                )}
              </dd>
            ) : (
              <dd>
                {loadingStock ? '…' : stockInfo && stockInfo.minimo > 0 ? num(stockInfo.minimo) : 'Sin definir'}
                {isAdmin && !loadingStock && (
                  <button type="button" className="link-button pf-min-edit" onClick={abrirMinimo}>
                    {stockInfo && stockInfo.minimo > 0 ? 'Cambiar' : 'Definir'}
                  </button>
                )}
              </dd>
            )}
          </div>
          <div>
            <dt>Nivel</dt>
            <dd>
              {loadingStock ? (
                '…'
              ) : semaforo ? (
                <span className={`pf-level ${semaforo.tone}`}>{semaforo.label}</span>
              ) : (
                'Sin registro'
              )}
            </dd>
          </div>
        </dl>

        {packingError && (
          <p className="mi-alert is-danger" role="alert">
            {packingError}
          </p>
        )}

        {esSuelto ? (
          /* ============================ SUELTO EN CAMPO ============================ */
          <section className="pf-section" aria-labelledby="pf-suelto">
            <h3 id="pf-suelto" className="pf-section-title">
              Material suelto
            </h3>
            <p className="pf-note-text">
              Se guarda en la zona de campo y se cuenta en {unidadMedida}, siempre en números enteros. No lleva cajas,
              paletas ni tag RFID. Su stock se ingresa y se cuenta desde Inventario.
            </p>
          </section>
        ) : isSerializado ? (
          /* ============================ EQUIPO SERIALIZADO ============================ */
          <>
            <section className="pf-section" aria-labelledby="pf-equipo">
              <h3 id="pf-equipo" className="pf-section-title">
                Ficha del equipo
              </h3>
              <dl className="pf-facts">
                <div>
                  <dt>Peso</dt>
                  <dd>{pesoEquipo ? `${num(Number(pesoEquipo), 1)} kg` : 'Sin dato'}</dd>
                </div>
                <div>
                  <dt>Medidas (largo × ancho × alto)</dt>
                  <dd>
                    {serialProfile?.largo_cm && serialProfile?.ancho_cm && serialProfile?.alto_cm
                      ? `${serialProfile.largo_cm} × ${serialProfile.ancho_cm} × ${serialProfile.alto_cm} cm`
                      : 'Sin dato'}
                  </dd>
                </div>
                <div>
                  <dt>Volumen</dt>
                  <dd>{serialVolumenM3 !== null ? `${num(serialVolumenM3, 3)} m³` : 'Sin dato'}</dd>
                </div>
                <div>
                  <dt>Dónde se guarda</dt>
                  <dd>{UBICACION[serialProfile?.ubicacion_permitida ?? 'AMBAS']}</dd>
                </div>
                <div>
                  <dt>Equipo de izaje</dt>
                  <dd className={serialProfile?.requiere_equipo_izaje ? 'pf-warn' : undefined}>
                    {serialProfile?.requiere_equipo_izaje ? 'Requiere grúa o montacargas' : 'No requiere'}
                  </dd>
                </div>
              </dl>
              {serialProfile?.notas && <p className="pf-note">{serialProfile.notas}</p>}
            </section>

            <section className="pf-section" aria-labelledby="pf-unidades">
              <div className="pf-section-head">
                <h3 id="pf-unidades" className="pf-section-title">
                  Unidades por número de serie
                  <span className="tab-count">{unidadesSeriales.length}</span>
                </h3>
                {!showAddUnidad && (
                  <button className="button button-sm" type="button" onClick={() => setShowAddUnidad(true)}>
                    Registrar unidad
                  </button>
                )}
              </div>

              {errorUnidad && (
                <p className="mi-alert is-danger" role="alert">
                  {errorUnidad}
                </p>
              )}

              {showAddUnidad && (
                <form className="pf-inline-form" onSubmit={handleAddSerialUnit}>
                  <label>
                    Número de serie de fábrica
                    <input
                      value={nuevaSerie}
                      onChange={(e) => setNuevaSerie(e.target.value)}
                      placeholder="Ej. SN-GEN-2026-0042"
                      autoFocus
                      required
                    />
                  </label>
                  <button className="button" type="submit" disabled={guardandoUnidad}>
                    {guardandoUnidad ? 'Guardando…' : 'Guardar unidad'}
                  </button>
                  <button className="button secondary" type="button" onClick={() => setShowAddUnidad(false)}>
                    Cancelar
                  </button>
                </form>
              )}

              {loadingUnidades ? (
                <p className="mp-state">Cargando unidades…</p>
              ) : unidadesSeriales.length === 0 ? (
                <p className="pf-empty">Aún no hay unidades registradas de este equipo.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Número de serie</th>
                        <th scope="col">Almacén</th>
                        <th scope="col">Estado</th>
                        <th scope="col">Ingreso</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unidadesSeriales.map((u) => {
                        const est = ESTADO_UNIDAD[u.estado] ?? {
                          label: capitalizar(u.estado.toLowerCase().replace(/_/g, ' ')),
                          tone: ''
                        }
                        return (
                          <tr key={u.id_unidad}>
                            <td>
                              <strong>{u.numero_serie}</strong>
                            </td>
                            <td>{u.almacen?.nombre ?? 'Sin asignar'}</td>
                            <td>
                              <span className={`pf-level ${est.tone}`}>{est.label}</span>
                            </td>
                            <td>{new Date(u.fecha_ingreso).toLocaleDateString('es-PE')}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : editingPacking ? (
          /* ============================ EDITAR EMPAQUE ============================ */
          <form className="product-form mp-form pf-section" onSubmit={handleSavePackaging} aria-labelledby="pf-edit">
            <h3 id="pf-edit" className="pf-section-title">
              {rule ? 'Modificar empaque' : 'Asignar regla de empaque'}
            </h3>
            <div className="pf-edit-grid">
              <div className="mp-form-main">
                <div className="mp-fields mp-fields-2">
                  <label>
                    Tipo de empaque
                    <select value={formTipo} onChange={(e) => setFormTipo(e.target.value)}>
                      {TIPOS_EMPAQUE.map((t) => (
                        <option key={t.value} value={t.value}>
                          {capitalizar(t.singular)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Unidades por {formSingular}
                    <input type="number" min="0" step="1" value={formUnits} onChange={(e) => setFormUnits(e.target.value)} placeholder="Por definir" />
                  </label>
                  {usaPaleta && (
                    <>
                      <label>
                        {capitalizar(formPlural)} por fila
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={formBoxesLayer}
                          onChange={(e) => setFormBoxesLayer(e.target.value)}
                          placeholder="Por definir"
                        />
                      </label>
                      <label>
                        Filas por paleta
                        <input type="number" min="0" step="1" value={formLayers} onChange={(e) => setFormLayers(e.target.value)} placeholder="Por definir" />
                      </label>
                    </>
                  )}
                </div>
                <p className="mp-hint">
                  Si aún no sabes cómo viene paletizado, déjalo en blanco: queda como paletizado por definir. La orden se
                  aprueba por cantidad y el empaque se anota al llegar, en su packing list.
                </p>

                <p className="mp-subhead">Medidas de cada {formSingular}</p>
                <div className="mp-fields mp-fields-4">
                  <label>
                    Largo (cm)
                    <input type="number" min="0" step="0.1" value={formLargo} onChange={(e) => setFormLargo(e.target.value)} />
                  </label>
                  <label>
                    Ancho (cm)
                    <input type="number" min="0" step="0.1" value={formAncho} onChange={(e) => setFormAncho(e.target.value)} />
                  </label>
                  <label>
                    Alto (cm)
                    <input type="number" min="0" step="0.1" value={formAlto} onChange={(e) => setFormAlto(e.target.value)} />
                  </label>
                  <label>
                    Peso (kg)
                    <input type="number" min="0" step="0.01" value={formPeso} onChange={(e) => setFormPeso(e.target.value)} />
                  </label>
                </div>

                {usaPaleta && (
                  <label>
                    Cómo se arma la paleta (opcional)
                    <input
                      value={formNotes}
                      onChange={(e) => setFormNotes(e.target.value)}
                      placeholder="Ej. 6 cajas horizontales y 2 verticales"
                    />
                  </label>
                )}
              </div>

              <aside className="mp-preview">
                <p className="mp-preview-title">Así queda el empaque</p>
                <EmpaqueJerarquia
                  tipoEmpaque={formTipo}
                  unidadesPorEmpaque={formUnits}
                  empaquesPorFila={formBoxesLayer}
                  filasPorPaleta={formLayers}
                  usaPaleta={usaPaleta}
                />
              </aside>
            </div>

            <div className="mp-form-actions">
              <button className="button" type="submit" disabled={savingPacking}>
                {savingPacking ? 'Guardando…' : 'Guardar empaque'}
              </button>
              <button className="button secondary" type="button" onClick={() => setEditingPacking(false)}>
                Cancelar
              </button>
            </div>
          </form>
        ) : !rule ? (
          /* ============================ SIN REGLA ============================ */
          <section className="pf-section pf-missing">
            <h3 className="pf-section-title">{usaPaleta ? 'Paletizado por definir' : 'Empaque por definir'}</h3>
            <p className="pf-note-text">
              Aún no se sabe cómo viene, así que no se calcula cuántas {usaPaleta ? 'paletas' : 'cajas'} ocupa. Se anota
              al llegar la mercadería, en el packing list de la orden (ahí se generan sus códigos), o aquí.
            </p>
            <div>
              <button className="button" type="button" onClick={openEditor}>
                Definir el empaque
              </button>
            </div>
          </section>
        ) : (
          /* ============================ EMPAQUE ============================ */
          <>
            <section className="pf-section" aria-labelledby="pf-empaque">
              <div className="pf-section-head">
                <h3 id="pf-empaque" className="pf-section-title">
                  {usaPaleta ? 'Cómo se empaca y paletiza' : 'Cómo se empaca'}
                </h3>
                <button className="button secondary button-sm" type="button" onClick={openEditor}>
                  Modificar empaque
                </button>
              </div>
              <EmpaqueJerarquia
                tipoEmpaque={regla.tipoEmpaque}
                unidadesPorEmpaque={regla.unidadesPorEmpaque}
                empaquesPorFila={regla.empaquesPorFila}
                filasPorPaleta={regla.filasPorPaleta}
                usaPaleta={usaPaleta}
              />
              <dl className="pf-facts">
                <div>
                  <dt>Unidades por {empSingular}</dt>
                  <dd>{formatoNumero(regla.unidadesPorEmpaque)}</dd>
                </div>
                {usaPaleta && (
                  <>
                    <div>
                      <dt>{capitalizar(empPlural)} por fila</dt>
                      <dd>{formatoNumero(regla.empaquesPorFila)}</dd>
                    </div>
                    <div>
                      <dt>Filas por paleta</dt>
                      <dd>{formatoNumero(regla.filasPorPaleta)}</dd>
                    </div>
                    <div>
                      <dt>{capitalizar(empPlural)} por paleta</dt>
                      <dd>{formatoNumero(regla.empaquesPorPaleta)}</dd>
                    </div>
                  </>
                )}
                <div className="pf-fact-wide">
                  <dt>Al despachar</dt>
                  <dd>
                    {usaPaleta
                      ? `Paletas completas y como máximo un pucho con un ${empSingular} abierto`
                      : 'Cajas cerradas y como máximo una caja abierta'}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="pf-section" aria-labelledby="pf-medidas">
              <h3 id="pf-medidas" className="pf-section-title">
                Medidas y peso
              </h3>
              {tieneMedidas ? (
                <dl className="pf-facts">
                  <div>
                    <dt>Medidas de cada {empSingular}</dt>
                    <dd>
                      {rule.largo_caja_cm ?? '?'} × {rule.ancho_caja_cm ?? '?'} × {rule.alto_caja_cm ?? '?'} cm
                    </dd>
                  </div>
                  <div>
                    <dt>Peso de cada {empSingular}</dt>
                    <dd>{rule.peso_caja_kg ? `${num(Number(rule.peso_caja_kg), 2)} kg` : 'Sin dato'}</dd>
                  </div>
                  {volumenCajaM3 !== null && (
                    <div>
                      <dt>Volumen de cada {empSingular}</dt>
                      <dd>{num(volumenCajaM3, 4)} m³</dd>
                    </div>
                  )}
                  {usaPaleta && altoPaletaCm !== null && (
                    <div>
                      <dt>Alto de la paleta</dt>
                      <dd>
                        {num(altoPaletaCm, 1)} cm <span className="pf-dd-note">incluye {ALTO_BASE_PALETA_CM} cm de base</span>
                      </dd>
                    </div>
                  )}
                  {usaPaleta && volumenPaletaM3 !== null && (
                    <div>
                      <dt>Volumen de la paleta</dt>
                      <dd>{num(volumenPaletaM3, 3)} m³</dd>
                    </div>
                  )}
                  {usaPaleta && pesoPaletaKg !== null && (
                    <div>
                      <dt>Peso de la paleta</dt>
                      <dd>
                        {num(pesoPaletaKg, 1)} kg <span className="pf-dd-note">incluye {PESO_PALETA_KG} kg de madera</span>
                      </dd>
                    </div>
                  )}
                </dl>
              ) : (
                <p className="pf-empty">
                  Sin medidas registradas. Agrégalas en Modificar empaque para{' '}
                  {usaPaleta ? 'estimar el alto, volumen y peso de la paleta.' : `calcular el volumen de cada ${empSingular}.`}
                </p>
              )}
            </section>

            {usaPaleta && (
              <section className="pf-section" aria-labelledby="pf-armado">
                <h3 id="pf-armado" className="pf-section-title">
                  Patrón de armado
                </h3>
                {rule.notas_armado ? (
                  <p className="pf-note">{rule.notas_armado}</p>
                ) : (
                  <p className="pf-empty">Sin indicaciones de armado.</p>
                )}
                {rule.imagen_armado_path &&
                  (loadingImage ? (
                    <p className="mp-state">Cargando el diagrama…</p>
                  ) : signedImageUrl ? (
                    <figure className="pf-diagram">
                      <img src={signedImageUrl} alt={`Diagrama de armado de ${product.sku}`} />
                      <figcaption>
                        <a href={signedImageUrl} target="_blank" rel="noreferrer" className="link-button">
                          Abrir el diagrama en otra pestaña
                        </a>
                      </figcaption>
                    </figure>
                  ) : (
                    <p className="mi-alert is-warning">No se pudo abrir el diagrama. Revisa que tengas permiso de lectura.</p>
                  ))}
              </section>
            )}
          </>
        )}

        {/* Pie */}
        {onDeleteProduct && (
          <footer className="pf-foot">
            <button
              className="pf-delete"
              type="button"
              onClick={() => {
                const target = product
                onClose()
                onDeleteProduct(target)
              }}
            >
              Eliminar producto
            </button>
          </footer>
        )}
      </div>
    </div>
  )
}
