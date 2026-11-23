import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { NewContainerPayload } from '../../types/containers'

interface Props {
  /** Números de los contenedores que siguen en patio, para avisar si se repite uno */
  enPatio: string[]
  onClose: () => void
  onSave: (payload: NewContainerPayload) => Promise<{ success: boolean; error?: string }>
}

type Campo = 'numero' | 'placa' | 'fecha' | 'hora'

const dosDigitos = (n: number) => String(n).padStart(2, '0')
/** Fecha local AAAA-MM-DD (toISOString daría el día siguiente después de las 7 p. m. en Lima) */
const fechaLocal = (d: Date) => `${d.getFullYear()}-${dosDigitos(d.getMonth() + 1)}-${dosDigitos(d.getDate())}`
const horaLocal = (d: Date) => `${dosDigitos(d.getHours())}:${dosDigitos(d.getMinutes())}`

export function NewContainerModal({ enPatio, onClose, onSave }: Props) {
  const [ahora] = useState(() => new Date())
  const [numero, setNumero] = useState('')
  const [placa, setPlaca] = useState('')
  const [fecha, setFecha] = useState(() => fechaLocal(ahora))
  const [hora, setHora] = useState(() => horaLocal(ahora))
  const [empresa, setEmpresa] = useState('')
  const [conductor, setConductor] = useState('')
  const [telefono, setTelefono] = useState('')
  const [intento, setIntento] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [errorServidor, setErrorServidor] = useState<string | null>(null)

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

  const errores = useMemo(() => {
    const e: Partial<Record<Campo, string>> = {}
    const n = numero.trim()
    if (!n) e.numero = 'Escribe el número del contenedor.'
    else if (enPatio.some((x) => x.toUpperCase() === n)) e.numero = `El contenedor ${n} ya está en patio.`
    if (!placa.trim()) e.placa = 'Escribe la placa del camión.'
    if (!fecha) e.fecha = 'Indica la fecha de llegada.'
    if (!hora) e.hora = 'Indica la hora de llegada.'
    if (fecha && hora && new Date(`${fecha}T${hora}:00`).getTime() > Date.now() + 60_000) {
      e.hora = 'La llegada no puede ser posterior a este momento.'
    }
    return e
  }, [numero, placa, fecha, hora, enPatio])

  const mostrar = (c: Campo) => (intento ? errores[c] : undefined)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setIntento(true)
    if (Object.keys(errores).length > 0) return
    setGuardando(true)
    setErrorServidor(null)
    const res = await onSave({
      numero_contenedor: numero.trim().toUpperCase(),
      placa_camion: placa.trim().toUpperCase(),
      empresa_transporte: empresa.trim(),
      nombre_conductor: conductor.trim(),
      telefono_conductor: telefono.trim(),
      hora_llegada_contenedor: `${fecha}T${hora}:00`,
      tipo_personal: 'PROPIO',
      fotos: []
    })
    setGuardando(false)
    if (!res.success) setErrorServidor(res.error || 'No se pudo registrar la llegada. Inténtalo de nuevo.')
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window pf-window loc-modal ct-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ct-new-title"
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="ct-new-title" className="pf-title">
              Registrar llegada de contenedor
            </h2>
            <p className="loc-modal-sub">Los datos de garita. El contenedor queda en patio, listo para descargar.</p>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose}>
            Cerrar
          </button>
        </header>

        <form className="mc-form pf-section" onSubmit={handleSubmit} noValidate>
          {errorServidor && (
            <p className="mi-alert is-danger" role="alert">
              {errorServidor}
            </p>
          )}

          <fieldset className="ct-group">
            <legend>Contenedor</legend>
            <div className="ct-row">
              <label>
                Número del contenedor
                <input
                  value={numero}
                  onChange={(e) => setNumero(e.target.value.toUpperCase())}
                  placeholder="MSCU9821452"
                  aria-invalid={Boolean(mostrar('numero'))}
                  autoFocus
                />
                {mostrar('numero') && <span className="field-error">{mostrar('numero')}</span>}
              </label>
              <label>
                Placa del camión
                <input
                  value={placa}
                  onChange={(e) => setPlaca(e.target.value.toUpperCase())}
                  placeholder="D3F-821"
                  aria-invalid={Boolean(mostrar('placa'))}
                />
                {mostrar('placa') && <span className="field-error">{mostrar('placa')}</span>}
              </label>
            </div>
            <div className="ct-row">
              <label>
                Fecha de llegada
                <input
                  type="date"
                  value={fecha}
                  max={fechaLocal(ahora)}
                  onChange={(e) => setFecha(e.target.value)}
                  aria-invalid={Boolean(mostrar('fecha'))}
                />
                {mostrar('fecha') && <span className="field-error">{mostrar('fecha')}</span>}
              </label>
              <label>
                Hora de llegada
                <input
                  type="time"
                  value={hora}
                  onChange={(e) => setHora(e.target.value)}
                  aria-invalid={Boolean(mostrar('hora'))}
                />
                {mostrar('hora') && <span className="field-error">{mostrar('hora')}</span>}
              </label>
            </div>
          </fieldset>

          <fieldset className="ct-group">
            <legend>Transporte (opcional)</legend>
            <label className="ct-full">
              Empresa de transporte
              <input value={empresa} onChange={(e) => setEmpresa(e.target.value)} placeholder="Transportes del Sur SAC" />
            </label>
            <div className="ct-row">
              <label>
                Conductor
                <input value={conductor} onChange={(e) => setConductor(e.target.value)} placeholder="Nombre y apellido" />
              </label>
              <label>
                Teléfono del conductor
                <input
                  type="tel"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="984 123 456"
                />
              </label>
            </div>
          </fieldset>

          <p className="pf-note">
            Después, desde la ficha del contenedor, registras la cuadrilla, subes las fotos y marcas la salida del
            camión.
          </p>

          <div className="mc-form-actions">
            <button type="button" className="button secondary" onClick={onClose} disabled={guardando}>
              Cancelar
            </button>
            <button type="submit" className="button" disabled={guardando}>
              {guardando ? 'Registrando…' : 'Registrar llegada'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
