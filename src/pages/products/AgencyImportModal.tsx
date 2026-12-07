import { useMemo, useState, type DragEvent } from 'react'
import { useEscape } from '../../lib/useEscape'
import { agenciaService, type Agencia, type ResultadoImportacion } from '../../services/agenciaService'
import { EXTENSIONES_AGENCIAS, leerHojaAgencias, revisarFilas, type EstadoFila, type HojaLeida } from './agenciasExcel'

type Props = {
  existentes: Agencia[]
  onClose: () => void
  onImported: (r: ResultadoImportacion) => void
}

type Filtro = 'cambios' | 'igual' | 'omitidas'

const ESTADO: Record<EstadoFila, { label: string; tono: string }> = {
  nueva: { label: 'Nueva', tono: 'is-success' },
  actualiza: { label: 'Se actualiza', tono: 'is-brand' },
  reactiva: { label: 'Se vuelve a activar', tono: 'is-warning' },
  igual: { label: 'Sin cambios', tono: '' },
  repetida: { label: 'Repetida en el archivo', tono: 'is-warning' },
  vacia: { label: 'Sin nombre', tono: 'is-danger' }
}

const GRUPO: Record<EstadoFila, Filtro> = {
  nueva: 'cambios',
  actualiza: 'cambios',
  reactiva: 'cambios',
  igual: 'igual',
  repetida: 'omitidas',
  vacia: 'omitidas'
}

const LIMITE = 200
const n = (v: number) => v.toLocaleString('es-PE')

export function AgencyImportModal({ existentes, onClose, onImported }: Props) {
  const [archivo, setArchivo] = useState<File | null>(null)
  const [hoja, setHoja] = useState<HojaLeida | null>(null)
  const [colNombre, setColNombre] = useState(0)
  const [colDireccion, setColDireccion] = useState<number | null>(null)
  const [colTipo, setColTipo] = useState<number | null>(null)
  const [leyendo, setLeyendo] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [arrastrando, setArrastrando] = useState(false)
  const [filtro, setFiltro] = useState<Filtro>('cambios')

  const ocupado = leyendo || guardando
  useEscape(() => !ocupado && onClose())

  const revisadas = useMemo(
    () => (hoja ? revisarFilas(hoja, colNombre, colDireccion, colTipo, existentes) : []),
    [hoja, colNombre, colDireccion, colTipo, existentes]
  )

  const cuenta = useMemo(() => {
    const c: Record<EstadoFila, number> = { nueva: 0, actualiza: 0, reactiva: 0, igual: 0, repetida: 0, vacia: 0 }
    for (const r of revisadas) c[r.estado] += 1
    return c
  }, [revisadas])

  const aCargar = revisadas.filter((r) => GRUPO[r.estado] === 'cambios')
  const visibles = revisadas.filter((r) => GRUPO[r.estado] === filtro)
  const nOmitidas = cuenta.repetida + cuenta.vacia

  async function leer(f: File) {
    if (!EXTENSIONES_AGENCIAS.some((ext) => f.name.toLowerCase().endsWith(ext))) {
      setError('El archivo debe ser .xlsx, .xls o .csv.')
      return
    }
    setArchivo(f)
    setHoja(null)
    setError(null)
    setLeyendo(true)
    try {
      const h = await leerHojaAgencias(f)
      setHoja(h)
      setColNombre(h.colNombre)
      setColDireccion(h.colDireccion)
      setColTipo(h.colTipo)
      setFiltro('cambios')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo leer el archivo.')
    } finally {
      setLeyendo(false)
    }
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault()
    setArrastrando(false)
    const f = e.dataTransfer.files?.[0]
    if (f && !ocupado) void leer(f)
  }

  async function cargar() {
    if (aCargar.length === 0) return
    setGuardando(true)
    setError(null)
    try {
      const r = await agenciaService.importar(aCargar.map((a) => ({ nombre: a.nombre, direccion: a.direccion || null, tipo_operacion: a.tipo })))
      onImported(r)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las agencias.')
      setGuardando(false)
    }
  }

  const columnas = hoja?.encabezados ?? []

  return (
    <div className="modal-overlay" onClick={() => !ocupado && onClose()}>
      <div
        className="modal-window pf-window loc-modal xi-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ag-import-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="ag-import-title" className="pf-title">
              Subir agencias desde Excel
            </h2>
            <p className="loc-modal-sub">
              Agrega las agencias nuevas y actualiza la dirección y el tipo de operación de las que ya existen. Ninguna se duplica.
            </p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose} disabled={ocupado}>
            Cerrar
          </button>
        </header>

        <div className="pf-section xi-body">
          {error && (
            <p className="mi-alert is-danger" role="alert">
              {error}
            </p>
          )}

          <label
            className={`xi-drop${arrastrando ? ' is-over' : ''}${leyendo ? ' is-busy' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setArrastrando(true)
            }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={onDrop}
          >
            <input
              type="file"
              accept={EXTENSIONES_AGENCIAS.join(',')}
              className="visually-hidden"
              disabled={ocupado}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void leer(f)
              }}
            />
            <span className="xi-drop-title">
              {leyendo ? 'Leyendo el archivo…' : archivo ? archivo.name : 'Elige el archivo o arrástralo aquí'}
            </span>
            <span className="us-help">
              {hoja
                ? `Hoja «${hoja.hoja}», ${n(hoja.filas.length)} filas. Elige otro archivo para cambiarlo.`
                : 'Excel (.xlsx, .xls) o .csv con una fila de encabezado: nombre de la agencia, dirección y tipo de operación.'}
            </span>
          </label>

          {hoja && (
            <>
              <div className="ct-row">
                <label>
                  Columna con el nombre
                  <select className="mp-select" value={colNombre} onChange={(e) => setColNombre(Number(e.target.value))}>
                    {columnas.map((c, i) => (
                      <option key={i} value={i}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Columna con la dirección
                  <select
                    className="mp-select"
                    value={colDireccion ?? ''}
                    onChange={(e) => setColDireccion(e.target.value === '' ? null : Number(e.target.value))}
                  >
                    <option value="">El archivo no trae dirección</option>
                    {columnas.map((c, i) => (
                      <option key={i} value={i} disabled={i === colNombre}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Columna con el tipo de operación
                  <select
                    className="mp-select"
                    value={colTipo ?? ''}
                    onChange={(e) => setColTipo(e.target.value === '' ? null : Number(e.target.value))}
                  >
                    <option value="">El archivo no trae tipo</option>
                    {columnas.map((c, i) => (
                      <option key={i} value={i} disabled={i === colNombre || i === colDireccion}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <dl className="kpi-strip" aria-label="Resultado de la lectura">
                <div className="kpi">
                  <dt className="kpi-label">Nuevas</dt>
                  <dd className="kpi-value">{n(cuenta.nueva)}</dd>
                  <dd className="kpi-context">Se agregan a la lista</dd>
                </div>
                <div className="kpi">
                  <dt className="kpi-label">Se actualizan</dt>
                  <dd className="kpi-value">{n(cuenta.actualiza + cuenta.reactiva)}</dd>
                  <dd className="kpi-context">
                    {cuenta.reactiva > 0 ? `${n(cuenta.reactiva)} vuelven a estar activas` : 'Cambia su dirección o su tipo'}
                  </dd>
                </div>
                <div className="kpi">
                  <dt className="kpi-label">Sin cambios</dt>
                  <dd className="kpi-value">{n(cuenta.igual)}</dd>
                  <dd className="kpi-context">Ya están igual</dd>
                </div>
                <div className="kpi">
                  <dt className="kpi-label">Se omiten</dt>
                  <dd className={`kpi-value${nOmitidas > 0 ? ' ct-warn' : ''}`}>{n(nOmitidas)}</dd>
                  <dd className="kpi-context">
                    {nOmitidas > 0
                      ? [
                          cuenta.vacia ? `${n(cuenta.vacia)} sin nombre` : null,
                          cuenta.repetida ? `${n(cuenta.repetida)} ${cuenta.repetida === 1 ? 'repetida' : 'repetidas'}` : null
                        ]
                          .filter(Boolean)
                          .join(', ')
                      : 'Ninguna'}
                  </dd>
                </div>
              </dl>

              {colDireccion === null && (
                <p className="mi-alert is-warning">
                  Sin columna de dirección se cargan solo los nombres; las direcciones guardadas no se borran.
                </p>
              )}
              {colTipo !== null && (
                <p className="us-help">
                  Se reconocen los tipos Sucursales, CO, Agencia de Paso y Transbordo. Una celda vacía o con otro valor no
                  cambia el tipo guardado.
                </p>
              )}

              <div className="mp-toolbar">
                <div className="mp-segmented" role="group" aria-label="Filas del archivo">
                  <button type="button" aria-pressed={filtro === 'cambios'} onClick={() => setFiltro('cambios')}>
                    Se cargan <span>{n(aCargar.length)}</span>
                  </button>
                  <button type="button" aria-pressed={filtro === 'igual'} onClick={() => setFiltro('igual')}>
                    Sin cambios <span>{n(cuenta.igual)}</span>
                  </button>
                  <button type="button" aria-pressed={filtro === 'omitidas'} onClick={() => setFiltro('omitidas')}>
                    Se omiten <span>{n(nOmitidas)}</span>
                  </button>
                </div>
              </div>

              {visibles.length === 0 ? (
                <p className="mp-state mp-state-empty">
                  {filtro === 'cambios'
                    ? 'El archivo no trae agencias nuevas ni direcciones distintas.'
                    : filtro === 'igual'
                      ? 'Ninguna fila queda igual.'
                      : 'No se omite ninguna fila.'}
                </p>
              ) : (
                <div className="table-wrap xi-table">
                  <table className="mp-table">
                    <thead>
                      <tr>
                        <th scope="col" className="num-col">
                          Fila
                        </th>
                        <th scope="col">Agencia</th>
                        <th scope="col">Dirección</th>
                        <th scope="col">Tipo de operación</th>
                        <th scope="col">Qué pasa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibles.slice(0, LIMITE).map((r) => (
                        <tr key={r.fila}>
                          <td className="num-col ct-muted">{r.fila}</td>
                          <td>{r.nombre || <span className="ct-muted">Vacío</span>}</td>
                          <td>
                            {r.direccion || <span className="ct-muted">Sin dirección</span>}
                            {r.estado === 'actualiza' && r.direccion !== '' && r.direccion !== (r.direccionAnterior ?? '') && (
                              <span className="ag-before">Antes: {r.direccionAnterior || 'sin dirección'}</span>
                            )}
                          </td>
                          <td>
                            {r.tipo ?? <span className="ct-muted">Sin tipo</span>}
                            {r.tipoAnterior !== undefined && (
                              <span className="ag-before">Antes: {r.tipoAnterior ?? 'sin tipo'}</span>
                            )}
                          </td>
                          <td>
                            <span className={`pf-level ${ESTADO[r.estado].tono}`}>{ESTADO[r.estado].label}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {visibles.length > LIMITE && (
                    <p className="us-help ag-more">
                      Se muestran {LIMITE} de {n(visibles.length)} filas; al cargar se incluyen todas.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          <div className="mc-form-actions xi-actions">
            <span className="us-help">
              {hoja ? 'Las filas sin cambios y las omitidas no se envían.' : 'Elige un archivo para ver qué se va a cargar.'}
            </span>
            <span className="fx-spacer" />
            <button type="button" className="button secondary" onClick={onClose} disabled={ocupado}>
              Cancelar
            </button>
            <button type="button" className="button" onClick={() => void cargar()} disabled={ocupado || aCargar.length === 0}>
              {guardando
                ? 'Cargando…'
                : hoja && aCargar.length === 0
                  ? 'No hay cambios que cargar'
                  : `Cargar ${aCargar.length ? n(aCargar.length) + ' ' : ''}${aCargar.length === 1 ? 'agencia' : 'agencias'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
