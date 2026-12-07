import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { logCatalogChange } from '../../../lib/audit'
import {
  agenciaService,
  claveAgencia,
  limpiarTexto,
  TIPOS_OPERACION,
  type Agencia,
  type TipoOperacion
} from '../../../services/agenciaService'
import { AgencyImportModal } from '../AgencyImportModal'

type Props = {
  onError: (msg: string | null) => void
  onNotice: (msg: string) => void
}

type Filtro = 'activas' | 'inactivas' | 'todas'
/** '' = todos los tipos; 'SIN' = agencias sin tipo de operación */
type FiltroTipo = '' | 'SIN' | TipoOperacion

const PAGINA = 100
const n = (v: number) => v.toLocaleString('es-PE')

export function AgenciesSubView({ onError, onNotice }: Props) {
  const [agencias, setAgencias] = useState<Agencia[]>([])
  const [loading, setLoading] = useState(true)
  const [busqueda, setBusqueda] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('activas')
  const [filtroTipo, setFiltroTipo] = useState<FiltroTipo>('')
  const [limite, setLimite] = useState(PAGINA)
  const [importando, setImportando] = useState(false)

  const [editing, setEditing] = useState<Agencia | null>(null)
  const [nombre, setNombre] = useState('')
  const [direccion, setDireccion] = useState('')
  const [tipo, setTipo] = useState<TipoOperacion | ''>('')
  const [saving, setSaving] = useState(false)
  const [togglingId, setTogglingId] = useState<number | null>(null)

  async function cargar() {
    setLoading(true)
    try {
      setAgencias(await agenciaService.listar())
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudieron cargar las agencias.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void cargar()
  }, [])

  const nActivas = agencias.filter((a) => a.activo).length
  const nInactivas = agencias.length - nActivas

  const q = claveAgencia(busqueda)
  const filtradas = useMemo(
    () =>
      agencias.filter(
        (a) =>
          (filtro === 'todas' || (filtro === 'activas' ? a.activo : !a.activo)) &&
          (!filtroTipo || (filtroTipo === 'SIN' ? !a.tipo_operacion : a.tipo_operacion === filtroTipo)) &&
          (!q || claveAgencia(a.nombre).includes(q) || claveAgencia(a.direccion ?? '').includes(q))
      ),
    [agencias, filtro, filtroTipo, q]
  )

  // Aviso en vivo si el nombre ya lo usa otra agencia
  const duplicada = useMemo(() => {
    const clave = claveAgencia(nombre)
    if (!clave) return null
    return agencias.find((a) => claveAgencia(a.nombre) === clave && a.id_agencia !== editing?.id_agencia) ?? null
  }, [agencias, nombre, editing])

  function empezarEdicion(a: Agencia) {
    setEditing(a)
    setNombre(a.nombre)
    setDireccion(a.direccion ?? '')
    setTipo(a.tipo_operacion ?? '')
    onError(null)
  }

  function limpiarFormulario() {
    setEditing(null)
    setNombre('')
    setDireccion('')
    setTipo('')
  }

  async function guardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!limpiarTexto(nombre) || duplicada) return
    setSaving(true)
    onError(null)
    try {
      const guardada = await agenciaService.guardar({ nombre, direccion, tipo_operacion: tipo || null }, editing?.id_agencia)
      await logCatalogChange({
        tabla: 'agencia',
        operacion: editing ? 'UPDATE' : 'INSERT',
        id_registro: guardada.id_agencia,
        datos_anteriores: editing
          ? { nombre: editing.nombre, direccion: editing.direccion, tipo_operacion: editing.tipo_operacion }
          : null,
        datos_nuevos: { nombre: guardada.nombre, direccion: guardada.direccion, tipo_operacion: guardada.tipo_operacion }
      })
      onNotice(editing ? `Guardaste los cambios de ${guardada.nombre}.` : `Agregaste la agencia ${guardada.nombre}.`)
      limpiarFormulario()
      await cargar()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo guardar la agencia.')
    } finally {
      setSaving(false)
    }
  }

  async function cambiarActivo(a: Agencia) {
    setTogglingId(a.id_agencia)
    onError(null)
    try {
      await agenciaService.cambiarActivo(a.id_agencia, !a.activo)
      await logCatalogChange({
        tabla: 'agencia',
        operacion: 'UPDATE',
        id_registro: a.id_agencia,
        datos_anteriores: { activo: a.activo },
        datos_nuevos: { activo: !a.activo }
      })
      onNotice(a.activo ? `${a.nombre} ya no aparece al despachar.` : `${a.nombre} vuelve a aparecer al despachar.`)
      if (editing?.id_agencia === a.id_agencia) limpiarFormulario()
      await cargar()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cambiar el estado de la agencia.')
    } finally {
      setTogglingId(null)
    }
  }

  return (
    <section className="mc-view">
      <div className="mc-groups">
        <section className="mc-group" aria-labelledby="ag-title">
          <header className="mc-group-head ag-head">
            <div>
              <h2 id="ag-title" className="mc-group-title">
                Agencias
                <span className="tab-count">{agencias.length}</span>
              </h2>
              <p className="mc-group-sub">
                Destinos de los despachos de construcción. Una agencia desactivada deja de aparecer al despachar, pero
                conserva su historial.
              </p>
            </div>
            <button type="button" className="button secondary" onClick={() => setImportando(true)}>
              Subir Excel
            </button>
          </header>

          <div className="mp-toolbar ag-toolbar">
            <input
              type="search"
              className="mp-search"
              placeholder="Buscar por nombre o dirección"
              aria-label="Buscar agencia"
              value={busqueda}
              onChange={(e) => {
                setBusqueda(e.target.value)
                setLimite(PAGINA)
              }}
            />
            <div className="mp-segmented" role="group" aria-label="Estado">
              {(
                [
                  ['activas', 'Activas', nActivas],
                  ['inactivas', 'Inactivas', nInactivas],
                  ['todas', 'Todas', agencias.length]
                ] as const
              ).map(([id, label, total]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filtro === id}
                  onClick={() => {
                    setFiltro(id)
                    setLimite(PAGINA)
                  }}
                >
                  {label} <span>{n(total)}</span>
                </button>
              ))}
            </div>
            <select
              className="mp-select"
              aria-label="Tipo de operación"
              value={filtroTipo}
              onChange={(e) => {
                setFiltroTipo(e.target.value as FiltroTipo)
                setLimite(PAGINA)
              }}
            >
              <option value="">Todos los tipos</option>
              {TIPOS_OPERACION.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
              <option value="SIN">Sin tipo</option>
            </select>
          </div>

          {loading ? (
            <p className="mp-state">Cargando agencias…</p>
          ) : agencias.length === 0 ? (
            <div className="mp-state mp-state-empty">
              <p>Aún no hay agencias. Sube tu Excel con el nombre y la dirección de cada una, o agrégalas con el formulario.</p>
              <button type="button" className="button secondary" onClick={() => setImportando(true)}>
                Subir Excel
              </button>
            </div>
          ) : filtradas.length === 0 ? (
            <p className="mp-state mp-state-empty">
              {q ? `Ninguna agencia coincide con «${busqueda.trim()}».` : 'No hay agencias en este estado.'}
            </p>
          ) : (
            <>
              <div className="table-wrap">
                <table className="mp-table">
                  <thead>
                    <tr>
                      <th scope="col">Agencia</th>
                      <th scope="col">Tipo de operación</th>
                      <th scope="col">Dirección</th>
                      <th scope="col">
                        <span className="visually-hidden">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtradas.slice(0, limite).map((a) => (
                      <tr key={a.id_agencia} className={editing?.id_agencia === a.id_agencia ? 'is-selected' : undefined}>
                        <td>
                          <span className="mp-main">{a.nombre}</span>
                          {!a.activo && <span className="mc-tag">Inactiva</span>}
                        </td>
                        <td className={a.tipo_operacion ? undefined : 'ct-muted'}>{a.tipo_operacion ?? 'Sin tipo'}</td>
                        <td className={a.direccion ? undefined : 'ct-muted'}>{a.direccion || 'Sin dirección'}</td>
                        <td className="ag-actions">
                          <button type="button" className="btn-detail" onClick={() => empezarEdicion(a)}>
                            Editar
                          </button>
                          <button
                            type="button"
                            className="btn-detail"
                            disabled={togglingId === a.id_agencia}
                            onClick={() => void cambiarActivo(a)}
                          >
                            {a.activo ? 'Desactivar' : 'Activar'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filtradas.length > limite && (
                <div className="ag-more">
                  <span className="us-help">
                    Se muestran {n(limite)} de {n(filtradas.length)}.
                  </span>
                  <button type="button" className="button secondary button-sm" onClick={() => setLimite((l) => l + PAGINA)}>
                    Mostrar {n(Math.min(PAGINA, filtradas.length - limite))} más
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <aside className="mc-form-panel" aria-labelledby="ag-form-title">
        <h2 id="ag-form-title" className="mc-form-title">
          {editing ? `Editar ${editing.nombre}` : 'Nueva agencia'}
        </h2>
        <form className="mc-form" onSubmit={guardar}>
          <label>
            Nombre
            <input
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej. Agencia Huancayo Centro"
              aria-invalid={Boolean(duplicada)}
              required
            />
            {duplicada && <span className="field-error">Ya existe «{duplicada.nombre}».</span>}
          </label>
          <label>
            Dirección
            <input
              value={direccion}
              onChange={(e) => setDireccion(e.target.value)}
              placeholder="Ej. Av. Ferrocarril 1035, Huancayo"
            />
            <span className="ms-field-help">Se muestra al elegir la agencia en un despacho.</span>
          </label>
          <label>
            Tipo de operación
            <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoOperacion | '')}>
              <option value="">Sin tipo</option>
              {TIPOS_OPERACION.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <div className="mc-form-actions">
            <button className="button" type="submit" disabled={saving || !limpiarTexto(nombre) || Boolean(duplicada)}>
              {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Agregar agencia'}
            </button>
            {editing && (
              <button className="button secondary" type="button" onClick={limpiarFormulario} disabled={saving}>
                Cancelar
              </button>
            )}
          </div>
        </form>
      </aside>

      {importando && (
        <AgencyImportModal
          existentes={agencias}
          onClose={() => setImportando(false)}
          onImported={async (r) => {
            setImportando(false)
            await logCatalogChange({ tabla: 'agencia', operacion: 'INSERT', id_registro: 'importacion-excel', datos_nuevos: r })
            const partes = [
              r.nuevas ? `agregaste ${n(r.nuevas)} ${r.nuevas === 1 ? 'agencia' : 'agencias'}` : null,
              r.actualizadas ? `actualizaste ${n(r.actualizadas)}` : null
            ].filter(Boolean)
            onNotice(partes.length ? `Excel cargado: ${partes.join(' y ')}.` : 'Excel cargado sin cambios.')
            await cargar()
          }}
        />
      )}
    </section>
  )
}
