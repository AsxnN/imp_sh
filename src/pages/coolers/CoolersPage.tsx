import { useEffect, useMemo, useState } from 'react'
import { agenciaService, type Agencia } from '../../services/agenciaService'
import { coolerService, type Avance, type Envio } from '../../services/coolerService'
import { hoyLima } from '../../services/despachoConstruccionService'
import { descargarCoolersExcel } from './coolersExcel'
import { EnviosSubView } from './EnviosSubView'
import { TallerSubView } from './TallerSubView'

type Tab = 'taller' | 'envios'

const num = (n: number) => n.toLocaleString('es-PE')
const inicioDeMes = (hoy: string) => `${hoy.slice(0, 8)}01`
const suma = (xs: { total_coolers: number }[]) => xs.reduce((a, x) => a + x.total_coolers, 0)

export function CoolersPage({ onGoToAgencies }: { onGoToAgencies?: () => void }) {
  const hoy = hoyLima()
  const [tab, setTab] = useState<Tab>('taller')
  const [agencias, setAgencias] = useState<Agencia[]>([])
  const [avances, setAvances] = useState<Avance[]>([])
  const [envios, setEnvios] = useState<Envio[]>([])
  const [rango, setRango] = useState({ desde: inicioDeMes(hoy), hasta: hoy })
  const [busqueda, setBusqueda] = useState('')
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => {
    agenciaService
      .listar()
      .then(setAgencias)
      .catch((e: Error) => setError(e.message))
  }, [])

  async function cargar(desde: string, hasta: string) {
    setCargando(true)
    try {
      const [a, e] = await Promise.all([coolerService.avances(desde, hasta), coolerService.envios(desde, hasta)])
      setAvances(a)
      setEnvios(e)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar los registros de coolers.')
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    void cargar(rango.desde, rango.hasta)
  }, [rango])

  async function alRegistrar(mensaje: string) {
    setError(null)
    setAviso(mensaje)
    await cargar(rango.desde, rango.hasta)
  }

  const kpis = useMemo(() => {
    const deHoy = avances.filter((a) => a.fecha === hoy)
    return {
      avanzados: suma(avances),
      avanzadosHoy: suma(deHoy),
      nuevas: suma(avances.filter((a) => a.tipo === 'PLACA_NUEVA')),
      existentes: suma(avances.filter((a) => a.tipo === 'PLACA_EXISTENTE')),
      reparados: suma(avances.filter((a) => a.tipo === 'REPARACION')),
      enviados: suma(envios),
      agencias: new Set(envios.map((e) => e.agencia?.id_agencia)).size
    }
  }, [avances, envios, hoy])

  const esMes = rango.desde === inicioDeMes(hoy) && rango.hasta === hoy
  const periodo = esMes
    ? new Intl.DateTimeFormat('es-PE', { month: 'long', timeZone: 'America/Lima' }).format(new Date()).toLowerCase()
    : 'el rango elegido'

  return (
    <section className="clr-page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Coolers</h1>
          <p className="page-lead">
            Anota el avance del taller (placas remachadas, coolers con código y reparaciones) y los envíos de coolers a las
            agencias. Los códigos se guardan como texto.
          </p>
        </div>
      </header>

      {error && (
        <div className="notice-bar is-danger" role="alert">
          <span>{error}</span>
          <button type="button" className="notice-bar-close" onClick={() => setError(null)}>
            Cerrar
          </button>
        </div>
      )}
      {aviso && (
        <div className="notice-bar is-success" role="status">
          <span>{aviso}</span>
          <button type="button" className="notice-bar-close" onClick={() => setAviso(null)}>
            Cerrar
          </button>
        </div>
      )}

      <dl className="kpi-strip is-5" aria-label={`Resumen de ${periodo}`}>
        <div className="kpi">
          <dt className="kpi-label">Coolers avanzados</dt>
          <dd className="kpi-value">{num(kpis.avanzados)}</dd>
          <dd className="kpi-context">
            En {periodo}, {num(kpis.avanzadosHoy)} hoy
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Placas nuevas</dt>
          <dd className="kpi-value">{num(kpis.nuevas)}</dd>
          <dd className="kpi-context">Remachadas en {periodo}</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Ya tenían código</dt>
          <dd className="kpi-value">{num(kpis.existentes)}</dd>
          <dd className="kpi-context">Anotados en {periodo}</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Reparados</dt>
          <dd className="kpi-value">{num(kpis.reparados)}</dd>
          <dd className="kpi-context">Devueltos a operaciones</dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Enviados a agencias</dt>
          <dd className="kpi-value">{num(kpis.enviados)}</dd>
          <dd className="kpi-context">
            A {num(kpis.agencias)} {kpis.agencias === 1 ? 'agencia' : 'agencias'}
          </dd>
        </div>
      </dl>

      <nav className="module-tabs" aria-label="Secciones de coolers">
        {(
          [
            ['taller', 'Avance del taller', avances.length],
            ['envios', 'Envíos a agencias', envios.length]
          ] as const
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            className={tab === id ? 'active' : ''}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
          >
            {label}
            <span className="tab-count">{count}</span>
          </button>
        ))}
      </nav>

      <div className="mp-toolbar clr-toolbar">
        <input
          type="search"
          className="mp-search"
          placeholder="Buscar un código en los registros, por ejemplo 000123"
          aria-label="Buscar código de cooler"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
        <label className="dc-range">
          Desde
          <input
            type="date"
            className="mp-select"
            value={rango.desde}
            max={rango.hasta}
            onChange={(e) => e.target.value && setRango((r) => ({ ...r, desde: e.target.value }))}
          />
        </label>
        <label className="dc-range">
          Hasta
          <input
            type="date"
            className="mp-select"
            value={rango.hasta}
            min={rango.desde}
            max={hoy}
            onChange={(e) => e.target.value && setRango((r) => ({ ...r, hasta: e.target.value }))}
          />
        </label>
        <button
          type="button"
          className="button secondary"
          onClick={() => descargarCoolersExcel(avances, envios, rango.desde, rango.hasta)}
          disabled={cargando || (avances.length === 0 && envios.length === 0)}
          title={
            avances.length === 0 && envios.length === 0
              ? 'No hay registros en estas fechas'
              : 'Resumen, avance del taller y envíos, una fila por código'
          }
        >
          Descargar Excel
        </button>
      </div>

      {/* Las dos pestañas quedan montadas: cambiar de pestaña no borra lo que se está llenando */}
      <div hidden={tab !== 'taller'}>
        <TallerSubView avances={avances} loading={cargando} busqueda={busqueda} onRegistrado={alRegistrar} />
      </div>
      <div hidden={tab !== 'envios'}>
        <EnviosSubView
          agencias={agencias}
          envios={envios}
          loading={cargando}
          busqueda={busqueda}
          onRegistrado={alRegistrar}
          onGoToAgencies={onGoToAgencies}
        />
      </div>
    </section>
  )
}
