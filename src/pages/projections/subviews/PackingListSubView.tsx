import { useEffect, useMemo, useState } from 'react'
import type {
  OrderPackingPlan,
  PackingMode,
  PalletTagItem,
  ProductPackingSummary,
  PuchoConsolidationItem
} from '../../../services/packingListService'
import { packingListService } from '../../../services/packingListService'
import { PalletStickerModal, type PalletStickerData } from '../../../components/PalletStickerModal'

interface PackingListSubViewProps {
  plan: OrderPackingPlan
  onBack: () => void
  onOpenReceptions?: () => void
}

type Pestana = 'productos' | 'codigos' | 'contingencia'
type FiltroTipo = 'TODOS' | 'COMPLETO' | 'PUCHO'

const MODO_LABEL: Record<PackingMode, string> = {
  PALETIZADO: 'Paletizado',
  PICKING_CAJA: 'Por caja',
  SERIALIZADO: 'Serializado'
}

const CONTENEDOR_LABEL: Record<string, string> = {
  '40FT': '40 pies',
  '20FT': '20 pies',
  LCL: 'Carga consolidada'
}

const EMPAQUE_PLURAL: Record<string, [string, string]> = {
  CAJA: ['caja', 'cajas'],
  PAQUETE: ['paquete', 'paquetes'],
  BOLSA: ['bolsa', 'bolsas'],
  ROLLO: ['rollo', 'rollos'],
  FARDO: ['fardo', 'fardos']
}

const fmt = (n: number) => n.toLocaleString('es-PE')
const modoDe = (p: ProductPackingSummary): PackingMode => p.modo ?? 'PALETIZADO'
const empaque = (p: ProductPackingSummary, n: number) => {
  const [s, pl] = EMPAQUE_PLURAL[(p.tipo_empaque || 'CAJA').toUpperCase()] ?? EMPAQUE_PLURAL.CAJA
  return n === 1 ? s : pl
}

/** Agrupa códigos consecutivos: IMP00001, IMP00002, IMP00003 → "IMP00001 – IMP00003" */
function rangosDeCodigos(tags: string[]): string[] {
  const out: string[] = []
  let ini = 0
  const num = (t: string) => Number(t.replace(/\D/g, ''))
  const pre = (t: string) => t.replace(/\d+$/, '')
  for (let i = 1; i <= tags.length; i++) {
    const corte =
      i === tags.length || pre(tags[i]) !== pre(tags[i - 1]) || num(tags[i]) !== num(tags[i - 1]) + 1
    if (corte) {
      out.push(i - 1 === ini ? tags[ini] : `${tags[ini]} – ${tags[i - 1]}`)
      ini = i
    }
  }
  return out
}

function desglose(p: ProductPackingSummary): string {
  const modo = modoDe(p)
  if (modo === 'SERIALIZADO') return `${fmt(p.cantidad_pedida)} ${p.cantidad_pedida === 1 ? 'equipo' : 'equipos'} con número de serie`
  if (p.sin_regla) return 'Falta la regla de empaque'
  if (modo === 'PICKING_CAJA') {
    const completas = p.unidades_pucho > 0 ? p.cajas_totales - 1 : p.cajas_totales
    return p.unidades_pucho > 0
      ? `${fmt(completas)} ${empaque(p, completas)} cerradas + 1 con ${fmt(p.unidades_pucho)} u`
      : `${fmt(p.cajas_totales)} ${empaque(p, p.cajas_totales)} cerradas`
  }
  const partes: string[] = []
  if (p.paletas_completas > 0) partes.push(`${p.paletas_completas} ${p.paletas_completas === 1 ? 'paleta completa' : 'paletas completas'}`)
  if (p.cajas_pucho > 0) partes.push(`pucho de ${p.cajas_pucho} ${empaque(p, p.cajas_pucho)}`)
  return partes.join(' + ') || '—'
}

export function PackingListSubView({ plan, onBack, onOpenReceptions }: PackingListSubViewProps) {
  const [pestana, setPestana] = useState<Pestana>('productos')
  const [busqueda, setBusqueda] = useState('')
  const [filtroTipo, setFiltroTipo] = useState<FiltroTipo>('TODOS')
  const [copiado, setCopiado] = useState<string | null>(null)
  const [sticker, setSticker] = useState<PalletStickerData | null>(null)
  const [consolidaciones, setConsolidaciones] = useState<PuchoConsolidationItem[]>([])
  const [limite, setLimite] = useState(50)

  useEffect(() => {
    let vivo = true
    packingListService
      .detectWarehousePuchosForPlan(plan.productos, plan.prefijo_almacen)
      .then((r) => vivo && setConsolidaciones(r))
      .catch(() => vivo && setConsolidaciones([]))
    return () => {
      vivo = false
    }
  }, [plan])

  const consolidacionPorProducto = useMemo(
    () => new Map(consolidaciones.map((c) => [c.id_producto, c])),
    [consolidaciones]
  )

  const sinRegla = useMemo(() => plan.productos.filter((p) => p.sin_regla), [plan])
  const totalSeries = plan.total_series ?? plan.productos.filter((p) => modoDe(p) === 'SERIALIZADO').reduce((a, p) => a + p.cantidad_pedida, 0)
  const totalCajasSueltas =
    plan.total_cajas_sueltas ?? plan.productos.filter((p) => modoDe(p) === 'PICKING_CAJA').reduce((a, p) => a + p.cajas_totales, 0)
  const totalCodigos = plan.etiquetas_bultos.length + plan.etiquetas_reserva.length

  const codigosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return plan.etiquetas_bultos.filter((t) => {
      const okTipo = filtroTipo === 'TODOS' || t.tipo === filtroTipo
      const okTexto = !q || t.uid_tag.toLowerCase().includes(q) || t.nombre.toLowerCase().includes(q) || t.sku.toLowerCase().includes(q)
      return okTipo && okTexto
    })
  }, [plan, busqueda, filtroTipo])

  const copiar = (texto: string, clave: string) => {
    void navigator.clipboard.writeText(texto)
    setCopiado(clave)
    window.setTimeout(() => setCopiado(null), 2000)
  }

  const abrirSticker = (t: PalletTagItem) => {
    setSticker({
      almacenNombre: `Almacén ${plan.prefijo_almacen}`,
      empresa: 'SHALOM',
      tagRfid: t.uid_tag,
      ordenNumero: plan.numero_orden,
      sku: t.sku,
      productoNombre: t.nombre,
      cajas: t.cajas,
      unidades: t.unidades,
      cajasPorCamada: null,
      camadas: null,
      pesoTotalKg: null,
      pareto: 'CLASE B',
      fecha: plan.fecha_emision
    })
  }

  const contenedor = CONTENEDOR_LABEL[plan.contenedor] ?? plan.contenedor
  const atenciones = sinRegla.length + consolidaciones.length
  const nCompletas = plan.etiquetas_bultos.filter((t) => t.tipo !== 'PUCHO').length
  const nPuchos = plan.etiquetas_bultos.length - nCompletas
  const reservaLibres = plan.etiquetas_reserva.filter((r) => !r.liberado).length

  return (
    <section className="mx-view pk-view" aria-labelledby="pk-title">
      <button type="button" className="link-back no-print" onClick={onBack}>
        Volver a la orden
      </button>

      <header className="page-head">
        <div>
          <h1 id="pk-title" className="page-title">
            Packing list de {plan.numero_orden}
          </h1>
          <ul className="pf-meta">
            <li>{plan.proveedor}</li>
            <li>Contenedor {contenedor}</li>
            <li>Emitida el {plan.fecha_emision}</li>
            <li>
              Llega al almacén <strong>{plan.prefijo_almacen}</strong>
            </li>
          </ul>
        </div>
        <div className="page-head-actions no-print">
          {onOpenReceptions && (
            <button type="button" className="button secondary" onClick={onOpenReceptions}>
              Ver en Recepciones
            </button>
          )}
          <button type="button" className="button secondary" onClick={() => window.print()}>
            Imprimir
          </button>
          <button type="button" className="button" onClick={() => packingListService.exportPackingListToExcel(plan)}>
            Descargar Excel
          </button>
        </div>
      </header>

      {/* Indicadores del embarque */}
      <dl className="kpi-strip" aria-label="Resumen del embarque">
        <div className="kpi">
          <dt className="kpi-label">Unidades</dt>
          <dd className="kpi-value">{fmt(plan.total_unidades)}</dd>
          <dd className="kpi-context">
            {plan.productos.length} {plan.productos.length === 1 ? 'producto' : 'productos'}
            {plan.peso_total_kg ? `, unos ${fmt(Math.round(plan.peso_total_kg))} kg` : ''}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Paletas a recibir</dt>
          <dd className="kpi-value">{fmt(plan.total_bultos_previstos)}</dd>
          <dd className="kpi-context">
            {fmt(plan.total_paletas_completas)} completas
            {plan.total_puchos > 0
              ? ` y ${fmt(plan.total_puchos)} ${plan.total_puchos === 1 ? 'pucho' : 'puchos'}`
              : ', sin puchos'}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Sin paletizar</dt>
          <dd className="kpi-value">{fmt(totalCajasSueltas)}</dd>
          <dd className="kpi-context">
            {totalCajasSueltas === 0 && totalSeries === 0
              ? 'Todo llega en paletas'
              : `${totalCajasSueltas === 1 ? 'Caja que se cuenta' : 'Cajas que se cuentan'}${
                  totalSeries > 0 ? ` y ${fmt(totalSeries)} ${totalSeries === 1 ? 'equipo' : 'equipos'} con serie` : ''
                }`}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Códigos reservados</dt>
          <dd className="kpi-value">{fmt(totalCodigos)}</dd>
          <dd className="kpi-context">
            {fmt(plan.etiquetas_bultos.length)} de paleta y {fmt(plan.etiquetas_reserva.length)} de contingencia
          </dd>
        </div>
      </dl>

      {/* Atención requerida */}
      {atenciones > 0 && (
        <section className="mi-step pk-attn" aria-labelledby="pk-attn-title">
          <div className="mi-step-head">
            <h2 id="pk-attn-title" className="mi-step-title">
              Atención requerida
            </h2>
            <span className="pf-level is-warning">
              {atenciones} {atenciones === 1 ? 'punto por revisar' : 'puntos por revisar'}
            </span>
          </div>
          <ul className="pk-attn-list">
            {sinRegla.map((p) => (
              <li key={`regla-${p.id_producto}-${p.nombre}`} className="mi-alert is-danger">
                <strong>Falta la regla de empaque de {p.nombre}.</strong> No tiene{' '}
                {modoDe(p) === 'PICKING_CAJA' ? 'unidades por caja' : 'unidades por empaque ni empaques por paleta'}, así
                que no recibió códigos de paleta. Complétala en Maestros y empaque.
              </li>
            ))}
            {consolidaciones.map((c, i) => (
              <li key={`pucho-${c.id_producto}-${i}`} className="mi-alert is-warning">
                <strong>
                  Unir pucho de {c.nombre} ({c.titulo_caso}).
                </strong>{' '}
                Ya hay un pucho de {c.cajas_existentes} cajas en {c.ubicacion_existente} con el código{' '}
                {c.tag_existente}. {c.instruccion}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Secciones */}
      <div className="mp-segmented no-print" role="group" aria-label="Secciones del packing list">
        <button type="button" aria-pressed={pestana === 'productos'} onClick={() => setPestana('productos')}>
          Por producto <span>{plan.productos.length}</span>
        </button>
        <button type="button" aria-pressed={pestana === 'codigos'} onClick={() => setPestana('codigos')}>
          Códigos de paleta <span>{plan.etiquetas_bultos.length}</span>
        </button>
        <button type="button" aria-pressed={pestana === 'contingencia'} onClick={() => setPestana('contingencia')}>
          Contingencia <span>{plan.etiquetas_reserva.length}</span>
        </button>
      </div>

      {/* Por producto */}
      {pestana === 'productos' && (
        <section className="pk-section" aria-labelledby="pk-prod-title">
          <div>
            <h2 id="pk-prod-title" className="mi-step-title">
              Cómo llega cada producto
            </h2>
            <p className="rc-step-text">
              Calculado con la regla de empaque del catálogo. Solo las paletas llevan tag RFID; lo que va por caja se
              cuenta y los equipos se identifican por su serie.
            </p>
          </div>
          <div className="table-wrap">
            <table className="mp-table pk-table">
              <thead>
                <tr>
                  <th scope="col">Producto</th>
                  <th scope="col" className="num-col">
                    Unidades
                  </th>
                  <th scope="col">Empaque</th>
                  <th scope="col">Llega como</th>
                  <th scope="col" className="num-col">
                    Paletas
                  </th>
                  <th scope="col">Códigos de paleta</th>
                </tr>
              </thead>
              <tbody>
                {plan.productos.map((p, i) => {
                  const modo = modoDe(p)
                  const codigos = p.paletas.map((t) => t.uid_tag)
                  const consol = consolidacionPorProducto.get(p.id_producto)
                  return (
                    <tr key={`${p.id_producto}-${i}`}>
                      <td>
                        <div className="mp-main">{p.nombre}</div>
                        <div className="mp-sub">
                          SKU {p.sku}, {MODO_LABEL[modo].toLowerCase()}
                        </div>
                      </td>
                      <td className="num-col pk-strong">{fmt(p.cantidad_pedida)}</td>
                      <td className="pk-muted">
                        {modo === 'SERIALIZADO'
                          ? '1 unidad, 1 serie'
                          : p.sin_regla && !p.unidades_por_caja
                            ? 'Sin regla'
                            : modo === 'PICKING_CAJA'
                              ? `${fmt(p.unidades_por_caja)} u por ${empaque(p, 1)}`
                              : p.sin_regla
                                ? `${fmt(p.unidades_por_caja)} u por ${empaque(p, 1)}, sin paleta definida`
                                : `${fmt(p.unidades_por_caja)} u por ${empaque(p, 1)}, ${p.cajas_por_paleta} ${empaque(p, p.cajas_por_paleta)} por paleta`}
                      </td>
                      <td>
                        {p.sin_regla ? <span className="pf-level is-danger">{desglose(p)}</span> : desglose(p)}
                        {consol && <div className="pk-consol">Unir con el pucho {consol.tag_existente}</div>}
                      </td>
                      <td className="num-col pk-strong">{modo === 'PALETIZADO' ? fmt(p.total_bultos) : '—'}</td>
                      <td>
                        {codigos.length > 0 ? (
                          <span className="pk-codes" title={codigos.join(', ')}>
                            {rangosDeCodigos(codigos).join(', ')}
                          </span>
                        ) : (
                          <span className="mp-sub">{modo === 'PALETIZADO' ? '—' : 'No lleva'}</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="pk-total">
                  <th scope="row">Total</th>
                  <td className="num-col">{fmt(plan.total_unidades)}</td>
                  <td />
                  <td className="pk-muted">
                    {fmt(plan.total_paletas_completas)} completas, {fmt(plan.total_puchos)} puchos,{' '}
                    {fmt(totalCajasSueltas)} cajas y {fmt(totalSeries)} series
                  </td>
                  <td className="num-col">{fmt(plan.total_bultos_previstos)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {/* Códigos de paleta */}
      {pestana === 'codigos' && (
        <section className="pk-section" aria-labelledby="pk-cod-title">
          <div>
            <h2 id="pk-cod-title" className="mi-step-title">
              Códigos de paleta
            </h2>
            <p className="rc-step-text">
              Reservados para esta orden. Al recibir, cada paleta se rotula con su código y queda ligada a la orden.
            </p>
          </div>

          {plan.etiquetas_bultos.length === 0 ? (
            <p className="mp-state mp-state-empty">
              Esta orden no tiene productos paletizados, así que no lleva códigos de paleta.
            </p>
          ) : (
            <>
              <div className="mp-toolbar no-print">
                <input
                  type="search"
                  className="mp-search"
                  value={busqueda}
                  onChange={(e) => {
                    setBusqueda(e.target.value)
                    setLimite(50)
                  }}
                  placeholder="Buscar código, SKU o producto"
                  aria-label="Buscar código, SKU o producto"
                />
                <div className="mp-segmented" role="group" aria-label="Tipo de paleta">
                  <button type="button" aria-pressed={filtroTipo === 'TODOS'} onClick={() => {
                      setFiltroTipo('TODOS')
                      setLimite(50)
                    }}>
                    Todas <span>{plan.etiquetas_bultos.length}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={filtroTipo === 'COMPLETO'}
                    onClick={() => {
                      setFiltroTipo('COMPLETO')
                      setLimite(50)
                    }}
                  >
                    Completas <span>{nCompletas}</span>
                  </button>
                  <button type="button" aria-pressed={filtroTipo === 'PUCHO'} onClick={() => {
                      setFiltroTipo('PUCHO')
                      setLimite(50)
                    }}>
                    Puchos <span>{nPuchos}</span>
                  </button>
                </div>
                <button
                  type="button"
                  className="btn-detail"
                  onClick={() => copiar(plan.etiquetas_bultos.map((t) => t.uid_tag).join('\n'), '__todos')}
                >
                  {copiado === '__todos' ? `${plan.etiquetas_bultos.length} códigos copiados` : 'Copiar todos los códigos'}
                </button>
              </div>

              <div className="table-wrap">
                <table className="mp-table pk-table">
                  <thead>
                    <tr>
                      <th scope="col" className="num-col">
                        N.°
                      </th>
                      <th scope="col">Código</th>
                      <th scope="col">Tipo</th>
                      <th scope="col">Producto</th>
                      <th scope="col" className="num-col">
                        Empaques
                      </th>
                      <th scope="col" className="num-col">
                        Unidades
                      </th>
                      <th scope="col" className="no-print">
                        <span className="visually-hidden">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {codigosFiltrados.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="mp-state">
                          Ningún código coincide con «{busqueda.trim() || 'el filtro'}».
                        </td>
                      </tr>
                    ) : (
                      codigosFiltrados.slice(0, limite).map((t) => (
                        <tr key={t.uid_tag}>
                          <td className="num-col pk-muted">{t.bulto_numero}</td>
                          <td className="pk-code">{t.uid_tag}</td>
                          <td>
                            {t.tipo === 'PUCHO' ? (
                              <span className="pf-level is-warning">Pucho</span>
                            ) : (
                              <span className="pf-level is-brand">Completa</span>
                            )}
                          </td>
                          <td>
                            <div className="mp-main">{t.nombre}</div>
                            <div className="mp-sub">SKU {t.sku}</div>
                          </td>
                          <td className="num-col">{fmt(t.cajas)}</td>
                          <td className="num-col">{fmt(t.unidades)}</td>
                          <td className="no-print">
                            <div className="pk-actions">
                              <button type="button" className="btn-detail" onClick={() => copiar(t.uid_tag, t.uid_tag)}>
                                {copiado === t.uid_tag ? 'Copiado' : 'Copiar'}
                              </button>
                              <button type="button" className="btn-detail" onClick={() => abrirSticker(t)}>
                                Ver etiqueta
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {codigosFiltrados.length > limite && (
                <div className="pk-more no-print">
                  <span className="pk-muted">
                    Mostrando {fmt(limite)} de {fmt(codigosFiltrados.length)} códigos
                  </span>
                  <button type="button" className="button secondary" onClick={() => setLimite((n) => n + 100)}>
                    Mostrar {fmt(Math.min(100, codigosFiltrados.length - limite))} más
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Contingencia */}
      {pestana === 'contingencia' && (
        <section className="mi-step" aria-labelledby="pk-res-title">
          <div className="mi-step-head">
            <h2 id="pk-res-title" className="mi-step-title">
              Códigos de contingencia
            </h2>
            {plan.etiquetas_reserva.length > 0 && (
              <span className="pf-level is-brand">
                {reservaLibres} de {plan.etiquetas_reserva.length} disponibles
              </span>
            )}
          </div>
          <p className="rc-step-text">
            Si en la descarga aparece una paleta que no estaba prevista, se rotula con uno de estos códigos para no
            detenerla. Solo se usan cuando el producto ya agotó sus propios códigos; los que sobren se liberan al
            liquidar la recepción.
          </p>
          {plan.etiquetas_reserva.length === 0 ? (
            <p className="mp-state mp-state-empty">
              Esta orden no reservó códigos de contingencia porque no tiene productos paletizados.
            </p>
          ) : (
            <ul className="pk-chips">
              {plan.etiquetas_reserva.map((r) => (
                <li key={r.uid_tag}>
                  <button
                    type="button"
                    className={`pk-chip${r.liberado ? ' is-free' : ''}`}
                    onClick={() => copiar(r.uid_tag, r.uid_tag)}
                    aria-label={`Copiar ${r.uid_tag}${r.liberado ? ', liberado' : ''}`}
                  >
                    <span className="pk-code">{r.uid_tag}</span>
                    <span className="pk-chip-state">
                      {copiado === r.uid_tag ? 'Copiado' : r.liberado ? 'Liberado' : 'Copiar'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <PalletStickerModal isOpen={!!sticker} onClose={() => setSticker(null)} data={sticker} />
    </section>
  )
}
