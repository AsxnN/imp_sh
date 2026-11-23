import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { sugerirPrefijoLibre } from '../prefijo'
import type { Warehouse } from '../types'

type TipoAlmacen = 'PRINCIPAL' | 'TIENDA' | 'MERMA'

const TIPOS: { value: TipoAlmacen; label: string; descripcion: string }[] = [
  { value: 'PRINCIPAL', label: 'Almacén principal', descripcion: 'Recibe importaciones y guarda paletas en racks.' },
  { value: 'TIENDA', label: 'Punto de venta', descripcion: 'Despacha a clientes o agencias; maneja menos volumen.' },
  { value: 'MERMA', label: 'Zona de merma', descripcion: 'Productos dañados, devueltos o por dar de baja.' }
]

type Payload = {
  nombre: string
  tipo: TipoAlmacen
  capacidad_m3: number | null
  activo: boolean
  prefijo_rfid: string
}

type Props = {
  /** Se monta solo cuando está abierto (el padre usa `key` para reiniciarlo). */
  isOpen?: boolean
  onClose: () => void
  editingWh: Warehouse | null
  /** Para validar que el nombre y el prefijo no se repitan */
  warehouses: Warehouse[]
  onSaveWarehouse: (payload: Payload) => Promise<void> | void
  saving: boolean
}

export function WarehouseCrudModal({ isOpen = true, onClose, editingWh, warehouses, onSaveWarehouse, saving }: Props) {
  const [nombre, setNombre] = useState(editingWh?.nombre ?? '')
  const [prefijo, setPrefijo] = useState(editingWh?.prefijo_rfid ?? '')
  const [prefijoManual, setPrefijoManual] = useState(Boolean(editingWh?.prefijo_rfid))
  const [tipo, setTipo] = useState<TipoAlmacen>(editingWh?.tipo ?? 'PRINCIPAL')
  const [capacidad, setCapacidad] = useState(editingWh?.capacidad_m3 ? String(Number(editingWh.capacidad_m3)) : '')
  const [usarMedidas, setUsarMedidas] = useState(false)
  const [largo, setLargo] = useState('')
  const [ancho, setAncho] = useState('')
  const [alto, setAlto] = useState('')
  const [activo, setActivo] = useState(editingWh?.activo ?? true)
  const [intentoGuardar, setIntentoGuardar] = useState(false)

  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const otros = useMemo(() => warehouses.filter((w) => w.id_almacen !== editingWh?.id_almacen), [warehouses, editingWh])
  const prefijosUsados = useMemo(() => otros.map((w) => w.prefijo_rfid ?? '').filter(Boolean), [otros])

  const capacidadCalculada = useMemo(() => {
    const l = Number(largo) || 0
    const a = Number(ancho) || 0
    const h = Number(alto) || 0
    return l > 0 && a > 0 && h > 0 ? Math.round(l * a * h * 10) / 10 : null
  }, [largo, ancho, alto])

  const capacidadFinal = usarMedidas ? capacidadCalculada : capacidad ? Number(capacidad) : null

  const errores = useMemo(() => {
    const e: Partial<Record<'nombre' | 'prefijo' | 'capacidad', string>> = {}
    const n = nombre.trim()
    if (!n) e.nombre = 'Escribe el nombre del almacén.'
    else if (otros.some((w) => w.nombre.trim().toLowerCase() === n.toLowerCase())) e.nombre = 'Ya existe un almacén con ese nombre.'

    if (!/^[A-Z]{2,5}$/.test(prefijo)) e.prefijo = 'Usa de 2 a 5 letras, sin números ni espacios.'
    else if (otros.some((w) => (w.prefijo_rfid ?? '').toUpperCase() === prefijo)) e.prefijo = `El prefijo ${prefijo} ya lo usa otro almacén.`

    if (capacidadFinal !== null && (Number.isNaN(capacidadFinal) || capacidadFinal <= 0)) e.capacidad = 'La capacidad debe ser mayor a 0.'
    return e
  }, [nombre, prefijo, capacidadFinal, otros])

  const cambiaPrefijo = Boolean(editingWh?.prefijo_rfid) && editingWh?.prefijo_rfid !== prefijo

  if (!isOpen) return null

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setIntentoGuardar(true)
    if (Object.keys(errores).length > 0) return
    void onSaveWarehouse({
      nombre: nombre.trim(),
      tipo,
      capacidad_m3: capacidadFinal,
      activo,
      prefijo_rfid: prefijo
    })
  }

  const mostrar = (campo: keyof typeof errores) => (intentoGuardar ? errores[campo] : undefined)
  const prefijoError = nombre && prefijo ? errores.prefijo : intentoGuardar ? errores.prefijo : undefined
  const ejemplo = prefijo || 'IMP'
  const tipoLabel = TIPOS.find((t) => t.value === tipo)?.label.toLowerCase()

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window pf-window loc-modal wa-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="wh-modal-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="wh-modal-title" className="pf-title">
              {editingWh ? `Editar ${editingWh.nombre}` : 'Registrar almacén'}
            </h2>
            <p className="loc-modal-sub">
              {editingWh ? 'Los cambios se aplican desde ahora.' : 'Un lugar físico donde se guarda mercadería.'}
            </p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose}>
            Cerrar
          </button>
        </header>

        <form className="mc-form pf-section" onSubmit={handleSubmit} noValidate>
          <div className="loc-form-row wa-ident">
            <label>
              Nombre
              <input
                value={nombre}
                onChange={(e) => {
                  setNombre(e.target.value)
                  if (!prefijoManual) setPrefijo(sugerirPrefijoLibre(e.target.value, prefijosUsados))
                }}
                placeholder="Importaciones, Tienda Breña"
                aria-invalid={Boolean(mostrar('nombre'))}
                autoFocus
              />
              {mostrar('nombre') && <span className="field-error">{mostrar('nombre')}</span>}
            </label>
            <label>
              Prefijo de tags
              <input
                className="wa-prefix"
                value={prefijo}
                maxLength={5}
                onChange={(e) => {
                  setPrefijoManual(true)
                  setPrefijo(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))
                }}
                placeholder="IMP"
                aria-invalid={Boolean(prefijoError)}
                aria-describedby="wa-prefix-help"
              />
            </label>
          </div>
          <p id="wa-prefix-help" className={prefijoError ? 'field-error wa-prefix-help' : 'ms-field-help wa-prefix-help'}>
            {prefijoError ?? (
              <>
                Las paletas se etiquetarán {ejemplo}00001, {ejemplo}00002 y así. No se puede cambiar una vez emitidas
                etiquetas.
              </>
            )}
            {prefijoManual && nombre && !editingWh?.prefijo_rfid && (
              <>
                {' '}
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    setPrefijo(sugerirPrefijoLibre(nombre, prefijosUsados))
                    setPrefijoManual(false)
                  }}
                >
                  Sugerir desde el nombre
                </button>
              </>
            )}
          </p>
          {cambiaPrefijo && (
            <p className="mi-alert is-warning" role="status">
              Cambias el prefijo de {editingWh?.prefijo_rfid} a {prefijo}. Si el almacén ya tiene etiquetas emitidas, el
              sistema lo rechazará.
            </p>
          )}

          <fieldset className="mc-modes">
            <legend>Tipo</legend>
            {TIPOS.map((t) => (
              <label key={t.value} className={`mc-mode${tipo === t.value ? ' is-selected' : ''}`}>
                <input type="radio" name="tipo-almacen" value={t.value} checked={tipo === t.value} onChange={() => setTipo(t.value)} />
                <span className="mc-mode-title">{t.label}</span>
                <span className="mc-mode-text">{t.descripcion}</span>
              </label>
            ))}
          </fieldset>

          <fieldset className="wa-capacity">
            <legend>Capacidad (opcional)</legend>
            <p className="ms-field-help">Alimenta el indicador de ocupación. Puedes completarla después.</p>
            <div className="mp-segmented" role="group" aria-label="Forma de indicar la capacidad">
              <button type="button" aria-pressed={!usarMedidas} onClick={() => setUsarMedidas(false)}>
                En m³
              </button>
              <button type="button" aria-pressed={usarMedidas} onClick={() => setUsarMedidas(true)}>
                Calcular con medidas
              </button>
            </div>
            {!usarMedidas ? (
              <label className="wa-capacity-field">
                Capacidad útil (m³)
                <input type="number" min="0" step="0.5" value={capacidad} onChange={(e) => setCapacidad(e.target.value)} placeholder="1200" />
              </label>
            ) : (
              <>
                <div className="wa-dims">
                  <label>
                    Largo útil (m)
                    <input type="number" min="0" step="0.1" value={largo} onChange={(e) => setLargo(e.target.value)} />
                  </label>
                  <label>
                    Ancho útil (m)
                    <input type="number" min="0" step="0.1" value={ancho} onChange={(e) => setAncho(e.target.value)} />
                  </label>
                  <label>
                    Alto de estiba (m)
                    <input type="number" min="0" step="0.1" value={alto} onChange={(e) => setAlto(e.target.value)} />
                  </label>
                </div>
                <p className="ms-field-help">
                  Capacidad calculada:{' '}
                  <strong>{capacidadCalculada !== null ? `${capacidadCalculada.toLocaleString('es-PE')} m³` : 'completa las tres medidas'}</strong>
                </p>
              </>
            )}
            {mostrar('capacidad') && <span className="field-error">{mostrar('capacidad')}</span>}
          </fieldset>

          {editingWh && (
            <label className="mp-check">
              <input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
              <span>Almacén activo</span>
            </label>
          )}

          <p className="pf-note">
            {nombre.trim() || 'Este almacén'} será un {tipoLabel} con tags {ejemplo}
            {capacidadFinal ? ` y ${capacidadFinal.toLocaleString('es-PE')} m³ de capacidad` : ', sin capacidad definida'}.
          </p>

          <div className="mc-form-actions">
            <button className="button" type="submit" disabled={saving}>
              {saving ? 'Guardando…' : editingWh ? 'Guardar cambios' : 'Registrar almacén'}
            </button>
            <button className="button secondary" type="button" onClick={onClose}>
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
