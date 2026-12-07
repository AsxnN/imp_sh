import { useState, type FormEvent } from 'react'
import type { ImportOrder, ImportOrderDetail, OrderReceptionState } from '../../types/receptions'
import type { WarehouseOption } from '../../services/receptionService'
import { MODO_INFO, normalizarModo } from '../products/empaque'

type Datos = { cajas?: number; unidades_sueltas?: number; numero_serie?: string; cantidad?: number }

interface Props {
  order: ImportOrder
  warehouse?: WarehouseOption | null
  orderDetail: ImportOrderDetail
  receptionState: OrderReceptionState
  onRegister: (datos: Datos) => Promise<{ cantidad: number; cajas: number; unidades_sueltas: number; numero_serie: string | null }>
  onBack: () => void
}

const num = (n: number) => n.toLocaleString('es-PE')
const entero = (v: string) => (/^\d+$/.test(v.trim()) ? parseInt(v, 10) : NaN)

/**
 * Recepción de productos que no van en paleta con tag:
 *  - Por caja: cajas cerradas y unidades sueltas.
 *  - Serializado: un equipo por número de serie (stockas, coolers, maquinaria).
 *  - Suelto en campo: cantidad entera en su unidad de medida (fierro, cemento, arena).
 */
export function ItemReceptionView({ order, warehouse, orderDetail, receptionState, onRegister, onBack }: Props) {
  const product = orderDetail.producto
  const modo = normalizarModo(product?.modo_manejo as never)
  const upc = product?.regla_empaque?.unidades_por_caja || 0
  const sinCaja = modo === 'PICKING_CAJA' && !upc
  const um = (product?.unidad_medida || 'unidad').toLowerCase()
  const umPlural = ['unidad', 'und', 'u', 'un'].includes(um) ? 'unidades' : um.endsWith('s') ? um : `${um}${/[aeiou]$/.test(um) ? 's' : 'es'}`
  const liquidada = order.estado === 'RECIBIDA' || receptionState.estado_recepcion === 'LIQUIDADA'

  const items = (receptionState.items_recibidos ?? []).filter((i) => i.id_producto === orderDetail.id_producto)
  const pedido = Number(orderDetail.cantidad_pedida) || 0
  const recibido = items.reduce((a, i) => a + i.cantidad, 0)
  const diferencia = recibido - pedido
  const pct = pedido > 0 ? Math.min(100, Math.round((recibido / pedido) * 100)) : 0
  // "1 equipo", "2 equipos": la unidad en singular o plural según la cantidad
  const unidadTexto = (n: number) =>
    modo === 'SERIALIZADO'
      ? n === 1 ? 'equipo' : 'equipos'
      : modo === 'SUELTO_CAMPO'
        ? n === 1 ? um : umPlural
        : n === 1 ? 'unidad' : 'unidades'

  const [cajas, setCajas] = useState('')
  const [sueltas, setSueltas] = useState('')
  const [serie, setSerie] = useState('')
  const [cantidad, setCantidad] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  const nCajas = cajas.trim() === '' ? 0 : entero(cajas)
  const nSueltas = sueltas.trim() === '' ? 0 : entero(sueltas)
  const nCantidad = entero(cantidad)
  const aIngresar =
    modo === 'PICKING_CAJA'
      ? (Number.isNaN(nCajas) ? 0 : nCajas) * upc + (Number.isNaN(nSueltas) ? 0 : nSueltas)
      : modo === 'SERIALIZADO'
        ? serie.trim()
          ? 1
          : 0
        : Number.isNaN(nCantidad)
          ? 0
          : nCantidad
  const quedaria = recibido + aIngresar

  function validar(): string | null {
    if (modo === 'PICKING_CAJA') {
      if (Number.isNaN(nCajas) || Number.isNaN(nSueltas)) return 'Las cajas y las unidades sueltas van en números enteros.'
      if (nCajas === 0 && nSueltas === 0) return 'Indica al menos una caja o unidades sueltas.'
      if (nSueltas >= upc) return `Las unidades sueltas deben ser menos de ${upc}: con ${upc} se completa una caja.`
      return null
    }
    if (modo === 'SERIALIZADO') return serie.trim() ? null : 'Escanea o escribe el número de serie del equipo.'
    if (Number.isNaN(nCantidad)) return 'La cantidad va en números enteros.'
    if (nCantidad <= 0) return 'Indica cuánto llegó.'
    return null
  }

  async function registrar(e: FormEvent) {
    e.preventDefault()
    setOk(null)
    const msg = validar()
    if (msg) return setError(msg)
    setError(null)
    setGuardando(true)
    try {
      const datos: Datos =
        modo === 'PICKING_CAJA'
          ? { cajas: nCajas, unidades_sueltas: nSueltas }
          : modo === 'SERIALIZADO'
            ? { numero_serie: serie.trim().toUpperCase() }
            : { cantidad: nCantidad }
      const r = await onRegister(datos)
      setOk(
        modo === 'SERIALIZADO'
          ? `Equipo ${r.numero_serie} registrado en la orden ${order.numero_orden}.`
          : modo === 'PICKING_CAJA'
            ? `Registraste ${num(r.cajas)} cajas${r.unidades_sueltas > 0 ? ` y ${num(r.unidades_sueltas)} u sueltas` : ''} (${num(r.cantidad)} u).`
            : `Registraste ${num(r.cantidad)} ${umPlural} en la zona de campo.`
      )
      setCajas('')
      setSueltas('')
      setSerie('')
      setCantidad('')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el ingreso.')
    } finally {
      setGuardando(false)
    }
  }

  const balance =
    diferencia === 0
      ? { label: 'Completo', tone: 'is-success' }
      : diferencia < 0
        ? { label: `${Math.abs(diferencia) === 1 ? 'Falta' : 'Faltan'} ${num(Math.abs(diferencia))} ${unidadTexto(Math.abs(diferencia))}`, tone: 'is-warning' }
        : { label: `Sobran ${num(diferencia)} ${unidadTexto(diferencia)}`, tone: 'is-brand' }

  return (
    <section className="rc-order rc-product" aria-labelledby="rc-item-title">
      <button type="button" className="link-back" onClick={onBack}>
        Volver a la orden {order.numero_orden}
      </button>

      <header className="page-head">
        <div>
          <h1 id="rc-item-title" className="page-title">
            {product?.nombre ?? 'Producto'}
          </h1>
          <ul className="pf-meta">
            <li>
              <span className="sku-badge">{product?.sku}</span>
            </li>
            <li>Orden {order.numero_orden}</li>
            <li>Entra a {warehouse?.nombre ?? 'el almacén'}</li>
            <li>
              Contenedor{' '}
              {receptionState.numero_contenedor_seleccionado ? (
                receptionState.numero_contenedor_seleccionado
              ) : (
                <span className="loc-warn">sin vincular</span>
              )}
            </li>
            <li>
              {MODO_INFO[modo].label}
              {modo === 'PICKING_CAJA' ? (upc ? `, ${upc} u por caja` : '') : modo === 'SUELTO_CAMPO' ? `, en ${umPlural}` : ''}
            </li>
          </ul>
        </div>
      </header>

      {liquidada && (
        <div className="notice-bar is-success" role="status">
          <span>La orden ya está liquidada. Esta ficha es solo de consulta.</span>
        </div>
      )}

      <dl className="kpi-strip" aria-label="Avance del producto">
        <div className="kpi">
          <dt className="kpi-label">Recibido</dt>
          <dd className="kpi-value">{pct} %</dd>
          <dd className="kpi-meter" aria-hidden="true">
            <span className={`kpi-meter-fill${pct === 100 ? ' is-success' : ''}`} style={{ width: `${pct}%` }} />
          </dd>
          <dd className="kpi-context">
            {num(recibido)} de {num(pedido)} {unidadTexto(pedido)}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">{modo === 'SERIALIZADO' ? 'Equipos registrados' : 'Ingresos'}</dt>
          <dd className="kpi-value">{num(items.length)}</dd>
          <dd className="kpi-context">
            {modo === 'PICKING_CAJA'
              ? `${num(items.reduce((a, i) => a + i.cajas, 0))} cajas`
              : modo === 'SERIALIZADO'
                ? 'Uno por número de serie'
                : 'A la zona de campo'}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Balance</dt>
          <dd className="kpi-value rc-kpi-text">
            <span className={`pf-level ${balance.tone}`}>{balance.label}</span>
          </dd>
          <dd className="kpi-context">Frente a lo aprobado</dd>
        </div>
      </dl>

      {!liquidada && sinCaja && (
        <p className="mi-alert is-warning" role="status">
          Este producto aún no tiene cuántas unidades trae cada caja. Anótalo en el packing list de la orden {order.numero_orden}{' '}
          y vuelve aquí para registrarlo.
        </p>
      )}

      {!liquidada && !sinCaja && (
        <section className="mi-step rc-register" aria-labelledby="rc-item-register">
          <h2 id="rc-item-register" className="mi-step-title">
            {modo === 'SERIALIZADO' ? 'Registrar un equipo' : 'Registrar lo que llegó'}
          </h2>
          {error && (
            <p className="mi-alert is-danger" role="alert">
              {error}
            </p>
          )}
          {ok && (
            <p className="mi-alert is-success" role="status">
              {ok}
            </p>
          )}
          <form className="mc-form rc-item-form" onSubmit={registrar} noValidate>
            {modo === 'PICKING_CAJA' && (
              <div className="ct-row">
                <label>
                  Cajas cerradas
                  <input type="number" inputMode="numeric" min={0} step={1} value={cajas} onChange={(e) => setCajas(e.target.value)} placeholder="0" autoFocus />
                </label>
                <label>
                  Unidades sueltas
                  <input type="number" inputMode="numeric" min={0} max={Math.max(0, upc - 1)} step={1} value={sueltas} onChange={(e) => setSueltas(e.target.value)} placeholder="0" />
                  <span className="us-help">Menos de {upc}, de una caja abierta.</span>
                </label>
              </div>
            )}
            {modo === 'SERIALIZADO' && (
              <label>
                Número de serie de fábrica
                <input
                  value={serie}
                  onChange={(e) => setSerie(e.target.value.toUpperCase())}
                  placeholder="Escanea la placa del equipo"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                />
                <span className="us-help">Un registro por equipo. El número no se puede repetir.</span>
              </label>
            )}
            {modo === 'SUELTO_CAMPO' && (
              <label>
                Cantidad que llegó
                <input type="number" inputMode="numeric" min={1} step={1} value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder="0" autoFocus />
                <span className="us-help">En {umPlural}, solo números enteros. Se guarda en la zona de campo.</span>
              </label>
            )}

            <p className="rc-tag-help">
              {aIngresar > 0
                ? `Entran ${num(aIngresar)} ${unidadTexto(aIngresar)}. Quedaría ${num(quedaria)} de ${num(pedido)}${
                    quedaria > pedido ? `: llegaron ${num(quedaria - pedido)} de más y la orden se liquida con sobrantes` : ''
                  }.`
                : pedido - recibido > 0
                  ? `${pedido - recibido === 1 ? 'Falta' : 'Faltan'} ${num(pedido - recibido)} ${unidadTexto(pedido - recibido)} por registrar.`
                  : 'Ya se registró todo lo aprobado. Si llegó más, regístralo igual: queda como sobrante.'}
            </p>

            <div className="mc-form-actions">
              <button type="submit" className="button" disabled={guardando || aIngresar <= 0}>
                {guardando ? 'Registrando…' : modo === 'SERIALIZADO' ? 'Registrar equipo' : 'Registrar ingreso'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="loc-panel" aria-labelledby="rc-item-list">
        <header className="loc-panel-head">
          <h2 id="rc-item-list" className="loc-panel-title">
            {modo === 'SERIALIZADO' ? 'Equipos registrados' : 'Ingresos registrados'}
            <span className="tab-count">{items.length}</span>
          </h2>
        </header>
        {items.length === 0 ? (
          <p className="pf-empty">{liquidada ? 'No se registró nada de este producto.' : 'Aún no registras nada de este producto.'}</p>
        ) : (
          <div className="table-wrap">
            <table className="mp-table">
              <thead>
                <tr>
                  {modo === 'SERIALIZADO' && <th scope="col">Número de serie</th>}
                  {modo === 'PICKING_CAJA' && (
                    <>
                      <th scope="col" className="num-col">
                        Cajas
                      </th>
                      <th scope="col" className="num-col">
                        Sueltas
                      </th>
                    </>
                  )}
                  <th scope="col" className="num-col">
                    {modo === 'SUELTO_CAMPO' ? `Cantidad (${umPlural})` : 'Unidades'}
                  </th>
                  <th scope="col">Registrado</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id_item}>
                    {modo === 'SERIALIZADO' && (
                      <td>
                        <span className="sku-badge">{i.numero_serie}</span>
                      </td>
                    )}
                    {modo === 'PICKING_CAJA' && (
                      <>
                        <td className="num-col">{num(i.cajas)}</td>
                        <td className="num-col">{num(i.unidades_sueltas)}</td>
                      </>
                    )}
                    <td className="num-col">{num(i.cantidad)}</td>
                    <td className="mv-date">{i.fecha_hora}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  )
}
