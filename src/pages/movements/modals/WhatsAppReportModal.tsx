import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../../lib/supabase'

/** Datos del movimiento que se reportan al grupo de WhatsApp: solo producto y cantidad */
export interface ReporteEnvio {
  producto: string
  unidades: number
}

interface WhatsAppReportModalProps {
  reporte: ReporteEnvio | null
  onClose: () => void
}

const num = (n: number) => n.toLocaleString('es-PE')

export function textoReporte(r: ReporteEnvio): string {
  return [
    `Producto: ${r.producto}`,
    `Cantidad: ${num(r.unidades)} ${r.unidades === 1 ? 'unidad' : 'unidades'}`
  ].join('\n')
}

/** Convierte la foto a PNG: el portapapeles del navegador solo acepta imágenes PNG */
async function aPng(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo preparar la foto.'))), 'image/png')
  )
}

/** Reduce la foto a JPEG de hasta 1600 px por lado y la devuelve en base64 (sin el prefijo data:) */
async function aJpegBase64(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const escala = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * escala)
  canvas.height = Math.round(bitmap.height * escala)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.8).split(',')[1] ?? ''
}

/** Mensaje del error de la función aviso-whatsapp, en español */
async function mensajeError(error: unknown): Promise<string> {
  const contexto = (error as { context?: unknown })?.context
  if (contexto instanceof Response) {
    // La función todavía no está publicada en Supabase
    if (contexto.status === 404) return 'El envío directo a WhatsApp aún no está configurado.'
    const cuerpo = await contexto.json().catch(() => null)
    if (cuerpo?.error) return String(cuerpo.error)
  }
  return 'No se pudo enviar al grupo. Revisa tu conexión o usa otra forma de compartir.'
}

/**
 * Reporte de un movimiento (envío a sede, traslado o salida) por WhatsApp.
 * "Enviar al grupo" la manda directo por la función aviso-whatsapp → Evolution API; las otras dos formas
 * abren WhatsApp para que el usuario elija el grupo. La foto no se guarda en Supabase: solo pasa en memoria.
 */
export function WhatsAppReportModal({ reporte, onClose }: WhatsAppReportModalProps) {
  const [foto, setFoto] = useState<File | null>(null)
  const [estado, setEstado] = useState<{ tono: 'is-success' | 'is-danger' | 'is-warning'; texto: string } | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [enviandoGrupo, setEnviandoGrupo] = useState(false)
  // Evita mandar dos veces la misma foto al grupo
  const [enviadoAlGrupo, setEnviadoAlGrupo] = useState(false)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  const vistaPrevia = useMemo(() => (foto ? URL.createObjectURL(foto) : null), [foto])
  useEffect(() => () => {
    if (vistaPrevia) URL.revokeObjectURL(vistaPrevia)
  }, [vistaPrevia])

  // Cada reporte nuevo empieza sin foto
  useEffect(() => {
    setFoto(null)
    setEstado(null)
    setEnviadoAlGrupo(false)
  }, [reporte])

  useEffect(() => {
    if (!reporte) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [reporte])

  if (!reporte) return null
  const texto = textoReporte(reporte)
  const puedeCompartir =
    foto !== null && typeof navigator.canShare === 'function' && navigator.canShare({ files: [foto], text: texto })

  async function enviarAlGrupo() {
    if (!foto || !reporte) return
    setEnviandoGrupo(true)
    setEstado(null)
    try {
      const foto_base64 = await aJpegBase64(foto)
      const { error } = await supabase.functions.invoke('aviso-whatsapp', {
        body: { producto: reporte.producto, unidades: reporte.unidades, foto_base64, mimetype: 'image/jpeg' }
      })
      if (error) {
        setEstado({ tono: 'is-danger', texto: await mensajeError(error) })
      } else {
        setEnviadoAlGrupo(true)
        setEstado({ tono: 'is-success', texto: 'Enviado al grupo de WhatsApp.' })
      }
    } catch {
      setEstado({ tono: 'is-danger', texto: 'No se pudo preparar la foto. Prueba con otra.' })
    } finally {
      setEnviandoGrupo(false)
    }
  }

  async function compartir() {
    if (!foto) return
    setEnviando(true)
    setEstado(null)
    try {
      await navigator.share({ files: [foto], text: texto })
      setEstado({ tono: 'is-success', texto: 'Listo. Si elegiste el grupo y tocaste enviar, el reporte ya está en WhatsApp.' })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setEstado({ tono: 'is-warning', texto: 'No se compartió. Puedes intentarlo otra vez.' })
      } else {
        setEstado({ tono: 'is-danger', texto: 'Este navegador no pudo compartir la foto. Usa la opción de WhatsApp Web.' })
      }
    } finally {
      setEnviando(false)
    }
  }

  async function abrirWhatsAppWeb() {
    if (!foto) return
    setEstado(null)
    // Primero se copia la foto (el navegador exige que la página tenga el foco) y en el mismo clic se abre
    // WhatsApp, para que no se bloquee la ventana
    let copia: Promise<void>
    try {
      copia = navigator.clipboard.write([new ClipboardItem({ 'image/png': aPng(foto) })])
    } catch (err) {
      copia = Promise.reject(err)
    }
    const ventana = window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank')
    if (ventana) ventana.opener = null
    try {
      await copia
      setEstado({
        tono: ventana ? 'is-success' : 'is-warning',
        texto: ventana
          ? 'La foto quedó copiada. En WhatsApp elige el grupo, pega la foto con Ctrl+V y envía. El texto ya va escrito.'
          : 'La foto quedó copiada, pero el navegador bloqueó la ventana de WhatsApp. Permite ventanas emergentes para este sitio y vuelve a intentarlo.'
      })
    } catch {
      setEstado({
        tono: 'is-warning',
        texto: ventana
          ? 'No se pudo copiar la foto. En WhatsApp elige el grupo y adjunta la foto con el clip antes de enviar.'
          : 'El navegador bloqueó la ventana de WhatsApp y no pudo copiar la foto. Permite ventanas emergentes para este sitio.'
      })
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window pf-window loc-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wa-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="pf-head">
          <div className="pf-head-main">
            <h2 id="wa-title" className="pf-title">
              Avisar el movimiento por WhatsApp
            </h2>
            <ul className="pf-meta">
              <li>El movimiento ya quedó registrado</li>
            </ul>
          </div>
          <button type="button" className="button secondary button-sm" onClick={onClose}>
            {estado?.tono === 'is-success' ? 'Terminar' : 'Ahora no'}
          </button>
        </header>

        <section className="pf-section wa-body">
          <div className="wa-photo">
            {vistaPrevia ? (
              <figure className="wa-preview">
                <img src={vistaPrevia} alt="Foto de la paleta que se mueve" />
                <label className="link-button wa-change">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={(e) => {
                      setFoto(e.target.files?.[0] ?? null)
                      setEstado(null)
                      setEnviadoAlGrupo(false)
                      e.target.value = ''
                    }}
                  />
                  Cambiar foto
                </label>
              </figure>
            ) : (
              <label className="clr-photo-add wa-add">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  autoFocus
                  onChange={(e) => {
                    setFoto(e.target.files?.[0] ?? null)
                    e.target.value = ''
                  }}
                />
                <span>Subir foto de la paleta</span>
                <span className="clr-photo-count">Una foto, no se guarda en el sistema</span>
              </label>
            )}
          </div>

          <div className="wa-message">
            <h3 className="wa-message-title">Mensaje</h3>
            <pre className="wa-text">{texto}</pre>
          </div>
        </section>

        {estado && (
          <p className={`mi-alert ${estado.tono}`} role="status">
            {estado.texto}
          </p>
        )}

        <footer className="wa-actions">
          <button
            type="button"
            className="button"
            disabled={!foto || enviandoGrupo || enviadoAlGrupo}
            onClick={() => void enviarAlGrupo()}
          >
            {enviandoGrupo ? 'Enviando…' : enviadoAlGrupo ? 'Enviado' : 'Enviar al grupo'}
          </button>
          {puedeCompartir && (
            <button type="button" className="button secondary" disabled={enviando} onClick={() => void compartir()}>
              {enviando ? 'Abriendo…' : 'Compartir en WhatsApp'}
            </button>
          )}
          <button type="button" className="button secondary" disabled={!foto} onClick={() => void abrirWhatsAppWeb()}>
            Copiar foto y abrir WhatsApp
          </button>
          {!foto && <span className="wa-hint">Sube la foto para poder enviar.</span>}
        </footer>
      </div>
    </div>
  )
}
