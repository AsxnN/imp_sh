import { useCallback, useEffect, useMemo, useState } from 'react'
import { containerService } from '../services/containerService'
import type { ContainerRecord, NewContainerPayload } from '../types/containers'
import { NewContainerModal } from './containers/NewContainerModal'
import { ContainerDetailView } from './containers/ContainerDetailView'
import {
  ESTADO_CONTENEDOR,
  duracion,
  enPatio,
  fechaCorta,
  horaCorta,
  horasDecimales
} from './containers/formato'

interface Props {
  onBack: () => void
  onOpenReceptions?: (containerId?: number) => void
}

type Pestana = 'patio' | 'historial'

const ESTADO = ESTADO_CONTENEDOR
const conFotos = (c: ContainerRecord): ContainerRecord => ({ ...c, fotos: Array.isArray(c.fotos) ? c.fotos : [] })
const fecha = fechaCorta
const hora = horaCorta

export function ContainersPage({ onOpenReceptions }: Props) {
  const [containers, setContainers] = useState<ContainerRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [pestana, setPestana] = useState<Pestana>('patio')
  const [busqueda, setBusqueda] = useState('')
  const [nuevoAbierto, setNuevoAbierto] = useState(false)
  const [seleccionado, setSeleccionado] = useState<ContainerRecord | null>(null)
  const [ahora, setAhora] = useState(() => Date.now())

  const cargar = useCallback(async () => {
    setLoading(true)
    try {
      setContainers(await containerService.getContainers('ALL'))
      setErrorMsg(null)
    } catch (err) {
      setErrorMsg(`No se pudieron cargar los contenedores. ${err instanceof Error ? err.message : ''}`.trim())
    } finally {
      setLoading(false)
      setAhora(Date.now())
    }
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  // El tiempo en patio avanza solo, minuto a minuto
  useEffect(() => {
    const id = window.setInterval(() => setAhora(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  const patio = useMemo(() => containers.filter(enPatio), [containers])
  const historial = useMemo(() => containers.filter((c) => !enPatio(c)), [containers])

  const filtrados = useMemo(() => {
    const base = pestana === 'patio' ? patio : historial
    const q = busqueda.trim().toLowerCase()
    if (!q) return base
    return base.filter((c) =>
      [c.numero_contenedor, c.placa_camion, c.empresa_transporte, c.nombre_cuadrilla, c.nombre_conductor]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    )
  }, [pestana, patio, historial, busqueda])

  const enDescarga = patio.filter((c) => c.estado === 'EN_DESCARGA').length
  const cuadrillas = patio.filter(
    (c) => c.tipo_personal === 'CUADRILLA_EXTERNA' && c.hora_llegada_cuadrilla && !c.hora_salida_cuadrilla
  ).length
  const masAntiguo = useMemo(
    () =>
      patio.reduce<ContainerRecord | null>(
        (a, c) =>
          !a || new Date(c.hora_llegada_contenedor).getTime() < new Date(a.hora_llegada_contenedor).getTime() ? c : a,
        null
      ),
    [patio]
  )

  const abrirNuevo = () => setNuevoAbierto(true)

  const handleCreate = async (payload: NewContainerPayload) => {
    const res = await containerService.createContainer(payload)
    if (!res.success) return { success: false, error: res.error }
    setNuevoAbierto(false)
    setPestana('patio')
    setSuccessMsg(`Registraste la llegada del contenedor ${payload.numero_contenedor} (placa ${payload.placa_camion}).`)
    void cargar()
    return { success: true }
  }

  if (seleccionado) {
    return (
      <ContainerDetailView
        container={seleccionado}
        onBack={() => {
          setSeleccionado(null)
          void cargar()
        }}
        onUpdated={async () => {
          const list = await containerService.getContainers('ALL')
          setContainers(list)
          const updated = list.find((c) => c.id_contenedor === seleccionado.id_contenedor)
          if (updated) setSeleccionado(conFotos(updated))
        }}
        onOpenReceptions={(id) => {
          setSeleccionado(null)
          onOpenReceptions?.(id)
        }}
      />
    )
  }

  return (
    <section className="mo-page ct-page" aria-labelledby="ct-title">
      <header className="page-head">
        <div>
          <h1 id="ct-title" className="page-title">
            Contenedores
          </h1>
          <p className="page-lead">Llegadas de garita, tiempo en patio, cuadrillas y fotos de cada contenedor.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="button" onClick={abrirNuevo}>
            Registrar llegada
          </button>
        </div>
      </header>

      {successMsg && (
        <div className="notice-bar is-success" role="status">
          <span>{successMsg}</span>
          <button type="button" className="notice-bar-close" onClick={() => setSuccessMsg(null)} aria-label="Cerrar aviso">
            ×
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="notice-bar is-danger" role="alert">
          <span>{errorMsg}</span>
          <button type="button" className="notice-bar-close" onClick={() => void cargar()}>
            Reintentar
          </button>
        </div>
      )}

      <dl className="kpi-strip" aria-label="Resumen del patio">
        <div className="kpi">
          <dt className="kpi-label">En patio</dt>
          <dd className="kpi-value">{patio.length}</dd>
          <dd className="kpi-context">
            {patio.length === 0 ? 'Patio libre' : enDescarga > 0 ? `${enDescarga} en descarga` : 'Ninguno descargando'}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Cuadrillas trabajando</dt>
          <dd className={`kpi-value${cuadrillas > 0 ? ' ct-warn' : ''}`}>{cuadrillas}</dd>
          <dd className="kpi-context">{cuadrillas > 0 ? 'Con horas corriendo para liquidar' : 'Sin horas por liquidar'}</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Más tiempo en patio</dt>
          <dd className="kpi-value">{masAntiguo ? duracion(masAntiguo.hora_llegada_contenedor, ahora) : '—'}</dd>
          <dd className="kpi-context">
            {masAntiguo ? `${masAntiguo.numero_contenedor}, llegó el ${fecha(masAntiguo.hora_llegada_contenedor)}` : 'No hay contenedores esperando'}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Despachados</dt>
          <dd className="kpi-value">{historial.length}</dd>
          <dd className="kpi-context">Con salida registrada</dd>
        </div>
      </dl>

      <div className="mp-toolbar">
        <div className="mp-segmented" role="group" aria-label="Contenedores a mostrar">
          <button type="button" aria-pressed={pestana === 'patio'} onClick={() => setPestana('patio')}>
            En patio <span>{patio.length}</span>
          </button>
          <button type="button" aria-pressed={pestana === 'historial'} onClick={() => setPestana('historial')}>
            Historial <span>{historial.length}</span>
          </button>
        </div>
        <input
          type="search"
          className="mp-search"
          placeholder="Buscar contenedor, placa, empresa o cuadrilla"
          aria-label="Buscar contenedor, placa, empresa o cuadrilla"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
      </div>

      {loading && containers.length === 0 ? (
        <p className="mp-state">Cargando contenedores…</p>
      ) : filtrados.length === 0 ? (
        <div className="mp-state mp-state-empty">
          {busqueda.trim() ? (
            <p>Ningún contenedor coincide con «{busqueda.trim()}».</p>
          ) : pestana === 'patio' ? (
            <>
              <p>No hay contenedores en patio. Cuando llegue un camión, registra su llegada desde garita.</p>
              <button type="button" className="button secondary" onClick={abrirNuevo}>
                Registrar llegada
              </button>
            </>
          ) : (
            <p>Todavía no hay contenedores despachados.</p>
          )}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="mp-table ct-table">
            <thead>
              <tr>
                <th scope="col">Contenedor</th>
                <th scope="col">Transporte</th>
                <th scope="col">Llegada</th>
                <th scope="col">{pestana === 'patio' ? 'Tiempo en patio' : 'Salida'}</th>
                <th scope="col">Personal</th>
                <th scope="col" className="num-col">
                  Fotos
                </th>
                <th scope="col">Estado</th>
                <th scope="col">
                  <span className="visually-hidden">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map((c) => {
                const estado = ESTADO[c.estado] ?? ESTADO.EN_PATIO
                const nFotos = (c.fotos || []).length
                const horasCuadrilla = horasDecimales(c.hora_llegada_cuadrilla, c.hora_salida_cuadrilla)
                return (
                  <tr key={c.id_contenedor}>
                    <td>
                      <button type="button" className="mp-name-link" onClick={() => setSeleccionado(conFotos(c))}>
                        {c.numero_contenedor}
                      </button>
                      <span className="mp-sub">Placa {c.placa_camion}</span>
                    </td>
                    <td>
                      <div className="ct-cell">{c.empresa_transporte || 'Sin empresa'}</div>
                      {c.nombre_conductor && <span className="mp-sub">{c.nombre_conductor}</span>}
                    </td>
                    <td>
                      <div className="ct-cell">{fecha(c.hora_llegada_contenedor)}</div>
                      <span className="mp-sub">{hora(c.hora_llegada_contenedor)}</span>
                    </td>
                    <td>
                      {pestana === 'patio' ? (
                        <div className="ct-cell ct-strong">{duracion(c.hora_llegada_contenedor, ahora)}</div>
                      ) : c.hora_salida_contenedor ? (
                        <>
                          <div className="ct-cell">
                            {fecha(c.hora_salida_contenedor)}, {hora(c.hora_salida_contenedor)}
                          </div>
                          <span className="mp-sub">
                            Estuvo {duracion(c.hora_llegada_contenedor, new Date(c.hora_salida_contenedor).getTime())}
                          </span>
                        </>
                      ) : (
                        <span className="mp-sub">Sin hora de salida</span>
                      )}
                    </td>
                    <td>
                      {c.tipo_personal === 'PROPIO' ? (
                        <div className="ct-cell">Personal propio</div>
                      ) : (
                        <>
                          <div className="ct-cell">
                            Cuadrilla de {c.num_estibadores || 0} {c.num_estibadores === 1 ? 'persona' : 'personas'}
                          </div>
                          <span className="mp-sub">
                            {horasCuadrilla
                              ? `${horasCuadrilla} h a liquidar`
                              : c.hora_llegada_cuadrilla
                                ? 'Trabajando'
                                : c.nombre_cuadrilla || 'Sin llegada registrada'}
                          </span>
                        </>
                      )}
                    </td>
                    <td className={`num-col${nFotos === 0 ? ' ct-muted' : ''}`}>{nFotos}</td>
                    <td>
                      <span className={`pf-level ${estado.tono}`}>{estado.label}</span>
                    </td>
                    <td>
                      <div className="pk-actions">
                        <button type="button" className="btn-detail" onClick={() => setSeleccionado(conFotos(c))}>
                          Ver ficha
                        </button>
                        {enPatio(c) && onOpenReceptions && (
                          <button type="button" className="btn-detail" onClick={() => onOpenReceptions(c.id_contenedor)}>
                            Recibir mercadería
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {nuevoAbierto && (
        <NewContainerModal
          enPatio={patio.map((c) => c.numero_contenedor)}
          onClose={() => setNuevoAbierto(false)}
          onSave={handleCreate}
        />
      )}
    </section>
  )
}
