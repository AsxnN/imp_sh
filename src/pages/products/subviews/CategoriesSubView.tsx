import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { logCatalogChange } from '../../../lib/audit'
import { MODOS_ACTIVOS, MODO_INFO, normalizarModo, type ModoActivo } from '../empaque'
import { categoriaRepository } from '../repositories/CategoryRepository'
import type { Category, LineaCategoria, ModoManejoCodigo, Product } from '../types'

type Props = {
  categories: Category[]
  products?: Product[]
  loading: boolean
  onRefresh: () => void
  onError: (msg: string | null) => void
}

export function CategoriesSubView({ categories, products = [], loading, onRefresh, onError }: Props) {
  const [nombre, setNombre] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [modoManejo, setModoManejo] = useState<ModoManejoCodigo>('PALETIZADO')
  const [linea, setLinea] = useState('ALMACEN')
  const [lineas, setLineas] = useState<LineaCategoria[]>([])
  const [activo, setActivo] = useState(true)
  const [editing, setEditing] = useState<Category | null>(null)
  const [saving, setSaving] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)

  useEffect(() => {
    categoriaRepository
      .obtenerLineas()
      .then(setLineas)
      .catch((e: Error) => onError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const nombreLinea = (codigo?: string) =>
    lineas.find((l) => l.codigo === (codigo || 'ALMACEN'))?.nombre ?? (codigo === 'CONSTRUCCION' ? 'Construcción' : 'Almacén')
  // Opciones del selector: activas, más la actual si se está editando una categoría con una línea ya desactivada
  const lineasElegibles = lineas.filter((l) => l.activo || l.codigo === linea)
  const lineaElegida = lineas.find((l) => l.codigo === linea)

  // Productos por categoría
  const productCount = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of products) {
      if (p.id_categoria == null) continue
      const k = String(p.id_categoria)
      map.set(k, (map.get(k) ?? 0) + 1)
    }
    return map
  }, [products])

  // Categorías agrupadas por modo de manejo, activas primero y por nombre
  const groups = useMemo(
    () =>
      MODOS_ACTIVOS.map((modo) => ({
        modo,
        items: categories
          .filter((c) => normalizarModo(c.modo_manejo) === modo)
          .sort((a, b) =>
            (a.activo === false ? 1 : 0) - (b.activo === false ? 1 : 0) || a.nombre.localeCompare(b.nombre, 'es')
          ),
      })),
    [categories]
  )

  const editingCount = editing ? productCount.get(String(editing.id_categoria)) ?? 0 : 0
  const modeChanged = editing !== null && normalizarModo(editing.modo_manejo) !== normalizarModo(modoManejo)

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const nameVal = nombre.trim()
    const descVal = descripcion.trim()
    if (!nameVal || !descVal) return

    setSaving(true)
    onError(null)

    const payload: Partial<Category> = {
      nombre: nameVal,
      descripcion: descVal,
      modo_manejo: modoManejo,
      linea,
      activo
    }

    try {
      if (editing) {
        payload.id_categoria = editing.id_categoria
        const updated = await categoriaRepository.guardar(payload)

        await logCatalogChange({
          tabla: 'categoria',
          operacion: 'UPDATE',
          id_registro: Number(editing.id_categoria),
          datos_anteriores: editing,
          datos_nuevos: updated
        })
      } else {
        const created = await categoriaRepository.guardar(payload)

        await logCatalogChange({
          tabla: 'categoria',
          operacion: 'INSERT',
          id_registro: Number(created.id_categoria),
          datos_nuevos: created
        })
      }

      resetForm()
      onRefresh()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo guardar la categoría.'
      onError(msg)
    } finally {
      setSaving(false)
    }
  }

  function startEdit(cat: Category) {
    setEditing(cat)
    setNombre(cat.nombre)
    setDescripcion(cat.descripcion ?? '')
    setModoManejo(normalizarModo(cat.modo_manejo))
    setLinea(cat.linea || 'ALMACEN')
    setActivo(cat.activo !== false)
  }

  function resetForm() {
    setEditing(null)
    setNombre('')
    setDescripcion('')
    setModoManejo('PALETIZADO')
    setLinea('ALMACEN')
    setActivo(true)
  }

  async function toggleActivo(cat: Category) {
    const nuevoEstado = !(cat.activo !== false)
    setTogglingId(String(cat.id_categoria))
    try {
      await categoriaRepository.cambiarEstado(cat.id_categoria, nuevoEstado)
      await logCatalogChange({
        tabla: 'categoria',
        operacion: 'UPDATE',
        id_registro: Number(cat.id_categoria),
        datos_anteriores: { activo: cat.activo },
        datos_nuevos: { activo: nuevoEstado }
      })
      onRefresh()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo cambiar el estado de la categoría.'
      onError(msg)
    } finally {
      setTogglingId(null)
    }
  }

  return (
    <section className="mc-view">
      {/* Lista agrupada por modo de manejo */}
      <div className="mc-groups">
        {loading ? (
          <p className="mp-state">Cargando categorías…</p>
        ) : categories.length === 0 ? (
          <div className="mp-state mp-state-empty">
            <p>Aún no hay categorías. Crea la primera con el formulario.</p>
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.modo} className="mc-group" aria-labelledby={`mc-${g.modo}`}>
              <header className="mc-group-head">
                <h2 id={`mc-${g.modo}`} className="mc-group-title">
                  {MODO_INFO[g.modo].label}
                  <span className="tab-count">{g.items.length}</span>
                </h2>
                <p className="mc-group-sub">{MODO_INFO[g.modo].resumen}</p>
              </header>

              {g.items.length === 0 ? (
                <p className="mc-group-empty">Ninguna categoría usa este modo.</p>
              ) : (
                <ul className="mc-list">
                  {g.items.map((c) => {
                    const inactiva = c.activo === false
                    const count = productCount.get(String(c.id_categoria)) ?? 0
                    const isEditing = editing?.id_categoria === c.id_categoria
                    return (
                      <li
                        key={c.id_categoria}
                        className={`mc-row${inactiva ? ' is-inactive' : ''}${isEditing ? ' is-editing' : ''}`}
                      >
                        <div className="mc-row-body">
                          <span className="mc-row-name">
                            {c.nombre}
                            {inactiva && <span className="mc-tag">Inactiva</span>}
                          </span>
                          <span className="mc-row-desc">{c.descripcion || 'Sin descripción'}</span>
                        </div>
                        <span className={`mc-row-line${c.linea === 'CONSTRUCCION' ? ' is-construccion' : ''}`}>
                          {nombreLinea(c.linea)}
                        </span>
                        <span className="mc-row-count">
                          {count} {count === 1 ? 'producto' : 'productos'}
                        </span>
                        <div className="mc-row-actions">
                          <button className="btn-detail" type="button" onClick={() => startEdit(c)}>
                            Editar
                          </button>
                          <button
                            className="btn-detail"
                            type="button"
                            disabled={togglingId === String(c.id_categoria)}
                            onClick={() => void toggleActivo(c)}
                          >
                            {inactiva ? 'Activar' : 'Desactivar'}
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          ))
        )}
      </div>

      {/* Formulario lateral */}
      <aside className="mc-form-panel" aria-labelledby="mc-form-title">
        <h2 id="mc-form-title" className="mc-form-title">
          {editing ? `Editar ${editing.nombre}` : 'Nueva categoría'}
        </h2>
        <form className="mc-form" onSubmit={handleSave}>
          <label>
            Nombre
            <input
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej. Maquinaria pesada"
              required
            />
          </label>

          <label>
            Descripción
            <input
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Generadores, compresores y equipos industriales"
              required
            />
          </label>

          <label>
            Línea
            <select className="mp-select" value={linea} onChange={(e) => setLinea(e.target.value)}>
              {lineasElegibles.length === 0 && <option value={linea}>{nombreLinea(linea)}</option>}
              {lineasElegibles.map((l) => (
                <option key={l.codigo} value={l.codigo}>
                  {l.nombre}
                </option>
              ))}
            </select>
            {lineaElegida?.descripcion && <span className="mc-field-hint">{lineaElegida.descripcion}</span>}
          </label>

          <fieldset className="mc-modes">
            <legend>Cómo se manejan sus productos</legend>
            {MODOS_ACTIVOS.map((m: ModoActivo) => (
              <label key={m} className={`mc-mode${normalizarModo(modoManejo) === m ? ' is-selected' : ''}`}>
                <input
                  type="radio"
                  name="modo"
                  value={m}
                  checked={normalizarModo(modoManejo) === m}
                  onChange={() => setModoManejo(m)}
                />
                <span className="mc-mode-title">{MODO_INFO[m].label}</span>
                <span className="mc-mode-text">{MODO_INFO[m].resumen}</span>
              </label>
            ))}
          </fieldset>

          {modeChanged && editingCount > 0 && (
            <p className="mc-warning" role="status">
              Esta categoría tiene {editingCount} {editingCount === 1 ? 'producto' : 'productos'}. Al cambiar el modo
              cambia cómo se reciben y se guardan; revisa sus reglas de empaque después.
            </p>
          )}

          <label className="mp-check">
            <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
            <span>Disponible para productos nuevos</span>
          </label>

          <div className="mc-form-actions">
            <button className="button" type="submit" disabled={saving}>
              {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear categoría'}
            </button>
            {editing && (
              <button className="button secondary" type="button" onClick={resetForm}>
                Cancelar
              </button>
            )}
          </div>
        </form>
      </aside>
    </section>
  )
}
