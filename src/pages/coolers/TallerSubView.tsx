import { Fragment, useState, type FormEvent } from 'react'
import { coolerService, etiquetaTipo, TIPOS_AVANCE, type Avance, type TipoAvance } from '../../services/coolerService'
import { hoyLima } from '../../services/despachoConstruccionService'
import { CodigosInput } from './CodigosInput'

type Props = {
  avances: Avance[]
  loading: boolean
  busqueda: string
  onRegistrado: (mensaje: string) => Promise<void> | void
}

const num = (n: number) => n.toLocaleString('es-PE')
export const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

export function TallerSubView({ avances, loading, busqueda, onRegistrado }: Props) {
  const hoy = hoyLima()
  const [tipo, setTipo] = useState<TipoAvance>('PLACA_NUEVA')
  const [codigos, setCodigos] = useState<string[]>([])
  const [fecha, setFecha] = useState(hoy)
  const [observacion, setObservacion] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [abierto, setAbierto] = useState<number | null>(null)

  const fechaFutura = fecha > hoy
  const listo = codigos.length > 0 && !!fecha && !fechaFutura

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!listo) return
    setGuardando(true)
    setError(null)
    try {
      const r = await coolerService.registrarAvance({ tipo, codigos, fecha, observacion })
      setCodigos([])
      setObservacion('')
      await onRegistrado(
        `Registraste ${num(r.total)} ${r.total === 1 ? 'cooler' : 'coolers'} como «${etiquetaTipo(tipo).toLowerCase()}».`
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el avance.')
    } finally {
      setGuardando(false)
    }
  }

  const q = busqueda.trim().toUpperCase()
  const filtrados = q ? avances.filter((a) => a.codigos.some((c) => c.includes(q))) : avances

  return (
    <>
      <form className="mv-operate" onSubmit={onSubmit}>
        <div className="mv-steps">
          {error && (
            <p className="mi-alert is-danger" role="alert">
              {error}
            </p>
          )}

          <section className="mi-step" aria-labelledby="clr-t-1">
            <h2 id="clr-t-1" className="mi-step-title">
              <span className="mi-step-num" aria-hidden="true">1</span>
              ¿Qué se hizo?
            </h2>
            <div className="clr-tipos" role="radiogroup" aria-labelledby="clr-t-1">
              {TIPOS_AVANCE.map((t) => (
                <label key={t.id} className={`clr-tipo${tipo === t.id ? ' is-active' : ''}`}>
                  <input
                    type="radio"
                    name="clr-tipo"
                    value={t.id}
                    checked={tipo === t.id}
                    onChange={() => setTipo(t.id)}
                  />
                  <span className="clr-tipo-label">{t.label}</span>
                  <span className="clr-tipo-help">{t.ayuda}</span>
                </label>
              ))}
            </div>
          </section>

          <section className="mi-step" aria-labelledby="clr-t-2">
            <h2 id="clr-t-2" className="mi-step-title">
              <span className="mi-step-num" aria-hidden="true">2</span>
              Códigos de los coolers
            </h2>
            <CodigosInput id="clr-taller-codigos" codigos={codigos} onChange={setCodigos} />
          </section>

          <section className="mi-step" aria-labelledby="clr-t-3">
            <h2 id="clr-t-3" className="mi-step-title">
              <span className="mi-step-num" aria-hidden="true">3</span>
              Fecha y nota
            </h2>
            <div className="mc-form mv-fields">
              <div className="loc-form-row mv-row-even">
                <label>
                  Fecha del trabajo
                  <input type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} required />
                  {fechaFutura && <span className="field-error">No puede ser una fecha futura.</span>}
                </label>
                <label>
                  Observación (opcional)
                  <input
                    type="text"
                    value={observacion}
                    onChange={(e) => setObservacion(e.target.value)}
                    placeholder="Faltaba una pared lateral"
                  />
                </label>
              </div>
            </div>
          </section>
        </div>

        <aside className="mv-summary" aria-live="polite" aria-labelledby="clr-t-sum">
          <h2 id="clr-t-sum" className="mp-preview-title">
            Avance a registrar
          </h2>
          <dl className="pf-facts dc-summary-facts">
            <div className="pf-fact-wide">
              <dt>Trabajo</dt>
              <dd>{etiquetaTipo(tipo)}</dd>
            </div>
            <div>
              <dt>Coolers</dt>
              <dd>{num(codigos.length)}</dd>
            </div>
            <div>
              <dt>Fecha</dt>
              <dd>{fecha ? fechaCorta(fecha) : '—'}</dd>
            </div>
          </dl>
          <p className="us-help">Después vuelven a operaciones. Los códigos quedan anotados como texto.</p>
          {codigos.length === 0 && (
            <ul className="dc-missing">
              <li>Agrega al menos un código.</li>
            </ul>
          )}
          <button type="submit" className="button mv-submit" disabled={!listo || guardando}>
            {guardando ? 'Registrando…' : `Registrar ${num(codigos.length)} ${codigos.length === 1 ? 'cooler' : 'coolers'}`}
          </button>
        </aside>
      </form>

      <section className="clr-history" aria-labelledby="clr-t-hist">
        <h2 id="clr-t-hist" className="clr-section-title">
          Registros del taller
        </h2>
        {loading ? (
          <p className="mp-state">Cargando…</p>
        ) : filtrados.length === 0 ? (
          <p className="mp-state mp-state-empty">
            {avances.length === 0 ? 'No hay avances en estas fechas.' : `Ningún registro tiene el código «${busqueda.trim()}».`}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="mp-table">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Trabajo</th>
                  <th scope="col" className="num-col">
                    Coolers
                  </th>
                  <th scope="col">Registró</th>
                  <th scope="col">
                    <span className="visually-hidden">Códigos</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((a) => {
                  const open = abierto === a.id_avance || (!!q && filtrados.length <= 5)
                  return (
                    <Fragment key={a.id_avance}>
                      <tr className={open ? 'is-selected' : undefined}>
                        <td>{fechaCorta(a.fecha)}</td>
                        <td>
                          <span className="mp-main">{etiquetaTipo(a.tipo)}</span>
                          {a.observacion && <span className="mp-sub">{a.observacion}</span>}
                        </td>
                        <td className="num-col pk-strong">{num(a.total_coolers)}</td>
                        <td className="ct-muted">{a.usuario?.nombre_completo ?? '—'}</td>
                        <td className="ag-actions">
                          <button
                            type="button"
                            className="btn-detail"
                            aria-expanded={open}
                            onClick={() => setAbierto(abierto === a.id_avance ? null : a.id_avance)}
                          >
                            {open ? 'Ocultar códigos' : 'Ver códigos'}
                          </button>
                        </td>
                      </tr>
                      {open && (
                        <tr className="dc-detail-row">
                          <td colSpan={5}>
                            <ul className="clr-chips is-static">
                              {a.codigos.map((c) => (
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
    </>
  )
}
