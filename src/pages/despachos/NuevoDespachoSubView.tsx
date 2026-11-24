import { useMemo, useState, type FormEvent } from 'react'
import { useEscape } from '../../lib/useEscape'
import type { Agencia } from '../../services/agenciaService'
import {
  despachoConstruccionService,
  hoyLima,
  type ProductoConstruccion,
  type ResultadoDespacho
} from '../../services/despachoConstruccionService'
import { claveAgencia } from '../../services/agenciaService'
import { efectoLinea, enEmpaques, num } from './plan'

type Props = {
  almacen: { id_almacen: number; nombre: string }
  agencias: Agencia[]
  productos: ProductoConstruccion[]
  loading: boolean
  onRegistrado: (r: ResultadoDespacho) => Promise<void> | void
  onGoToAgencies?: () => void
}

type Linea = { id_producto: number; cantidad: string }

const nuevaClave = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `dc-${Date.now()}-${Math.random()}`

export function NuevoDespachoSubView({ almacen, agencias, productos, loading, onRegistrado, onGoToAgencies }: Props) {
  const hoy = hoyLima()
  const [buscarAgencia, setBuscarAgencia] = useState('')
  const [idAgencia, setIdAgencia] = useState('')
  const [fecha, setFecha] = useState(hoy)
  const [documento, setDocumento] = useState('')
  const [observacion, setObservacion] = useState('')
  const [lineas, setLineas] = useState<Linea[]>([])
  const [buscarProducto, setBuscarProducto] = useState('')
  const [productoElegido, setProductoElegido] = useState('')
  const [clave, setClave] = useState(nuevaClave)
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEscape(() => !guardando && setConfirmando(false), confirmando)

  const activas = useMemo(() => agencias.filter((a) => a.activo), [agencias])
  const qa = claveAgencia(buscarAgencia)
  const agenciasFiltradas = useMemo(
    () =>
      activas.filter((a) => !qa || claveAgencia(a.nombre).includes(qa) || claveAgencia(a.direccion ?? '').includes(qa)),
    [activas, qa]
  )
  const agencia = activas.find((a) => String(a.id_agencia) === idAgencia) ?? null

  const porId = useMemo(() => new Map(productos.map((p) => [p.id_producto, p])), [productos])
  const conStock = productos.filter((p) => p.disponible > 0)
  const qp = buscarProducto.trim().toLowerCase()
  const opcionesProducto = conStock.filter(
    (p) =>
      !lineas.some((l) => l.id_producto === p.id_producto) &&
      (!qp || p.nombre.toLowerCase().includes(qp) || p.sku.toLowerCase().includes(qp) || p.categoria.toLowerCase().includes(qp))
  )

  // Validación de cada línea
  const revisadas = lineas.map((l) => {
    const p = porId.get(l.id_producto)!
    const cantidad = Number(l.cantidad)
    const valida = l.cantidad !== '' && Number.isInteger(cantidad) && cantidad > 0
    const excede = valida && cantidad > p.disponible
    return { id_producto: l.id_producto, texto: l.cantidad, p, cantidad: valida ? cantidad : 0, valida, excede }
  })
  const totalUnidades = revisadas.reduce((a, l) => a + (l.valida ? l.cantidad : 0), 0)
  const fechaFutura = fecha > hoy

  const faltas: string[] = []
  if (!agencia) faltas.push('Elige la agencia de destino.')
  if (lineas.length === 0) faltas.push('Agrega al menos un producto.')
  if (revisadas.some((l) => !l.valida)) faltas.push('Escribe la cantidad de cada producto en unidades enteras.')
  if (revisadas.some((l) => l.excede)) faltas.push('Una cantidad pasa lo disponible.')
  if (!fecha || fechaFutura) faltas.push('La fecha no puede ser futura.')
  const listo = faltas.length === 0

  function agregarProducto(id: string) {
    if (!id) return
    setLineas((ls) => [...ls, { id_producto: Number(id), cantidad: '' }])
    setProductoElegido('')
    setBuscarProducto('')
    setError(null)
  }

  function cambiarCantidad(id: number, cantidad: string) {
    setLineas((ls) => ls.map((l) => (l.id_producto === id ? { ...l, cantidad } : l)))
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (listo) setConfirmando(true)
  }

  async function registrar() {
    if (!agencia || !listo) return
    setGuardando(true)
    setError(null)
    try {
      const r = await despachoConstruccionService.registrar({
        idAlmacen: almacen.id_almacen,
        idAgencia: agencia.id_agencia,
        lineas: revisadas.map((l) => ({ id_producto: l.id_producto, cantidad: l.cantidad })),
        fecha,
        documento,
        observacion,
        clave
      })
      setConfirmando(false)
      setLineas([])
      setDocumento('')
      setObservacion('')
      setClave(nuevaClave())
      await onRegistrado(r)
    } catch (err) {
      setConfirmando(false)
      setError(err instanceof Error ? err.message : 'No se pudo registrar el despacho.')
    } finally {
      setGuardando(false)
    }
  }

  if (!loading && activas.length === 0) {
    return (
      <div className="mp-state mp-state-empty">
        <p>Aún no hay agencias activas. Súbelas desde Maestros y empaque, pestaña Agencias, para poder despachar.</p>
        {onGoToAgencies && (
          <button type="button" className="button" onClick={onGoToAgencies}>
            Ir a Agencias
          </button>
        )}
      </div>
    )
  }

  return (
    <form className="mv-operate" onSubmit={onSubmit}>
      <div className="mv-steps">
        {error && (
          <p className="mi-alert is-danger" role="alert">
            {error}
          </p>
        )}

        {/* Paso 1 */}
        <section className="mi-step" aria-labelledby="dc-step-1">
          <h2 id="dc-step-1" className="mi-step-title">
            <span className="mi-step-num" aria-hidden="true">1</span>
            ¿A qué agencia va?
          </h2>
          <div className="mv-pick">
            <input
              type="search"
              className="mp-search"
              placeholder="Buscar por nombre o dirección"
              aria-label="Buscar agencia"
              value={buscarAgencia}
              onChange={(e) => setBuscarAgencia(e.target.value)}
            />
            <select
              className="mp-select mv-pick-select"
              value={idAgencia}
              onChange={(e) => setIdAgencia(e.target.value)}
              aria-label="Agencia de destino"
              required
            >
              <option value="">
                {agenciasFiltradas.length === activas.length
                  ? `Elige una de las ${num(activas.length)} agencias`
                  : `${num(agenciasFiltradas.length)} ${agenciasFiltradas.length === 1 ? 'agencia coincide' : 'agencias coinciden'}`}
              </option>
              {agencia && !agenciasFiltradas.includes(agencia) && (
                <option value={String(agencia.id_agencia)}>{agencia.nombre}</option>
              )}
              {agenciasFiltradas.map((a) => (
                <option key={a.id_agencia} value={String(a.id_agencia)}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </div>
          {agencia && (
            <dl className="pf-facts mv-pallet">
              <div className="pf-fact-wide">
                <dt>Dirección</dt>
                <dd>{agencia.direccion || 'Sin dirección registrada'}</dd>
              </div>
            </dl>
          )}
        </section>

        {/* Paso 2 */}
        <section className="mi-step" aria-labelledby="dc-step-2">
          <h2 id="dc-step-2" className="mi-step-title">
            <span className="mi-step-num" aria-hidden="true">2</span>
            ¿Qué se envía?
          </h2>

          {loading ? (
            <p className="mp-state">Cargando el stock de construcción…</p>
          ) : productos.length === 0 ? (
            <p className="mi-alert is-warning">
              No hay productos de construcción en el catálogo. Una categoría es de construcción cuando su línea es
              Construcción (Cerámicos, Iluminación, Seguridad contra incendios, Material eléctrico).
            </p>
          ) : conStock.length === 0 ? (
            <p className="mi-alert is-warning">{almacen.nombre} no tiene stock de productos de construcción.</p>
          ) : (
            <div className="mv-pick">
              <input
                type="search"
                className="mp-search"
                placeholder="Buscar por nombre, SKU o categoría"
                aria-label="Buscar producto"
                value={buscarProducto}
                onChange={(e) => setBuscarProducto(e.target.value)}
              />
              <select
                className="mp-select mv-pick-select"
                value={productoElegido}
                onChange={(e) => agregarProducto(e.target.value)}
                aria-label="Agregar producto"
                disabled={opcionesProducto.length === 0}
              >
                <option value="">
                  {opcionesProducto.length === 0
                    ? lineas.length === conStock.length
                      ? 'Ya agregaste todos los productos con stock'
                      : 'Ningún producto coincide'
                    : `Agregar producto (${num(opcionesProducto.length)} con stock)`}
                </option>
                {opcionesProducto.map((p) => (
                  <option key={p.id_producto} value={String(p.id_producto)}>
                    {p.nombre}, {p.sku}, {num(p.disponible)} u disponibles
                  </option>
                ))}
              </select>
            </div>
          )}

          {revisadas.length > 0 && (
            <div className="table-wrap dc-lines">
              <table className="mp-table">
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col" className="num-col">
                      Disponible
                    </th>
                    <th scope="col" className="num-col">
                      Cantidad (u)
                    </th>
                    <th scope="col" className="num-col">
                      Queda
                    </th>
                    <th scope="col">
                      <span className="visually-hidden">Quitar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {revisadas.map((l) => (
                    <tr key={l.id_producto}>
                      <td>
                        <span className="mp-main">{l.p.nombre}</span>
                        <span className="mp-sub">
                          SKU {l.p.sku}
                          {l.p.unidadesPorEmpaque > 1
                            ? `, ${l.p.tipoEmpaque === 'CAJA' ? 'caja' : 'empaque'} de ${num(l.p.unidadesPorEmpaque)} u`
                            : ''}
                          {l.p.modo === 'PALETIZADO' ? ', paletizado' : l.p.modo === 'SUELTO_CAMPO' ? ', suelto en campo' : ''}
                        </span>
                      </td>
                      <td className="num-col">{num(l.p.disponible)}</td>
                      <td className="num-col">
                        <input
                          type="number"
                          className="dc-qty"
                          min={1}
                          max={l.p.disponible}
                          step={1}
                          inputMode="numeric"
                          value={l.texto}
                          onChange={(e) => cambiarCantidad(l.id_producto, e.target.value)}
                          aria-label={`Cantidad de ${l.p.nombre}`}
                          aria-invalid={l.excede || (l.texto !== '' && !l.valida)}
                          autoFocus={l.texto === ''}
                        />
                        {l.excede ? (
                          <span className="field-error">Solo hay {num(l.p.disponible)}.</span>
                        ) : (
                          l.valida &&
                          l.p.unidadesPorEmpaque > 1 && <span className="dc-qty-help">{enEmpaques(l.cantidad, l.p)}</span>
                        )}
                      </td>
                      <td className={`num-col${l.valida && !l.excede && l.p.disponible - l.cantidad === 0 ? ' ct-warn' : ''}`}>
                        {l.valida && !l.excede ? num(l.p.disponible - l.cantidad) : '—'}
                      </td>
                      <td className="ag-actions">
                        <button
                          type="button"
                          className="btn-detail"
                          onClick={() => setLineas((ls) => ls.filter((x) => x.id_producto !== l.id_producto))}
                        >
                          Quitar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Paso 3 */}
        <section className="mi-step" aria-labelledby="dc-step-3">
          <h2 id="dc-step-3" className="mi-step-title">
            <span className="mi-step-num" aria-hidden="true">3</span>
            Datos del envío
          </h2>
          <div className="mc-form mv-fields">
            <div className="loc-form-row mv-row-even">
              <label>
                Fecha del despacho
                <input type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} required />
                {fechaFutura && <span className="field-error">No puede ser una fecha futura.</span>}
              </label>
              <label>
                Guía o documento (opcional)
                <input
                  type="text"
                  value={documento}
                  onChange={(e) => setDocumento(e.target.value)}
                  placeholder="Guía GR-001-4459"
                />
              </label>
            </div>
            <label>
              Observación (opcional)
              <input
                type="text"
                value={observacion}
                onChange={(e) => setObservacion(e.target.value)}
                placeholder="Remodelación del local, segunda entrega"
              />
            </label>
          </div>
        </section>
      </div>

      {/* Resumen */}
      <aside className="mv-summary" aria-live="polite" aria-labelledby="dc-summary-title">
        <h2 id="dc-summary-title" className="mp-preview-title">
          Qué va a pasar
        </h2>
        <dl className="pf-facts dc-summary-facts">
          <div className="pf-fact-wide">
            <dt>Sale de</dt>
            <dd>{almacen.nombre}</dd>
          </div>
          <div className="pf-fact-wide">
            <dt>Va a</dt>
            <dd>
              {agencia ? agencia.nombre : <span className="ct-muted">Elige la agencia</span>}
              {agencia?.direccion && <span className="mp-sub">{agencia.direccion}</span>}
            </dd>
          </div>
          <div>
            <dt>Productos</dt>
            <dd>{num(lineas.length)}</dd>
          </div>
          <div>
            <dt>Unidades</dt>
            <dd>{num(totalUnidades)}</dd>
          </div>
        </dl>

        {revisadas.some((l) => l.valida && !l.excede) && (
          <ul className="mv-effects">
            {revisadas
              .filter((l) => l.valida && !l.excede)
              .map((l) => (
                <li key={l.id_producto}>{efectoLinea(l.p, l.cantidad)}</li>
              ))}
            <li>Cada salida queda en el kardex con la agencia y el código del despacho.</li>
          </ul>
        )}

        {!listo && (
          <ul className="dc-missing">
            {faltas.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        )}

        <button type="submit" className="button mv-submit" disabled={!listo || guardando}>
          Registrar despacho
        </button>
      </aside>

      {confirmando && agencia && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="dc-confirm-title">
          <div className="modal-window confirm-dialog">
            <h2 id="dc-confirm-title" className="confirm-title">
              ¿Registrar el despacho a {agencia.nombre}?
            </h2>
            <ul className="confirm-list">
              {revisadas.map((l) => (
                <li key={l.id_producto}>
                  {num(l.cantidad)} u de {l.p.nombre}
                  {l.p.unidadesPorEmpaque > 1 ? ` (${enEmpaques(l.cantidad, l.p)})` : ''}
                </li>
              ))}
            </ul>
            <p className="confirm-text">
              Se descuentan del stock de {almacen.nombre}. Para corregirlo después hay que ajustar el inventario.
            </p>
            <div className="confirm-actions">
              <button type="button" className="button secondary" onClick={() => setConfirmando(false)} disabled={guardando}>
                Revisar
              </button>
              <button type="button" className="button" onClick={() => void registrar()} disabled={guardando}>
                {guardando ? 'Registrando…' : `Registrar ${num(totalUnidades)} u`}
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  )
}
