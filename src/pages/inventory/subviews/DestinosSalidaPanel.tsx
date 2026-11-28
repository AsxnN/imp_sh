import { useEffect, useState, type FormEvent } from 'react'
import { destinoSalidaService, type DestinoSalida } from '../../../services/destinoSalidaService'

type Props = {
  onError: (msg: string) => void
  onNotice: (msg: string) => void
}

/**
 * Sedes o áreas a las que salen paletas sin llevar stock en el sistema
 * (Store, Abastecimiento, Huachipa CO 1…). Aparecen en Movimientos, en "Tipo de salida".
 */
export function DestinosSalidaPanel({ onError, onNotice }: Props) {
  const [destinos, setDestinos] = useState<DestinoSalida[] | null>(null)
  const [nuevo, setNuevo] = useState('')
  const [editando, setEditando] = useState<{ id: number; nombre: string } | null>(null)
  const [guardando, setGuardando] = useState(false)

  async function cargar() {
    try {
      setDestinos(await destinoSalidaService.listar())
    } catch (e) {
      setDestinos([])
      onError(e instanceof Error ? e.message : 'No se pudieron cargar los destinos.')
    }
  }

  useEffect(() => {
    void cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function ejecutar(accion: () => Promise<unknown>, aviso: string) {
    setGuardando(true)
    try {
      await accion()
      onNotice(aviso)
      await cargar()
      return true
    } catch (e) {
      onError(e instanceof Error ? e.message : 'No se pudo guardar el destino.')
      return false
    } finally {
      setGuardando(false)
    }
  }

  async function agregar(e: FormEvent) {
    e.preventDefault()
    const nombre = nuevo.trim()
    if (!nombre) return
    if (await ejecutar(() => destinoSalidaService.guardar(nombre), `Destino "${nombre}" agregado.`)) setNuevo('')
  }

  async function renombrar(e?: FormEvent) {
    e?.preventDefault()
    if (!editando) return
    const nombre = editando.nombre.trim()
    if (await ejecutar(() => destinoSalidaService.guardar(nombre, editando.id), `Destino renombrado a "${nombre}".`))
      setEditando(null)
  }

  const lista = [...(destinos ?? [])].sort(
    (a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre, 'es')
  )

  return (
    <section className="wa-view ds-panel" aria-labelledby="ds-title">
      <header className="loc-panel-head">
        <div>
          <h2 id="ds-title" className="loc-panel-title">
            Destinos de salida
            <span className="tab-count">{destinos?.filter((d) => d.activo).length ?? 0}</span>
          </h2>
          <p className="loc-panel-sub">
            Sedes o áreas a las que se envían paletas y que no se manejan como almacén aquí. En Movimientos solo se anota a
            dónde fue la paleta; no se crea stock en el destino.
          </p>
        </div>
      </header>

      <form className="ds-add" onSubmit={agregar}>
        <input
          type="text"
          placeholder="Nombre del destino, por ejemplo Huachipa CO 4"
          aria-label="Nombre del nuevo destino"
          value={nuevo}
          maxLength={80}
          onChange={(e) => setNuevo(e.target.value)}
        />
        <button type="submit" className="button secondary" disabled={guardando || !nuevo.trim()}>
          Agregar destino
        </button>
      </form>

      {destinos === null ? (
        <p className="mp-state">Cargando destinos…</p>
      ) : lista.length === 0 ? (
        <p className="pf-empty">Aún no hay destinos. Agrega el primero arriba.</p>
      ) : (
        <ul className="mc-list">
          {lista.map((d) => (
            <li key={d.id_destino} className={`ds-row${d.activo ? '' : ' is-inactive'}`}>
              {editando?.id === d.id_destino ? (
                <form className="mc-row-body" onSubmit={renombrar}>
                  <input
                    type="text"
                    aria-label={`Nuevo nombre para ${d.nombre}`}
                    value={editando.nombre}
                    maxLength={80}
                    autoFocus
                    onChange={(e) => setEditando({ id: d.id_destino, nombre: e.target.value })}
                    onKeyDown={(e) => e.key === 'Escape' && setEditando(null)}
                  />
                </form>
              ) : (
                <div className="mc-row-body">
                  <span className="mc-row-name">
                    {d.nombre}
                    {!d.activo && <span className="mc-tag">Inactivo</span>}
                  </span>
                </div>
              )}
              <div className="mc-row-actions">
                {editando?.id === d.id_destino ? (
                  <>
                    <button
                      type="button"
                      className="btn-detail"
                      disabled={guardando || !editando.nombre.trim()}
                      onClick={() => void renombrar()}
                    >
                      Guardar
                    </button>
                    <button type="button" className="btn-detail" onClick={() => setEditando(null)}>
                      Cancelar
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn-detail"
                      onClick={() => setEditando({ id: d.id_destino, nombre: d.nombre })}
                    >
                      Renombrar
                    </button>
                    <button
                      type="button"
                      className="btn-detail"
                      disabled={guardando}
                      onClick={() =>
                        void ejecutar(
                          () => destinoSalidaService.cambiarActivo(d.id_destino, !d.activo),
                          d.activo
                            ? `${d.nombre} ya no aparece en Movimientos. Su historial se conserva.`
                            : `${d.nombre} vuelve a aparecer en Movimientos.`
                        )
                      }
                    >
                      {d.activo ? 'Desactivar' : 'Activar'}
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
