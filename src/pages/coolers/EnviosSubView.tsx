import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react'
import { claveAgencia, type Agencia } from '../../services/agenciaService'
import { coolerService, type Envio } from '../../services/coolerService'
import { hoyLima } from '../../services/despachoConstruccionService'
import { CodigosInput } from './CodigosInput'
import { fechaCorta } from './TallerSubView'

type Props = {
  agencias: Agencia[]
  envios: Envio[]
  loading: boolean
  busqueda: string
  onRegistrado: (mensaje: string) => Promise<void> | void
  onGoToAgencies?: () => void
}

type Foto = { file: File; url: string }

const MAX_FOTOS = 4
const num = (n: number) => n.toLocaleString('es-PE')
const nuevaClave = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `clr-${Date.now()}-${Math.random()}`

export function EnviosSubView({ agencias, envios, loading, busqueda, onRegistrado, onGoToAgencies }: Props) {
  const hoy = hoyLima()
  const [buscarAgencia, setBuscarAgencia] = useState('')
  const [idAgencia, setIdAgencia] = useState('')
  const [codigos, setCodigos] = useState<string[]>([])
  const [fotos, setFotos] = useState<Foto[]>([])
  const [fecha, setFecha] = useState(hoy)
  const [observacion, setObservacion] = useState('')
  const [clave, setClave] = useState(nuevaClave)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [abierto, setAbierto] = useState<number | null>(null)
  const [ampliada, setAmpliada] = useState<string | null>(null)

  // Libera las vistas previas al salir
  useEffect(() => () => fotos.forEach((f) => URL.revokeObjectURL(f.url)), []) // eslint-disable-line react-hooks/exhaustive-deps

  const activas = useMemo(() => agencias.filter((a) => a.activo), [agencias])
  const qa = claveAgencia(buscarAgencia)
  const agenciasFiltradas = useMemo(
    () => activas.filter((a) => !qa || claveAgencia(a.nombre).includes(qa) || claveAgencia(a.direccion ?? '').includes(qa)),
    [activas, qa]
  )
  const agencia = activas.find((a) => String(a.id_agencia) === idAgencia) ?? null

  const fechaFutura = fecha > hoy
  const faltas: string[] = []
  if (!agencia) faltas.push('Elige la agencia.')
  if (codigos.length === 0) faltas.push('Agrega al menos un código.')
  if (fotos.length === 0) faltas.push('Sube al menos una foto.')
  if (!fecha || fechaFutura) faltas.push('La fecha no puede ser futura.')
  const listo = faltas.length === 0

  function agregarFotos(lista: FileList | null) {
    if (!lista) return
    const libres = MAX_FOTOS - fotos.length
    const nuevas = [...lista].filter((f) => f.type.startsWith('image/')).slice(0, libres)
    if (lista.length > libres) setError(`Solo se pueden subir ${MAX_FOTOS} fotos por envío.`)
    setFotos((fs) => [...fs, ...nuevas.map((file) => ({ file, url: URL.createObjectURL(file) }))])
  }

  function quitarFoto(i: number) {
    setFotos((fs) => {
      URL.revokeObjectURL(fs[i].url)
      return fs.filter((_, j) => j !== i)
    })
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!listo || !agencia) return
    setGuardando(true)
    setError(null)
    try {
      const r = await coolerService.registrarEnvio({
        idAgencia: agencia.id_agencia,
        codigos,
        fotos: fotos.map((f) => f.file),
        fecha,
        observacion,
        clave
      })
      fotos.forEach((f) => URL.revokeObjectURL(f.url))
      setFotos([])
      setCodigos([])
      setObservacion('')
      setClave(nuevaClave())
      await onRegistrado(
        r.repetido
          ? `El envío ${r.codigo} ya estaba registrado.`
          : `Registraste ${r.codigo}: ${num(r.total)} ${r.total === 1 ? 'cooler' : 'coolers'} a ${r.agencia}.`
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el envío.')
    } finally {
      setGuardando(false)
    }
  }

  const q = busqueda.trim().toUpperCase()
  const filtrados = q
    ? envios.filter((e) => e.codigos.some((c) => c.includes(q)) || e.codigo.includes(q) || claveAgencia(e.agencia?.nombre ?? '').includes(claveAgencia(busqueda)))
    : envios

  if (!loading && activas.length === 0) {
    return (
      <div className="mp-state mp-state-empty">
        <p>Aún no hay agencias activas. Agrégalas en Maestros y empaque, pestaña Agencias.</p>
        {onGoToAgencies && (
          <button type="button" className="button" onClick={onGoToAgencies}>
            Ir a Agencias
          </button>
        )}
      </div>
    )
  }

  return (
    <>
      <form className="mv-operate" onSubmit={onSubmit}>
        <div className="mv-steps">
          {error && (
            <p className="mi-alert is-danger" role="alert">
              {error}
            </p>
          )}

          <section className="mi-step" aria-labelledby="clr-e-1">
            <h2 id="clr-e-1" className="mi-step-title">
              <span className="mi-step-num" aria-hidden="true">1</span>
              ¿A qué agencia van?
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
            {agencia?.direccion && <p className="us-help">Dirección: {agencia.direccion}</p>}
          </section>

          <section className="mi-step" aria-labelledby="clr-e-2">
            <h2 id="clr-e-2" className="mi-step-title">
              <span className="mi-step-num" aria-hidden="true">2</span>
              Códigos de los coolers
            </h2>
            <CodigosInput id="clr-envio-codigos" codigos={codigos} onChange={setCodigos} />
          </section>

          <section className="mi-step" aria-labelledby="clr-e-3">
            <h2 id="clr-e-3" className="mi-step-title">
              <span className="mi-step-num" aria-hidden="true">3</span>
              Fotos del envío
            </h2>
            <p className="us-help">De 1 a {MAX_FOTOS} fotos de los coolers que salen. En el celular abre la cámara.</p>
            <ul className="clr-photos">
              {fotos.map((f, i) => (
                <li key={f.url} className="clr-photo">
                  <img src={f.url} alt={`Foto ${i + 1} del envío`} />
                  <button type="button" className="clr-photo-x" onClick={() => quitarFoto(i)} aria-label={`Quitar foto ${i + 1}`}>
                    Quitar
                  </button>
                </li>
              ))}
              {fotos.length < MAX_FOTOS && (
                <li>
                  <label className="clr-photo-add">
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      capture="environment"
                      multiple
                      onChange={(e) => {
                        agregarFotos(e.target.files)
                        e.target.value = ''
                      }}
                    />
                    <span>Agregar foto</span>
                    <span className="clr-photo-count">
                      {fotos.length} de {MAX_FOTOS}
                    </span>
                  </label>
                </li>
              )}
            </ul>
          </section>

          <section className="mi-step" aria-labelledby="clr-e-4">
            <h2 id="clr-e-4" className="mi-step-title">
              <span className="mi-step-num" aria-hidden="true">4</span>
              Fecha y nota
            </h2>
            <div className="mc-form mv-fields">
              <div className="loc-form-row mv-row-even">
                <label>
                  Fecha del envío
                  <input type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} required />
                  {fechaFutura && <span className="field-error">No puede ser una fecha futura.</span>}
                </label>
                <label>
                  Observación (opcional)
                  <input
                    type="text"
                    value={observacion}
                    onChange={(e) => setObservacion(e.target.value)}
                    placeholder="Pedido por correo del jefe de agencia"
                  />
                </label>
              </div>
            </div>
          </section>
        </div>

        <aside className="mv-summary" aria-live="polite" aria-labelledby="clr-e-sum">
          <h2 id="clr-e-sum" className="mp-preview-title">
            Envío a registrar
          </h2>
          <dl className="pf-facts dc-summary-facts">
            <div className="pf-fact-wide">
              <dt>Va a</dt>
              <dd>{agencia ? agencia.nombre : <span className="ct-muted">Elige la agencia</span>}</dd>
            </div>
            <div>
              <dt>Coolers</dt>
              <dd>{num(codigos.length)}</dd>
            </div>
            <div>
              <dt>Fotos</dt>
              <dd>
                {fotos.length} de {MAX_FOTOS}
              </dd>
            </div>
          </dl>
          {!listo && (
            <ul className="dc-missing">
              {faltas.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}
          <button type="submit" className="button mv-submit" disabled={!listo || guardando}>
            {guardando ? 'Subiendo fotos y registrando…' : 'Registrar envío'}
          </button>
        </aside>
      </form>

      <section className="clr-history" aria-labelledby="clr-e-hist">
        <h2 id="clr-e-hist" className="clr-section-title">
          Envíos registrados
        </h2>
        {loading ? (
          <p className="mp-state">Cargando…</p>
        ) : filtrados.length === 0 ? (
          <p className="mp-state mp-state-empty">
            {envios.length === 0 ? 'No hay envíos en estas fechas.' : `Ningún envío coincide con «${busqueda.trim()}».`}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="mp-table">
              <thead>
                <tr>
                  <th scope="col">Envío</th>
                  <th scope="col">Agencia</th>
                  <th scope="col" className="num-col">
                    Coolers
                  </th>
                  <th scope="col">Registró</th>
                  <th scope="col">
                    <span className="visually-hidden">Detalle</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((e) => {
                  const open = abierto === e.id_envio || (!!q && filtrados.length <= 5)
                  return (
                    <Fragment key={e.id_envio}>
                      <tr className={open ? 'is-selected' : undefined}>
                        <td>
                          <span className="mp-main">{e.codigo}</span>
                          <span className="mp-sub">{fechaCorta(e.fecha_envio)}</span>
                        </td>
                        <td>
                          <span className="mp-main">{e.agencia?.nombre ?? '—'}</span>
                          {e.observacion && <span className="mp-sub">{e.observacion}</span>}
                        </td>
                        <td className="num-col pk-strong">{num(e.total_coolers)}</td>
                        <td className="ct-muted">{e.usuario?.nombre_completo ?? '—'}</td>
                        <td className="ag-actions">
                          <button
                            type="button"
                            className="btn-detail"
                            aria-expanded={open}
                            onClick={() => setAbierto(abierto === e.id_envio ? null : e.id_envio)}
                          >
                            {open ? 'Ocultar' : 'Ver códigos y fotos'}
                          </button>
                        </td>
                      </tr>
                      {open && (
                        <tr className="dc-detail-row">
                          <td colSpan={5}>
                            <ul className="clr-photos is-static">
                              {e.fotos.map((f, i) => (
                                <li key={f.path} className="clr-photo">
                                  {f.url ? (
                                    <button type="button" className="clr-photo-open" onClick={() => setAmpliada(f.url)}>
                                      <img src={f.url} alt={`Foto ${i + 1} de ${e.codigo}`} loading="lazy" />
                                    </button>
                                  ) : (
                                    <span className="ct-muted">Foto no disponible</span>
                                  )}
                                </li>
                              ))}
                            </ul>
                            <ul className="clr-chips is-static">
                              {e.codigos.map((c) => (
                                <li key={c} className={`clr-chip${q && c.includes(q) ? ' is-match' : ''}`}>
                                  {c}
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {ampliada && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Foto del envío" onClick={() => setAmpliada(null)}>
          <div className="clr-photo-full">
            <img src={ampliada} alt="Foto del envío ampliada" />
            <button type="button" className="button secondary" onClick={() => setAmpliada(null)}>
              Cerrar
            </button>
          </div>
        </div>
      )}
    </>
  )
}
