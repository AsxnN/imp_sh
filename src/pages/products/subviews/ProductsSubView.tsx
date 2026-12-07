import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { logCatalogChange } from '../../../lib/audit'
import { EmpaqueJerarquia } from '../components/EmpaqueJerarquia'
import { SKU_EJEMPLO, siguienteSku } from '../sku'
import {
  MODO_INFO,
  TIPOS_EMPAQUE,
  calcularPaleta,
  capitalizar,
  concordar,
  describirEmpaque,
  etiquetaModo,
  formatoNumero,
  leerRegla,
  nombreEmpaque,
  MODOS_ACTIVOS,
  normalizarModo,
  type ModoActivo
} from '../empaque'
import { productoRepository } from '../repositories/ProductRepository'
import { getEstrategiaManejo } from '../strategies/RegistroEstrategias'
import { empaquePorDefinir } from '../strategies/PaletizadoStrategy'
import {
  getProductRule,
  getProductSerialProfile,
  type Category,
  type PackingFormData,
  type Product,
  type Rule,
  type SerializedFormData
} from '../types'

const UNIDADES = ['UNIDAD', 'PIEZA', 'EQUIPO', 'CAJA', 'ROLLO', 'SET', 'METRO']

type Props = {
  products: Product[]
  categories: Category[]
  loading: boolean
  onRefresh: () => void
  onError: (msg: string | null) => void
  onViewDetail: (prod: Product) => void
  onDeleteProduct?: (prod: Product) => void
}

export function ProductsSubView({
  products,
  categories,
  loading,
  onRefresh,
  onError,
  onViewDetail,
  onDeleteProduct
}: Props) {
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [saving, setSaving] = useState(false)

  // 1. Campos Generales del Producto
  const [sku, setSku] = useState('')
  const [nombre, setNombre] = useState('')
  const [idCategoria, setIdCategoria] = useState('')
  const [unidadMedida, setUnidadMedida] = useState('UNIDAD')
  const [pesoUnitario, setPesoUnitario] = useState('')
  const [costoUnitario, setCostoUnitario] = useState('')
  const [clasificacionAbc, setClasificacionAbc] = useState('B')
  const [activo, setActivo] = useState(true)

  // 2. Modo de manejo detectado según categoría seleccionada
  const selectedCategory = useMemo(() => {
    return categories.find((c) => String(c.id_categoria) === idCategoria) || null
  }, [categories, idCategoria])

  const currentModo = normalizarModo(selectedCategory?.modo_manejo)
  const isSerializado = currentModo === 'SERIALIZADO'
  const usaPaleta = currentModo === 'PALETIZADO'
  const esSuelto = currentModo === 'SUELTO_CAMPO'

  // Categorías seleccionables: solo activas (más la actual si se está editando)
  const selectableCategories = useMemo(
    () => categories.filter((c) => c.activo !== false || String(c.id_categoria) === idCategoria),
    [categories, idCategoria]
  )

  // 3. Campos de empaque: PALETIZADO y POR CAJA
  // (en BD: cajas_por_camada = empaques por fila, numero_camadas = filas por paleta)
  const [tipoEmpaque, setTipoEmpaque] = useState('CAJA')
  const [unidadesPorCaja, setUnidadesPorCaja] = useState('')
  const [cajasPorCamada, setCajasPorCamada] = useState('')
  const [numeroCamadas, setNumeroCamadas] = useState('')
  const [largoCm, setLargoCm] = useState('')
  const [anchoCm, setAnchoCm] = useState('')
  const [altoCm, setAltoCm] = useState('')
  const [pesoCajaKg, setPesoCajaKg] = useState('')
  const [notasArmado, setNotasArmado] = useState('')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [currentImagePath, setCurrentImagePath] = useState<string | null>(null)

  // 4. Campos específicos: MODO SERIALIZADO
  const [serialPesoKg, setSerialPesoKg] = useState('')
  const [serialLargoCm, setSerialLargoCm] = useState('')
  const [serialAnchoCm, setSerialAnchoCm] = useState('')
  const [serialAltoCm, setSerialAltoCm] = useState('')
  const [serialRequiereIzaje, setSerialRequiereIzaje] = useState(false)
  const [serialUbicacion, setSerialUbicacion] = useState<'CAMPO' | 'RACK' | 'AMBAS'>('AMBAS')
  const [serialNotas, setSerialNotas] = useState('')

  // Filtros de tabla
  const [filterCategory, setFilterCategory] = useState('')
  const [search, setSearch] = useState('')
  const [filterMode, setFilterMode] = useState<'' | ModoActivo>('')

  const empaqueSingular = nombreEmpaque(tipoEmpaque, 1)
  const empaquePlural = nombreEmpaque(tipoEmpaque, 2)

  // Cálculos en tiempo real del empaque
  const metrics = useMemo(() => {
    const calc = calcularPaleta(unidadesPorCaja, cajasPorCamada, numeroCamadas)
    const l = Number(largoCm) || 0
    const w = Number(anchoCm) || 0
    const h = Number(altoCm) || 0
    const pEmpaque = Number(pesoCajaKg) || 0

    const volCajaM3 = l > 0 && w > 0 && h > 0 ? (l * w * h) / 1000000 : null
    const volPaletaM3 = volCajaM3 ? volCajaM3 * calc.empaquesPorPaleta : null

    // Estimaciones con tarima estándar: +15 cm de alto y +25 kg de peso
    const altoSugeridoCm = h > 0 ? h * calc.filasPorPaleta + 15 : null
    const pesoSugeridoKg = pEmpaque > 0 ? pEmpaque * calc.empaquesPorPaleta + 25 : null

    return { ...calc, volCajaM3, volPaletaM3, altoSugeridoCm, pesoSugeridoKg }
  }, [cajasPorCamada, numeroCamadas, unidadesPorCaja, largoCm, anchoCm, altoCm, pesoCajaKg])

  // Volumen calculado para serializado
  const serialVolumenM3 = useMemo(() => {
    const l = Number(serialLargoCm) || 0
    const w = Number(serialAnchoCm) || 0
    const h = Number(serialAltoCm) || 0
    return l > 0 && w > 0 && h > 0 ? (l * w * h) / 1000000 : null
  }, [serialLargoCm, serialAnchoCm, serialAltoCm])

  const filtered = useMemo(() => {
    return products.filter((p) => {
      const matchCat = filterCategory === '' || String(p.id_categoria) === filterCategory
      const q = search.trim().toLowerCase()
      const matchQ =
        q === '' ||
        p.sku.toLowerCase().includes(q) ||
        (p.nombre ?? p.descripcion).toLowerCase().includes(q)
      return matchCat && matchQ
    })
  }, [products, filterCategory, search])

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files && event.target.files[0]) {
      setImageFile(event.target.files[0])
    } else {
      setImageFile(null)
    }
  }

  function resetForm() {
    setEditing(null)
    setSku('')
    setNombre('')
    setIdCategoria('')
    setUnidadMedida('UNIDAD')
    setPesoUnitario('')
    setCostoUnitario('')
    setClasificacionAbc('B')
    setActivo(true)

    // Reset empaque
    setTipoEmpaque('CAJA')
    setUnidadesPorCaja('')
    setCajasPorCamada('')
    setNumeroCamadas('')
    setLargoCm('')
    setAnchoCm('')
    setAltoCm('')
    setPesoCajaKg('')
    setNotasArmado('')
    setImageFile(null)
    setCurrentImagePath(null)

    // Reset Serializado
    setSerialPesoKg('')
    setSerialLargoCm('')
    setSerialAnchoCm('')
    setSerialAltoCm('')
    setSerialRequiereIzaje(false)
    setSerialUbicacion('AMBAS')
    setSerialNotas('')

    setShowForm(false)
  }

  function calcularSiguienteSkuLocal(): string {
    return siguienteSku(products.map((p) => p.sku))
  }

  async function startCreate() {
    resetForm()
    // 1. Asignar de inmediato el correlativo SKU0001 local
    const localNextSku = calcularSiguienteSkuLocal()
    setSku(localNextSku)
    setShowForm(true)

    // 2. Validar con base de datos por si hubo creaciones concurrentes
    try {
      const dbNextSku = await productoRepository.obtenerSiguienteSku()
      if (dbNextSku) {
        setSku(dbNextSku)
      }
    } catch {
      // Mantiene el calculado localmente
    }
  }

  function startEdit(p: Product) {
    setEditing(p)
    setSku(p.sku)
    setNombre(p.nombre ?? p.descripcion)
    setIdCategoria(p.id_categoria ? String(p.id_categoria) : '')
    setUnidadMedida(p.unidad_medida ?? 'UNIDAD')
    setPesoUnitario(p.peso_unitario_kg ? String(p.peso_unitario_kg) : '')
    setCostoUnitario(p.costo_unitario ? String(p.costo_unitario) : '')
    setClasificacionAbc(p.clasificacion_abc ?? 'B')
    setActivo(p.activo !== false)

    // Cargar perfil según corresponda
    const rule: Rule | null = getProductRule(p)
    if (rule) {
      setTipoEmpaque(rule.tipo_empaque || 'CAJA')
      setUnidadesPorCaja(String(rule.unidades_por_caja ?? ''))
      setCajasPorCamada(String(rule.cajas_por_camada ?? rule.cajas_por_camita ?? ''))
      setNumeroCamadas(String(rule.numero_camadas ?? rule.camitas_por_paleta ?? ''))
      setLargoCm(rule.largo_caja_cm ? String(rule.largo_caja_cm) : '')
      setAnchoCm(rule.ancho_caja_cm ? String(rule.ancho_caja_cm) : '')
      setAltoCm(rule.alto_caja_cm ? String(rule.alto_caja_cm) : '')
      setPesoCajaKg(rule.peso_caja_kg ? String(rule.peso_caja_kg) : '')
      setNotasArmado(rule.notas_armado ?? '')
      setCurrentImagePath(rule.imagen_armado_path ?? null)
    } else {
      setTipoEmpaque('CAJA')
      setUnidadesPorCaja('')
      setCajasPorCamada('')
      setNumeroCamadas('')
      setLargoCm('')
      setAnchoCm('')
      setAltoCm('')
      setPesoCajaKg('')
      setNotasArmado('')
      setCurrentImagePath(null)
    }

    const serialProfile = getProductSerialProfile(p)
    if (serialProfile) {
      setSerialPesoKg(serialProfile.peso_unitario_kg ? String(serialProfile.peso_unitario_kg) : '')
      setSerialLargoCm(serialProfile.largo_cm ? String(serialProfile.largo_cm) : '')
      setSerialAnchoCm(serialProfile.ancho_cm ? String(serialProfile.ancho_cm) : '')
      setSerialAltoCm(serialProfile.alto_cm ? String(serialProfile.alto_cm) : '')
      setSerialRequiereIzaje(serialProfile.requiere_equipo_izaje ?? false)
      setSerialUbicacion(serialProfile.ubicacion_permitida || 'AMBAS')
      setSerialNotas(serialProfile.notas ?? '')
    } else {
      setSerialPesoKg(p.peso_unitario_kg ? String(p.peso_unitario_kg) : '')
      setSerialLargoCm('')
      setSerialAnchoCm('')
      setSerialAltoCm('')
      setSerialRequiereIzaje(false)
      setSerialUbicacion('AMBAS')
      setSerialNotas('')
    }

    setImageFile(null)
    setShowForm(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const skuClean = sku.trim()
    const nombreClean = nombre.trim()

    if (!skuClean || !nombreClean) {
      onError('El SKU y el nombre del producto son obligatorios.')
      return
    }
    if (!idCategoria) {
      onError('Selecciona una categoría: define cómo se maneja el producto (paletizado, por caja, suelto en campo o serializado).')
      return
    }

    setSaving(true)
    onError(null)

    try {
      // 1. Guardar o actualizar registro base en producto
      const productPayload: Partial<Product> = {
        sku: skuClean,
        nombre: nombreClean,
        descripcion: nombreClean,
        id_categoria: idCategoria ? Number(idCategoria) : null,
        unidad_medida: unidadMedida.trim() || 'UNIDAD',
        peso_unitario_kg: isSerializado
          ? (serialPesoKg ? Number(serialPesoKg) : null)
          : (pesoUnitario ? Number(pesoUnitario) : null),
        costo_unitario: costoUnitario ? Number(costoUnitario) : null,
        clasificacion_abc: clasificacionAbc || null,
        activo
      }

      if (editing?.id_producto) {
        productPayload.id_producto = editing.id_producto
      }

      const savedProduct = await productoRepository.guardar(productPayload)
      const targetId = savedProduct.id_producto

      // 2. Persistir perfil específico a través de la Estrategia correspondiente
      const strategy = getEstrategiaManejo(currentModo)

      if (isSerializado) {
        const serialData: SerializedFormData = {
          peso_unitario_kg: serialPesoKg,
          largo_cm: serialLargoCm,
          ancho_cm: serialAnchoCm,
          alto_cm: serialAltoCm,
          requiere_equipo_izaje: serialRequiereIzaje,
          ubicacion_permitida: serialUbicacion,
          atributos: {},
          notas: serialNotas
        }
        await strategy.guardarPerfil(targetId, serialData)
      } else if (esSuelto) {
        // Suelto en campo: no lleva regla de empaque; se cuenta por unidad
        await strategy.guardarPerfil(targetId, {})
      } else {
        const packingData: PackingFormData = {
          tipo_empaque: tipoEmpaque,
          unidades_por_caja: unidadesPorCaja,
          cajas_por_camada: cajasPorCamada,
          numero_camadas: numeroCamadas,
          permite_puchos: usaPaleta,
          notas_armado: notasArmado,
          largo_caja_cm: largoCm,
          ancho_caja_cm: anchoCm,
          alto_caja_cm: altoCm,
          peso_caja_kg: pesoCajaKg
        }
        await strategy.guardarPerfil(targetId, packingData, imageFile)
      }

      await logCatalogChange({
        tabla: 'producto',
        operacion: editing ? 'UPDATE' : 'INSERT',
        id_registro: Number(targetId),
        datos_nuevos: { producto: productPayload, modo: currentModo }
      })

      resetForm()
      onRefresh()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado al guardar el producto.'
      onError(msg)
    } finally {
      setSaving(false)
    }
  }

  const modeCounts = useMemo(() => {
    const counts: Record<string, number> = { PALETIZADO: 0, PICKING_CAJA: 0, SUELTO_CAMPO: 0, SERIALIZADO: 0 }
    for (const p of products) counts[normalizarModo(p.categoria?.modo_manejo)] += 1
    return counts
  }, [products])

  const visible = useMemo(
    () => (filterMode === '' ? filtered : filtered.filter((p) => normalizarModo(p.categoria?.modo_manejo) === filterMode)),
    [filtered, filterMode]
  )

  const hasFilters = filterCategory !== '' || search !== '' || filterMode !== ''

  return (
    <section className="mp-view">
      {/* Formulario de alta y edición */}
      {showForm && (
        <div className="mp-form-panel">
          <header className="mp-form-head">
            <div>
              <h2 className="mp-form-title">{editing ? `Editar ${editing.sku}` : 'Registrar producto'}</h2>
              <p className="mp-form-sub">
                {selectedCategory
                  ? `${MODO_INFO[currentModo].label}: ${MODO_INFO[currentModo].resumen}`
                  : 'Elige la categoría primero: define si el producto va en paletas, por caja o por número de serie.'}
              </p>
            </div>
            <button type="button" className="button secondary button-sm" onClick={resetForm}>
              Cerrar
            </button>
          </header>

          <form className="product-form mp-form" onSubmit={handleSave}>
            <div className="mp-form-grid">
              <div className="mp-form-main">
                <fieldset className="mp-fieldset">
                  <legend>Datos generales</legend>
                  <div className="mp-fields mp-fields-2">
                    <label>
                      <span className="mp-label-row">
                        <span>SKU</span>
                        {!editing && (
                          <button
                            type="button"
                            className="link-button mp-inline-link"
                            onClick={async () => {
                              const local = calcularSiguienteSkuLocal()
                              setSku(local)
                              try {
                                const remote = await productoRepository.obtenerSiguienteSku()
                                if (remote) setSku(remote)
                              } catch {
                                // Mantiene el calculado localmente
                              }
                            }}
                          >
                            Usar siguiente SKU
                          </button>
                        )}
                      </span>
                      <input
                        value={sku}
                        onChange={(e) => setSku(e.target.value.toUpperCase())}
                        placeholder={SKU_EJEMPLO}
                        required
                      />
                    </label>

                    <label>
                      Nombre
                      <input
                        value={nombre}
                        onChange={(e) => setNombre(e.target.value)}
                        placeholder="Ej. Generador diésel 5.5 kVA"
                        required
                      />
                    </label>

                    <label>
                      Categoría
                      <select value={idCategoria} onChange={(e) => setIdCategoria(e.target.value)} required>
                        <option value="">Selecciona una categoría</option>
                        {selectableCategories.map((c) => (
                          <option key={c.id_categoria} value={String(c.id_categoria)}>
                            {c.nombre} ({etiquetaModo(c.modo_manejo).toLowerCase()})
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Unidad de medida
                      <select value={unidadMedida} onChange={(e) => setUnidadMedida(e.target.value)}>
                        {UNIDADES.map((u) => (
                          <option key={u} value={u}>
                            {capitalizar(u.toLowerCase())}
                          </option>
                        ))}
                      </select>
                    </label>

                    {!isSerializado && (
                      <label>
                        Peso de una unidad suelta (kg)
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          value={pesoUnitario}
                          onChange={(e) => setPesoUnitario(e.target.value)}
                          placeholder="0.250"
                        />
                      </label>
                    )}

                    <label>
                      Costo unitario (USD)
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={costoUnitario}
                        onChange={(e) => setCostoUnitario(e.target.value)}
                        placeholder="120.00"
                      />
                    </label>

                    <label>
                      Clasificación ABC
                      <select value={clasificacionAbc} onChange={(e) => setClasificacionAbc(e.target.value)}>
                        <option value="A">A: alta rotación</option>
                        <option value="B">B: rotación media</option>
                        <option value="C">C: baja rotación</option>
                      </select>
                    </label>

                    <label className="mp-check">
                      <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
                      <span>Activo en el catálogo</span>
                    </label>
                  </div>
                </fieldset>

                {isSerializado ? (
                  <fieldset className="mp-fieldset">
                    <legend>Ficha del equipo</legend>
                    <p className="mp-hint">
                      Cada unidad se identifica por su número de serie de fábrica. No lleva tag RFID, empaque ni paletas.
                    </p>
                    <div className="mp-fields mp-fields-4">
                      <label>
                        Peso (kg)
                        <input type="number" min="0" step="0.1" value={serialPesoKg} onChange={(e) => setSerialPesoKg(e.target.value)} placeholder="185.5" />
                      </label>
                      <label>
                        Largo (cm)
                        <input type="number" min="0" step="0.1" value={serialLargoCm} onChange={(e) => setSerialLargoCm(e.target.value)} placeholder="90" />
                      </label>
                      <label>
                        Ancho (cm)
                        <input type="number" min="0" step="0.1" value={serialAnchoCm} onChange={(e) => setSerialAnchoCm(e.target.value)} placeholder="60" />
                      </label>
                      <label>
                        Alto (cm)
                        <input type="number" min="0" step="0.1" value={serialAltoCm} onChange={(e) => setSerialAltoCm(e.target.value)} placeholder="75" />
                      </label>
                    </div>
                    <div className="mp-fields mp-fields-2">
                      <label>
                        Dónde se puede guardar
                        <select value={serialUbicacion} onChange={(e) => setSerialUbicacion(e.target.value as 'CAMPO' | 'RACK' | 'AMBAS')}>
                          <option value="AMBAS">En piso o en rack reforzado</option>
                          <option value="CAMPO">Solo en piso (sobredimensionado)</option>
                          <option value="RACK">Solo en rack</option>
                        </select>
                      </label>
                      <label className="mp-check">
                        <input type="checkbox" checked={serialRequiereIzaje} onChange={(e) => setSerialRequiereIzaje(e.target.checked)} />
                        <span>Necesita grúa o montacargas pesado</span>
                      </label>
                    </div>
                    <label>
                      Notas técnicas
                      <input value={serialNotas} onChange={(e) => setSerialNotas(e.target.value)} placeholder="Ej. Revisar aceite hidráulico antes del despacho" />
                    </label>
                  </fieldset>
                ) : esSuelto ? (
                  <fieldset className="mp-fieldset">
                    <legend>Material suelto</legend>
                    <p className="mp-hint">
                      Se guarda en la zona de campo y se cuenta en números enteros, en su unidad de medida. No lleva cajas,
                      paletas ni tag RFID, así que no necesita regla de empaque.
                    </p>
                  </fieldset>
                ) : (
                  <fieldset className="mp-fieldset">
                    <legend>{usaPaleta ? 'Empaque y paletizado' : 'Empaque'}</legend>
                    <p className="mp-hint">
                      {usaPaleta
                        ? `Las paletas completas van cerradas. Solo el pucho puede tener 1 ${empaqueSingular} ${concordar(tipoEmpaque, 1, "abiert")}.`
                        : 'Se controla por empaques cerrados y como máximo 1 abierto. No lleva paletas ni tag RFID.'}
                    </p>
                    <div className="mp-fields mp-fields-4">
                      <label>
                        Tipo de empaque
                        <select value={tipoEmpaque} onChange={(e) => setTipoEmpaque(e.target.value)}>
                          {TIPOS_EMPAQUE.map((t) => (
                            <option key={t.value} value={t.value}>
                              {capitalizar(t.singular)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Unidades por {empaqueSingular}
                        <input type="number" min="0" step="1" value={unidadesPorCaja} onChange={(e) => setUnidadesPorCaja(e.target.value)} placeholder="Por definir" />
                      </label>
                      {usaPaleta && (
                        <>
                          <label>
                            {capitalizar(empaquePlural)} por fila
                            <input type="number" min="0" step="1" value={cajasPorCamada} onChange={(e) => setCajasPorCamada(e.target.value)} placeholder="Por definir" />
                          </label>
                          <label>
                            Filas por paleta
                            <input type="number" min="0" step="1" value={numeroCamadas} onChange={(e) => setNumeroCamadas(e.target.value)} placeholder="Por definir" />
                          </label>
                        </>
                      )}
                    </div>
                    <p className="mp-hint">
                      Si aún no sabes cómo viene paletizado, deja estos datos en blanco: queda como paletizado por
                      definir. La orden se aprueba por cantidad y el empaque se anota al llegar, en su packing list.
                    </p>

                    <p className="mp-subhead">Medidas y peso de cada {empaqueSingular} (opcional)</p>
                    <div className="mp-fields mp-fields-4">
                      <label>
                        Largo (cm)
                        <input type="number" min="0" step="0.1" value={largoCm} onChange={(e) => setLargoCm(e.target.value)} placeholder="40" />
                      </label>
                      <label>
                        Ancho (cm)
                        <input type="number" min="0" step="0.1" value={anchoCm} onChange={(e) => setAnchoCm(e.target.value)} placeholder="30" />
                      </label>
                      <label>
                        Alto (cm)
                        <input type="number" min="0" step="0.1" value={altoCm} onChange={(e) => setAltoCm(e.target.value)} placeholder="25" />
                      </label>
                      <label>
                        Peso (kg)
                        <input type="number" min="0" step="0.01" value={pesoCajaKg} onChange={(e) => setPesoCajaKg(e.target.value)} placeholder="12.5" />
                      </label>
                    </div>

                    {usaPaleta && (
                      <div className="mp-fields mp-fields-2">
                        <label>
                          Notas del armado (opcional)
                          <input value={notasArmado} onChange={(e) => setNotasArmado(e.target.value)} placeholder="Ej. Traba 3x2, etiquetas hacia afuera" />
                        </label>
                        <label>
                          Diagrama del armado (PNG, JPG o WebP)
                          <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={handleFileChange} />
                          {imageFile ? (
                            <span className="mp-file-note is-new">Nuevo: {imageFile.name}</span>
                          ) : currentImagePath ? (
                            <span className="mp-file-note">Guardado: {currentImagePath.split('/').pop()}</span>
                          ) : null}
                        </label>
                      </div>
                    )}
                  </fieldset>
                )}
              </div>

              {/* Resumen en vivo del empaque */}
              <aside className="mp-preview" aria-live="polite">
                <h3 className="mp-preview-title">
                  {isSerializado ? 'Así se registra el equipo' : esSuelto ? 'Así se controla' : 'Así queda el empaque'}
                </h3>
                {!selectedCategory ? (
                  <p className="mp-hint">El resumen aparece al elegir la categoría.</p>
                ) : esSuelto ? (
                  <dl className="mp-preview-list">
                    <div>
                      <dt>Dónde se guarda</dt>
                      <dd>Zona de campo</dd>
                    </div>
                    <div>
                      <dt>Cómo se cuenta</dt>
                      <dd>{capitalizar(unidadMedida.toLowerCase())}, en números enteros</dd>
                    </div>
                  </dl>
                ) : isSerializado ? (
                  <dl className="mp-preview-list">
                    <div>
                      <dt>Volumen por equipo</dt>
                      <dd>{serialVolumenM3 ? `${serialVolumenM3.toFixed(3)} m³` : 'Ingresa las medidas'}</dd>
                    </div>
                    <div>
                      <dt>Peso</dt>
                      <dd>{serialPesoKg ? `${serialPesoKg} kg` : 'Sin dato'}</dd>
                    </div>
                    <div>
                      <dt>Manipulación</dt>
                      <dd>{serialRequiereIzaje ? 'Con equipo de izaje' : 'Manual o montacargas estándar'}</dd>
                    </div>
                  </dl>
                ) : empaquePorDefinir({ unidades_por_caja: unidadesPorCaja, cajas_por_camada: cajasPorCamada, numero_camadas: numeroCamadas }, usaPaleta) ? (
                  <p className="pf-level is-warning">Paletizado por definir. Se anota al llegar, en el packing list de la orden.</p>
                ) : (
                  <>
                    <EmpaqueJerarquia
                      tipoEmpaque={tipoEmpaque}
                      unidadesPorEmpaque={unidadesPorCaja}
                      empaquesPorFila={cajasPorCamada}
                      filasPorPaleta={numeroCamadas}
                      usaPaleta={usaPaleta}
                    />
                    {usaPaleta && (
                      <dl className="mp-preview-list">
                        <div>
                          <dt>Alto de la paleta</dt>
                          <dd>{metrics.altoSugeridoCm ? `${metrics.altoSugeridoCm.toFixed(0)} cm` : 'Falta el alto'}</dd>
                        </div>
                        <div>
                          <dt>Peso de la paleta</dt>
                          <dd>{metrics.pesoSugeridoKg ? `${metrics.pesoSugeridoKg.toFixed(1)} kg` : 'Falta el peso'}</dd>
                        </div>
                        <div>
                          <dt>Volumen de la paleta</dt>
                          <dd>{metrics.volPaletaM3 ? `${metrics.volPaletaM3.toFixed(3)} m³` : 'Faltan medidas'}</dd>
                        </div>
                      </dl>
                    )}
                    {usaPaleta && <p className="mp-hint">Incluye 15 cm y 25 kg de la tarima.</p>}
                  </>
                )}
              </aside>
            </div>

            <div className="mp-form-actions">
              <button className="button" type="submit" disabled={saving}>
                {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Guardar producto'}
              </button>
              <button className="button secondary" type="button" onClick={resetForm}>
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Barra de búsqueda y filtros */}
      <div className="mp-toolbar">
        <input
          type="search"
          className="mp-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por SKU o nombre"
          aria-label="Buscar productos"
        />
        <select
          className="mp-select"
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          aria-label="Filtrar por categoría"
        >
          <option value="">Todas las categorías</option>
          {categories
            .filter((c) => c.activo !== false || products.some((p) => String(p.id_categoria) === String(c.id_categoria)))
            .map((c) => (
              <option key={c.id_categoria} value={String(c.id_categoria)}>
                {c.nombre}
              </option>
            ))}
        </select>
        <div className="mp-segmented" role="group" aria-label="Filtrar por modo de manejo">
          <button type="button" aria-pressed={filterMode === ''} onClick={() => setFilterMode('')}>
            Todos <span>{products.length}</span>
          </button>
          {MODOS_ACTIVOS.map((m) => (
            <button key={m} type="button" aria-pressed={filterMode === m} onClick={() => setFilterMode(m)}>
              {MODO_INFO[m].label} <span>{modeCounts[m]}</span>
            </button>
          ))}
        </div>
        {hasFilters && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setFilterCategory('')
              setSearch('')
              setFilterMode('')
            }}
          >
            Quitar filtros
          </button>
        )}
        {!showForm && (
          <button className="button mp-toolbar-primary" type="button" onClick={startCreate}>
            Registrar producto
          </button>
        )}
      </div>

      {/* Tabla de productos */}
      {loading ? (
        <p className="mp-state">Cargando productos…</p>
      ) : products.length === 0 ? (
        <div className="mp-state mp-state-empty">
          <p>Aún no hay productos en el catálogo.</p>
          <button className="button" type="button" onClick={startCreate}>
            Registrar el primero
          </button>
        </div>
      ) : visible.length === 0 ? (
        <div className="mp-state mp-state-empty">
          <p>Ningún producto coincide con la búsqueda.</p>
        </div>
      ) : (
        <>
          <p className="mp-count">
            {visible.length === products.length
              ? `${products.length} productos`
              : `${visible.length} de ${products.length} productos`}
          </p>
          <div className="table-wrap mp-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Producto</th>
                  <th scope="col">Categoría</th>
                  <th scope="col">Empaque</th>
                  <th scope="col">Medidas</th>
                  <th scope="col" className="num-col">Costo</th>
                  <th scope="col">ABC</th>
                  <th scope="col"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => {
                  const modoProd = normalizarModo(p.categoria?.modo_manejo)
                  const esSerial = modoProd === 'SERIALIZADO'
                  const esPaletizado = modoProd === 'PALETIZADO'
                  const rule = getProductRule(p)
                  const serialProfile = getProductSerialProfile(p)
                  const r = leerRegla(rule)
                  const inactivo = p.activo === false

                  let medidas = '—'
                  let medidasSub: string | null = null
                  if (esSerial) {
                    if (serialProfile?.largo_cm && serialProfile?.ancho_cm && serialProfile?.alto_cm) {
                      medidas = `${serialProfile.largo_cm} × ${serialProfile.ancho_cm} × ${serialProfile.alto_cm} cm`
                    }
                    if (serialProfile?.peso_unitario_kg) medidasSub = `${serialProfile.peso_unitario_kg} kg por equipo`
                  } else if (esPaletizado) {
                    if (rule?.alto_caja_cm && r.filasPorPaleta) medidas = `Paleta de ${(rule.alto_caja_cm * r.filasPorPaleta + 15).toFixed(0)} cm de alto`
                    if (rule?.volumen_total_m3) medidasSub = `${Number(rule.volumen_total_m3).toFixed(3)} m³`
                  } else if (rule?.largo_caja_cm && rule?.ancho_caja_cm && rule?.alto_caja_cm) {
                    medidas = `${rule.largo_caja_cm} × ${rule.ancho_caja_cm} × ${rule.alto_caja_cm} cm`
                    medidasSub = 'Por caja'
                  }

                  return (
                    <tr key={p.id_producto} className={inactivo ? 'is-inactive' : undefined}>
                      <td className="mp-cell-product">
                        <button type="button" className="mp-name-link" onClick={() => onViewDetail(p)}>
                          {p.nombre ?? p.descripcion}
                        </button>
                        <span className="mp-sub">
                          <span className="sku-badge">{p.sku}</span>
                          {inactivo && <span className="mp-tag-inactive">Inactivo</span>}
                        </span>
                      </td>
                      <td>
                        <span className="mp-main">{p.categoria?.nombre ?? 'Sin categoría'}</span>
                        <span className="mp-sub">{etiquetaModo(modoProd)}</span>
                      </td>
                      <td>
                        {esSerial ? (
                          <>
                            <span className="mp-main">Por número de serie</span>
                            <span className="mp-sub">
                              {serialProfile?.ubicacion_permitida === 'CAMPO'
                                ? 'Solo en piso'
                                : serialProfile?.ubicacion_permitida === 'RACK'
                                  ? 'Solo en rack'
                                  : 'Piso o rack'}
                              {serialProfile?.requiere_equipo_izaje ? ', requiere izaje' : ''}
                            </span>
                          </>
                        ) : rule ? (
                          <>
                            <span className="mp-main">{describirEmpaque(rule, modoProd)}</span>
                            {esPaletizado && (
                              <span className="mp-sub">
                                1 paleta = {formatoNumero(r.empaquesPorPaleta)} {nombreEmpaque(r.tipoEmpaque)}, {formatoNumero(r.unidadesPorPaleta)} u
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="mp-missing">Paletizado por definir</span>
                        )}
                      </td>
                      <td>
                        <span className="mp-main">{medidas}</span>
                        {medidasSub && <span className="mp-sub">{medidasSub}</span>}
                      </td>
                      <td className="num-col">
                        {p.costo_unitario ? `$${Number(p.costo_unitario).toFixed(2)}` : '—'}
                        <span className="mp-sub">por {capitalizar((p.unidad_medida ?? 'unidad').toLowerCase()).toLowerCase()}</span>
                      </td>
                      <td>
                        <span className={`mp-abc mp-abc-${(p.clasificacion_abc ?? 'B').toLowerCase()}`}>{p.clasificacion_abc ?? 'B'}</span>
                      </td>
                      <td className="mp-actions">
                        <button className="btn-detail" type="button" onClick={() => startEdit(p)}>
                          Editar
                        </button>
                        {onDeleteProduct && (
                          <button className="btn-detail-danger" type="button" onClick={() => onDeleteProduct(p)} aria-label={`Eliminar ${p.sku}`}>
                            Eliminar
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
