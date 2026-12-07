import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { projectionService } from '../../services/projectionService'
import type { CustomProjectionColumn, ProjectionTemplate, StandardColumnConfig, StandardColumnId } from '../../types/projections'
import { formatearValor } from './modals/FormulaParts'
import { TemplateHeaderModal } from './modals/TemplateHeaderModal'
import {
  EJEMPLO,
  FIJAS,
  aNombres,
  calcularEjemplo,
  diccionario,
  revisarFormula,
  variablesPara,
  type Encabezado,
  type FormulaKey
} from './templateHeaders'

interface TemplatesPageProps {
  /** Vuelve a la lista de órdenes. */
  onBack: () => void
}

type Almacen = { id_almacen: number; nombre: string }

/** Nombre con que la matriz muestra cada columna del sistema si la plantilla no le pone otro. */
const NOMBRE_MATRIZ: Record<StandardColumnId, string> = {
  stock_min: 'Stock mínimo',
  seguridad: 'Seguridad',
  stock_min_f: 'Mínimo final',
  stock_min_redondeado: 'Redondeado',
  compra_sugerida: 'Compra',
  meses_duracion: 'Duración'
}

type Borrador = {
  nombre: string
  descripcion: string
  id_almacen: string
  lead_time: string
  lead_time_unidad: 'MESES' | 'DIAS'
  seguridad: string
  factor: string
  dias_mes: string
  encabezados: Encabezado[]
}

const redondear = (n: number) => String(Math.round(n * 100) / 100)
const numero = (v: string) => Number(v.trim().replace(',', '.'))

/** Una columna del sistema está en la plantilla si tiene fórmula o se muestra. */
function encabezadosDe(t: ProjectionTemplate): Encabezado[] {
  const cfg = t.columnas_estandar ?? {}
  const fijas: Encabezado[] = FIJAS.flatMap((f) => {
    const formula = String(t[f.campo] ?? '').trim()
    const visible = cfg[f.id]?.visible !== false
    if (!formula && !visible) return []
    return [
      {
        clave: f.id,
        rol: f.id,
        nombre: cfg[f.id]?.nombre ?? NOMBRE_MATRIZ[f.id],
        variable: f.token,
        formula,
        formato: f.id === 'meses_duracion' ? 'decimal' : 'entero',
        visible
      } satisfies Encabezado
    ]
  })
  const propias: Encabezado[] = (t.columnas_personalizadas ?? []).map((c) => ({
    clave: c.id,
    rol: 'propia',
    nombre: c.nombre,
    variable: (c.codigo_variable || c.id).toUpperCase(),
    formula: c.formula,
    formato: c.formato ?? 'entero',
    visible: true,
    descripcion: c.descripcion
  }))
  return [...fijas, ...propias]
}

function borradorDe(t: ProjectionTemplate): Borrador {
  const unidad = t.lead_time_unidad === 'DIAS' ? 'DIAS' : 'MESES'
  const diasMes = Number(t.dias_por_mes) || 30
  const meses = Number(t.lead_time_meses) || 0
  return {
    nombre: t.nombre,
    descripcion: t.descripcion ?? '',
    id_almacen: t.id_almacen ? String(t.id_almacen) : '',
    lead_time: redondear(unidad === 'DIAS' ? meses * diasMes : meses),
    lead_time_unidad: unidad,
    seguridad: redondear((Number(t.seguridad_pct) || 0) * 100),
    factor: redondear(Number(t.factor_compra) || 0),
    dias_mes: String(diasMes),
    encabezados: encabezadosDe(t)
  }
}

/** Orden en que la matriz muestra las columnas: 4 del sistema, las propias, compra y duración. */
function ordenMatriz(lista: Encabezado[]): Encabezado[] {
  const de = (id: StandardColumnId) => lista.filter((e) => e.rol === id)
  return [
    ...de('stock_min'),
    ...de('seguridad'),
    ...de('stock_min_f'),
    ...de('stock_min_redondeado'),
    ...lista.filter((e) => e.rol === 'propia'),
    ...de('compra_sugerida'),
    ...de('meses_duracion')
  ]
}

/** Plantillas de proyección: encabezados con sus fórmulas que se copian a cada orden nueva. */
export function TemplatesPage({ onBack }: TemplatesPageProps) {
  const [templates, setTemplates] = useState<ProjectionTemplate[]>([])
  const [almacenes, setAlmacenes] = useState<Almacen[]>([])
  const [cargando, setCargando] = useState(true)
  const [idSel, setIdSel] = useState<number | null>(null)
  const [borrador, setBorrador] = useState<Borrador | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [mensaje, setMensaje] = useState<{ tono: 'is-danger' | 'is-success'; texto: string } | null>(null)
  const [creando, setCreando] = useState(false)
  const [nombreNueva, setNombreNueva] = useState('')
  const [confirmarDesactivar, setConfirmarDesactivar] = useState(false)
  /** Encabezado abierto en la ventana: 'nuevo' o su clave. */
  const [editando, setEditando] = useState<string | null>(null)

  const sel = templates.find((t) => t.id_plantilla === idSel) ?? null

  function aplicarLista(lista: ProjectionTemplate[], seleccionar?: number) {
    setTemplates(lista)
    const t = lista.find((x) => x.id_plantilla === seleccionar) ?? lista[0] ?? null
    setIdSel(t?.id_plantilla ?? null)
    setBorrador(t ? borradorDe(t) : null)
    setCargando(false)
  }

  async function cargar(seleccionar?: number) {
    aplicarLista(await projectionService.getTemplates(), seleccionar)
  }

  useEffect(() => {
    let vivo = true
    void projectionService.getTemplates().then((lista) => vivo && aplicarLista(lista))
    void supabase
      .from('almacen')
      .select('id_almacen, nombre')
      .eq('activo', true)
      .order('nombre')
      .then(({ data }) => vivo && setAlmacenes((data as Almacen[]) ?? []))
    return () => {
      vivo = false
    }
  }, [])

  const nombreAlmacen = useMemo(() => new Map(almacenes.map((a) => [a.id_almacen, a.nombre])), [almacenes])
  const sinGuardar = Boolean(sel && borrador && JSON.stringify(borrador) !== JSON.stringify(borradorDe(sel)))

  function descartarSiHayCambios(texto = `Hay cambios sin guardar en ${sel?.nombre}. ¿Descartarlos?`) {
    return !sinGuardar || window.confirm(texto)
  }

  function elegir(t: ProjectionTemplate) {
    if (t.id_plantilla === idSel || !descartarSiHayCambios()) return
    setIdSel(t.id_plantilla)
    setBorrador(borradorDe(t))
    setMensaje(null)
    setConfirmarDesactivar(false)
  }

  const leadNum = borrador ? numero(borrador.lead_time) : 3
  const diasNum = borrador ? numero(borrador.dias_mes) || 30 : 30
  const parametros = useMemo(
    () => ({
      lead_time_meses: borrador?.lead_time_unidad === 'DIAS' ? leadNum / diasNum : leadNum || 0,
      lead_time_unidad: borrador?.lead_time_unidad,
      seguridad_pct: borrador ? (numero(borrador.seguridad) || 0) / 100 : 0.2,
      factor_compra: borrador ? numero(borrador.factor) || 0 : 2,
      dias_por_mes: diasNum
    }),
    [borrador?.lead_time_unidad, leadNum, diasNum, borrador?.seguridad, borrador?.factor]
  )

  const errores = useMemo(() => {
    const e: Record<string, string> = {}
    if (!borrador) return e
    if (!borrador.nombre.trim()) e.nombre = 'Escribe un nombre.'
    if (!(numero(borrador.lead_time) > 0)) e.lead_time = 'Debe ser mayor que cero.'
    const seg = numero(borrador.seguridad)
    if (!Number.isFinite(seg) || seg < 0) e.seguridad = 'Debe ser 0 o más.'
    const fac = numero(borrador.factor)
    if (!Number.isFinite(fac) || fac < 0) e.factor = 'Debe ser 0 o más.'
    const dias = numero(borrador.dias_mes)
    if (!Number.isInteger(dias) || dias < 1 || dias > 31) e.dias_mes = 'Entre 1 y 31.'
    // Una fórmula puede quedar mal si se quitó un encabezado que usaba
    for (const enc of borrador.encabezados) {
      if (!enc.formula.trim()) continue
      const { conocidas, posteriores } = variablesPara(borrador.encabezados, enc)
      const r = revisarFormula(enc.formula, conocidas, posteriores)
      if (r) e[enc.clave] = r
    }
    return e
  }, [borrador])
  const sinCompra = Boolean(borrador && !borrador.encabezados.some((x) => x.rol === 'compra_sugerida'))
  const valido = Object.keys(errores).length === 0 && !sinCompra

  const ejemplo = useMemo(
    () => (borrador ? calcularEjemplo(borrador.encabezados, parametros) : {}),
    [borrador, parametros]
  )

  function guardarEncabezado(enc: Encabezado) {
    setBorrador((b) => {
      if (!b) return b
      const existe = b.encabezados.some((x) => x.clave === enc.clave)
      return {
        ...b,
        encabezados: existe ? b.encabezados.map((x) => (x.clave === enc.clave ? enc : x)) : [...b.encabezados, enc]
      }
    })
    setEditando(null)
  }

  function quitarEncabezado(clave: string) {
    setBorrador((b) => (b ? { ...b, encabezados: b.encabezados.filter((x) => x.clave !== clave) } : b))
    setEditando(null)
  }

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!sel || !borrador || !valido) return
    setGuardando(true)
    setMensaje(null)
    const diasMes = numero(borrador.dias_mes)
    const lead = numero(borrador.lead_time)
    const columnas_estandar: Partial<Record<StandardColumnId, StandardColumnConfig>> = {}
    const formulas = {} as Record<FormulaKey, string>
    for (const f of FIJAS) {
      const enc = borrador.encabezados.find((x) => x.rol === f.id)
      // Sin encabezado: la columna no se muestra y el sistema la calcula solo (ninguna fórmula la usa)
      columnas_estandar[f.id] = enc ? { nombre: enc.nombre, ...(enc.visible ? {} : { visible: false }) } : { visible: false }
      formulas[f.campo] = enc?.formula.trim() ?? ''
    }
    const columnas_personalizadas: CustomProjectionColumn[] = borrador.encabezados
      .filter((x) => x.rol === 'propia')
      .map((c) => ({
        id: c.clave,
        codigo_variable: c.variable.toUpperCase(),
        nombre: c.nombre,
        formula: c.formula.trim(),
        formato: c.formato,
        ...(c.descripcion ? { descripcion: c.descripcion } : {})
      }))
    const res = await projectionService.saveTemplate(sel.id_plantilla, {
      nombre: borrador.nombre.trim(),
      descripcion: borrador.descripcion.trim() || null,
      id_almacen: borrador.id_almacen ? Number(borrador.id_almacen) : null,
      lead_time_unidad: borrador.lead_time_unidad,
      lead_time_meses: borrador.lead_time_unidad === 'DIAS' ? lead / diasMes : lead,
      seguridad_pct: numero(borrador.seguridad) / 100,
      factor_compra: numero(borrador.factor),
      dias_por_mes: diasMes,
      ...formulas,
      columnas_estandar,
      columnas_personalizadas
    })
    setGuardando(false)
    if (!res.success) {
      setMensaje({ tono: 'is-danger', texto: res.error ?? 'No se pudo guardar la plantilla.' })
      return
    }
    await cargar(sel.id_plantilla)
    setMensaje({ tono: 'is-success', texto: `Plantilla ${borrador.nombre.trim()} guardada. Las órdenes nuevas tendrán estos encabezados.` })
  }

  async function crear(e: FormEvent) {
    e.preventDefault()
    if (!nombreNueva.trim() || !descartarSiHayCambios()) return
    setGuardando(true)
    setMensaje(null)
    const res = await projectionService.createTemplate(nombreNueva)
    setGuardando(false)
    if (!res.success || !res.template) {
      setMensaje({ tono: 'is-danger', texto: res.error ?? 'No se pudo crear la plantilla.' })
      return
    }
    setCreando(false)
    setNombreNueva('')
    await cargar(res.template.id_plantilla)
    setMensaje({ tono: 'is-success', texto: `Se creó ${res.template.nombre} sin encabezados. Agrega el primero.` })
  }

  async function duplicar() {
    if (!sel || !descartarSiHayCambios('La copia se hace de lo último guardado. ¿Descartar los cambios sin guardar?')) return
    setGuardando(true)
    setMensaje(null)
    const res = await projectionService.duplicateTemplate(sel)
    setGuardando(false)
    if (!res.success || !res.template) {
      setMensaje({ tono: 'is-danger', texto: res.error ?? 'No se pudo duplicar la plantilla.' })
      return
    }
    await cargar(res.template.id_plantilla)
    setMensaje({ tono: 'is-success', texto: `Se creó ${res.template.nombre}. Cámbiale el nombre y ajústala.` })
  }

  async function desactivar() {
    if (!sel) return
    setGuardando(true)
    const res = await projectionService.deactivateTemplate(sel.id_plantilla)
    setGuardando(false)
    setConfirmarDesactivar(false)
    if (!res.success) {
      setMensaje({ tono: 'is-danger', texto: res.error ?? 'No se pudo desactivar la plantilla.' })
      return
    }
    const nombre = sel.nombre
    await cargar()
    setMensaje({ tono: 'is-success', texto: `${nombre} ya no se ofrece al crear órdenes. Las órdenes creadas con ella no cambian.` })
  }

  const encabezadoAbierto = editando && editando !== 'nuevo' ? borrador?.encabezados.find((x) => x.clave === editando) ?? null : null
  const mostrarValor = (enc: Encabezado) => {
    const v = ejemplo[enc.clave]
    if (v === undefined) return '—'
    return typeof v === 'string' ? v || '(vacío)' : formatearValor(v, enc.formato)
  }
  const columnas = borrador ? ordenMatriz(borrador.encabezados) : []
  const dicNombres = diccionario(borrador?.encabezados ?? [], borrador?.lead_time_unidad)

  return (
    <section className="products-page tp-page">
      <header className="page-head">
        <div>
          <button type="button" className="link-button tp-back" onClick={onBack}>
            Volver a órdenes
          </button>
          <h1 className="page-title">Plantillas de proyección</h1>
          <p className="page-lead">
            Los encabezados y fórmulas de una plantilla se copian a cada orden nueva. En la orden se pueden cambiar o
            agregar columnas sin tocar la plantilla.
          </p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="button secondary" onClick={() => setCreando(true)} disabled={guardando || creando}>
            Nueva plantilla
          </button>
        </div>
      </header>

      {cargando ? (
        <p className="mp-state">Cargando plantillas…</p>
      ) : (
        <div className="tp-layout">
          <nav className="tp-side" aria-label="Plantillas">
            {creando && (
              <form className="tp-new" onSubmit={crear}>
                <label>
                  Nombre de la plantilla
                  <input value={nombreNueva} onChange={(e) => setNombreNueva(e.target.value)} placeholder="Store Lima" autoFocus />
                </label>
                <div className="tp-new-actions">
                  <button type="submit" className="button button-sm" disabled={guardando || !nombreNueva.trim()}>
                    Crear
                  </button>
                  <button
                    type="button"
                    className="button secondary button-sm"
                    onClick={() => {
                      setCreando(false)
                      setNombreNueva('')
                    }}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
            {templates.length === 0 ? (
              <p className="us-help">No hay plantillas activas. Crea una para poder registrar órdenes.</p>
            ) : (
              <ul className="tp-list">
                {templates.map((t) => {
                  const activa = t.id_plantilla === idSel
                  const n = encabezadosDe(t).length
                  return (
                    <li key={t.id_plantilla}>
                      <button
                        type="button"
                        className={`tp-item${activa ? ' is-active' : ''}`}
                        aria-current={activa ? 'true' : undefined}
                        onClick={() => elegir(t)}
                        disabled={guardando}
                      >
                        <span className="tp-item-name">{t.nombre}</span>
                        <span className="tp-item-meta">{t.id_almacen ? nombreAlmacen.get(t.id_almacen) ?? 'Almacén' : 'Sin almacén'}</span>
                        <span className="tp-item-meta">{n === 0 ? 'Sin encabezados' : `${n} ${n === 1 ? 'encabezado' : 'encabezados'}`}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </nav>

          {sel && borrador ? (
            <>
              <form className="tp-editor mc-form" onSubmit={guardar} noValidate>
                <section className="panel tp-section" aria-labelledby="tp-cols">
                  <div className="tp-section-head">
                    <div>
                      <h2 id="tp-cols" className="tp-section-title">
                        Encabezados
                      </h2>
                      <p className="us-help">
                        Haz clic en un encabezado para cambiar su nombre o su fórmula. La fila de abajo es un producto de
                        ejemplo (promedio {EJEMPLO.promedio}, stock real {EJEMPLO.stock}).
                      </p>
                    </div>
                  </div>

                  <div className="table-wrap tp-grid-wrap">
                    <table className="tp-grid">
                      <thead>
                        <tr>
                          <th scope="col" className="tp-fixed">
                            Producto
                          </th>
                          <th scope="col" className="tp-fixed">
                            Meses del Excel
                          </th>
                          <th scope="col" className="tp-fixed">
                            Promedio
                          </th>
                          <th scope="col" className="tp-fixed">
                            Stock real
                          </th>
                          {columnas.map((enc) => (
                            <th
                              key={enc.clave}
                              scope="col"
                              className={`tp-head${enc.visible ? '' : ' is-hidden'}${errores[enc.clave] ? ' is-invalid' : ''}`}
                            >
                              <button type="button" className="tp-head-btn" onClick={() => setEditando(enc.clave)}>
                                <span className="tp-head-name">
                                  {enc.nombre} <span className="tp-fx">fx</span>
                                </span>
                                <span className="tp-head-formula" title={enc.formula ? aNombres(enc.formula, dicNombres) : undefined}>
                                  {enc.formula ? aNombres(enc.formula, dicNombres) : 'Automático'}
                                </span>
                                {!enc.visible && <span className="tp-head-tag">Oculta en el cuadro</span>}
                                {errores[enc.clave] && <span className="tp-head-tag is-danger">{errores[enc.clave]}</span>}
                              </button>
                            </th>
                          ))}
                          <th scope="col" className="tp-add-col">
                            <button type="button" className="tp-add" onClick={() => setEditando('nuevo')}>
                              + Agregar encabezado
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className="tp-fixed">Producto de ejemplo</td>
                          <td className="tp-fixed tp-muted">…</td>
                          <td className="tp-fixed num-col">{EJEMPLO.promedio}</td>
                          <td className="tp-fixed num-col">{EJEMPLO.stock}</td>
                          {columnas.map((enc) => (
                            <td key={enc.clave} className={`num-col${enc.visible ? '' : ' is-hidden'}`}>
                              {mostrarValor(enc)}
                            </td>
                          ))}
                          <td />
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {borrador.encabezados.length === 0 ? (
                    <p className="mi-alert is-warning" role="status">
                      Esta plantilla aún no tiene encabezados. Crea el primero con <strong>+ Agregar encabezado</strong>.
                    </p>
                  ) : (
                    sinCompra && (
                      <p className="mi-alert is-warning" role="status">
                        Falta el encabezado <strong>Cantidad a comprar</strong>: es el que pasa a la aprobación, la OC del
                        ERP y el packing list. Agrégalo para poder guardar.
                      </p>
                    )
                  )}
                </section>

                <section className="panel tp-section" aria-labelledby="tp-datos">
                  <h2 id="tp-datos" className="tp-section-title">
                    Datos generales
                  </h2>
                  <div className="ct-row">
                    <label>
                      Nombre
                      <input
                        value={borrador.nombre}
                        aria-invalid={Boolean(errores.nombre)}
                        onChange={(e) => setBorrador({ ...borrador, nombre: e.target.value })}
                      />
                      {errores.nombre && <span className="us-help is-danger">{errores.nombre}</span>}
                    </label>
                    <label>
                      Almacén
                      <select
                        className="mp-select"
                        value={borrador.id_almacen}
                        onChange={(e) => setBorrador({ ...borrador, id_almacen: e.target.value })}
                      >
                        <option value="">Ninguno</option>
                        {almacenes.map((a) => (
                          <option key={a.id_almacen} value={a.id_almacen}>
                            {a.nombre}
                          </option>
                        ))}
                      </select>
                      <span className="us-help">Los códigos de paleta de sus órdenes usan el prefijo de este almacén.</span>
                    </label>
                  </div>
                  <label className="ct-full">
                    Descripción
                    <input
                      value={borrador.descripcion}
                      onChange={(e) => setBorrador({ ...borrador, descripcion: e.target.value })}
                      placeholder="Reposición frecuente por producto"
                    />
                  </label>
                </section>

                <section className="panel tp-section" aria-labelledby="tp-param">
                  <h2 id="tp-param" className="tp-section-title">
                    Parámetros
                  </h2>
                  <p className="us-help">Valores que pueden usar las fórmulas. Cada orden los recibe y puede cambiarlos.</p>
                  <div className="tp-params">
                    <label>
                      Lead time
                      <span className="tp-inline">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          inputMode="decimal"
                          value={borrador.lead_time}
                          aria-invalid={Boolean(errores.lead_time)}
                          onChange={(e) => setBorrador({ ...borrador, lead_time: e.target.value })}
                        />
                        <select
                          className="mp-select"
                          aria-label="Unidad del lead time"
                          value={borrador.lead_time_unidad}
                          onChange={(e) => {
                            const unidad = e.target.value as Borrador['lead_time_unidad']
                            if (unidad === borrador.lead_time_unidad) return
                            const n = numero(borrador.lead_time)
                            const dias = numero(borrador.dias_mes) || 30
                            setBorrador({
                              ...borrador,
                              lead_time_unidad: unidad,
                              lead_time: n > 0 ? redondear(unidad === 'DIAS' ? n * dias : n / dias) : borrador.lead_time
                            })
                          }}
                        >
                          <option value="MESES">Meses</option>
                          <option value="DIAS">Días</option>
                        </select>
                      </span>
                      <span className={`us-help${errores.lead_time ? ' is-danger' : ''}`}>
                        {errores.lead_time ?? 'LEAD_TIME (meses) y LEAD_TIME_DIAS'}
                      </span>
                    </label>
                    <label>
                      Seguridad (%)
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={borrador.seguridad}
                        aria-invalid={Boolean(errores.seguridad)}
                        onChange={(e) => setBorrador({ ...borrador, seguridad: e.target.value })}
                      />
                      <span className={`us-help${errores.seguridad ? ' is-danger' : ''}`}>{errores.seguridad ?? 'SEGURIDAD_PCT'}</span>
                    </label>
                    <label>
                      Factor de compra
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={borrador.factor}
                        aria-invalid={Boolean(errores.factor)}
                        onChange={(e) => setBorrador({ ...borrador, factor: e.target.value })}
                      />
                      <span className={`us-help${errores.factor ? ' is-danger' : ''}`}>{errores.factor ?? 'FACTOR_COMPRA'}</span>
                    </label>
                    <label>
                      Días por mes
                      <input
                        type="number"
                        min={1}
                        max={31}
                        step={1}
                        inputMode="numeric"
                        value={borrador.dias_mes}
                        aria-invalid={Boolean(errores.dias_mes)}
                        onChange={(e) => setBorrador({ ...borrador, dias_mes: e.target.value })}
                      />
                      <span className={`us-help${errores.dias_mes ? ' is-danger' : ''}`}>{errores.dias_mes ?? 'DIAS_MES'}</span>
                    </label>
                  </div>
                </section>

                {mensaje && (
                  <p className={`mi-alert ${mensaje.tono}`} role={mensaje.tono === 'is-danger' ? 'alert' : 'status'}>
                    {mensaje.texto}
                  </p>
                )}

                <div className="tp-actions">
                  {confirmarDesactivar ? (
                    <span className="tp-confirm">
                      ¿Dejar de ofrecer {sel.nombre} al crear órdenes?
                      <button type="button" className="button danger button-sm" onClick={() => void desactivar()} disabled={guardando}>
                        Desactivar
                      </button>
                      <button type="button" className="button secondary button-sm" onClick={() => setConfirmarDesactivar(false)}>
                        Cancelar
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="link-button tp-danger" onClick={() => setConfirmarDesactivar(true)} disabled={guardando}>
                      Desactivar plantilla
                    </button>
                  )}
                  <span className="tp-actions-end">
                    {sinGuardar && <span className="tp-dirty">Cambios sin guardar</span>}
                    <button type="button" className="button secondary" onClick={() => void duplicar()} disabled={guardando}>
                      Duplicar
                    </button>
                    <button type="submit" className="button" disabled={guardando || !valido || !sinGuardar}>
                      {guardando ? 'Guardando…' : 'Guardar plantilla'}
                    </button>
                  </span>
                </div>
              </form>

              {editando && (
                <TemplateHeaderModal
                  key={editando}
                  encabezados={borrador.encabezados}
                  inicial={encabezadoAbierto}
                  parametros={parametros}
                  onGuardar={guardarEncabezado}
                  onQuitar={quitarEncabezado}
                  onClose={() => setEditando(null)}
                />
              )}
            </>
          ) : (
            !creando && <p className="mp-state">Crea una plantilla para empezar.</p>
          )}
        </div>
      )}
    </section>
  )
}
