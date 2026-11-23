import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import type { ContainerPhoto, ContainerPhotoType, ContainerRecord, ContainerStatus, CrewType } from '../../types/containers'
import { containerService } from '../../services/containerService'
import {
  ESTADO_CONTENEDOR,
  duracion,
  fechaCorta,
  fechaLocal,
  horaCorta,
  horaLocal,
  horasDecimales
} from './formato'

interface Props {
  container: ContainerRecord
  onBack: () => void
  onUpdated: () => void | Promise<void>
  onOpenReceptions?: (containerId: number) => void
}

/** Un grupo de fotos de la ficha: qué tipos agrupa, cuántas pide y cuántas admite */
interface Categoria {
  id: string
  tipos: ContainerPhotoType[]
  tipo: ContainerPhotoType
  titulo: string
  ayuda: string
  ejemplo: string
  min: number
  max: number
  /** Si cuenta para poder registrar la salida del camión */
  exigida: boolean
}

const INSPECCION: Categoria[] = [
  {
    id: 'guias',
    tipos: ['GUIA_REMISION'],
    tipo: 'GUIA_REMISION',
    titulo: 'Guías de remisión',
    ayuda: 'Una foto por hoja, legible.',
    ejemplo: 'Guía de remisión T001-09412',
    min: 5,
    max: 10,
    exigida: true
  },
  {
    id: 'precinto',
    tipos: ['PRECINTO'],
    tipo: 'PRECINTO',
    titulo: 'Precinto',
    ayuda: 'El precinto antes de abrir, o cómo llegó el contenedor.',
    ejemplo: 'Precinto intacto, serie ML-88412',
    min: 1,
    max: 1,
    exigida: true
  },
  {
    id: 'placa',
    tipos: ['PLACA_CAMION', 'LLEGADA_CAMION'],
    tipo: 'PLACA_CAMION',
    titulo: 'Placa del camión',
    ayuda: 'La placa del tracto, que se lea completa.',
    ejemplo: 'Placa D3F-821 en garita',
    min: 1,
    max: 1,
    exigida: true
  },
  {
    id: 'vacio',
    tipos: ['CONTENEDOR_VACIO'],
    tipo: 'CONTENEDOR_VACIO',
    titulo: 'Contenedor vacío',
    ayuda: 'El interior al terminar la descarga.',
    ejemplo: 'Interior barrido y desocupado',
    min: 1,
    max: 2,
    exigida: true
  },
  {
    id: 'incidencias',
    tipos: ['INCIDENCIA'],
    tipo: 'INCIDENCIA',
    titulo: 'Incidencias',
    ayuda: 'Solo si hubo daños, humedad o algo fuera de lo normal.',
    ejemplo: 'Caja aplastada en la base de la paleta 3',
    min: 0,
    max: 10,
    exigida: false
  }
]

const FOTOS_CUADRILLA: Categoria[] = [
  {
    id: 'cuadrilla-entrada',
    tipos: ['CUADRILLA_ENTRADA', 'CUADRILLA_LLEGADA'],
    tipo: 'CUADRILLA_ENTRADA',
    titulo: 'Entrada de la cuadrilla',
    ayuda: 'El grupo completo al empezar, con su equipo de protección.',
    ejemplo: 'Cuadrilla de 6 con EPP en garita',
    min: 0,
    max: 3,
    exigida: false
  },
  {
    id: 'cuadrilla-salida',
    tipos: ['CUADRILLA_SALIDA'],
    tipo: 'CUADRILLA_SALIDA',
    titulo: 'Salida de la cuadrilla',
    ayuda: 'Al terminar y firmar el reporte.',
    ejemplo: 'Salida tras firmar el reporte de descarga',
    min: 0,
    max: 3,
    exigida: false
  }
]

const FOTOS_PROPIO: Categoria = {
  id: 'propio',
  tipos: ['PERSONAL_PROPIO'],
  tipo: 'PERSONAL_PROPIO',
  titulo: 'Personal propio',
  ayuda: 'El equipo de almacén durante la descarga.',
  ejemplo: 'Equipo de almacén descargando en rampa 2',
  min: 0,
  max: 10,
  exigida: false
}

const SALIDA: Categoria = {
  id: 'salida',
  tipos: ['SALIDA_CAMION'],
  tipo: 'SALIDA_CAMION',
  titulo: 'Salida del camión',
  ayuda: '',
  ejemplo: 'Camión saliendo por garita con el contenedor vacío',
  min: 1,
  max: 1,
  exigida: false
}

const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp']
const MAX_BYTES = 10 * 1024 * 1024

type Seccion = 'llegada' | 'descarga' | 'personal'

interface FotoNueva {
  cat: string
  url: string
  caption: string
}

const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`

/** Hora "HH:MM" del mismo día de `base`; si queda antes de `despuesDe`, pasa al día siguiente */
function armarFechaHora(base: string, hhmm: string, despuesDe?: Date): Date {
  const d = new Date(`${base}T${hhmm}:00`)
  if (despuesDe && d.getTime() < despuesDe.getTime()) d.setDate(d.getDate() + 1)
  return d
}

export function ContainerDetailView({ container, onBack, onUpdated, onOpenReceptions }: Props) {
  const [ahora, setAhora] = useState(() => Date.now())
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [editando, setEditando] = useState<Seccion | null>(null)

  // Borradores de edición (se cargan al abrir cada editor)
  const [general, setGeneral] = useState({ numero: '', placa: '', fecha: '', hora: '', empresa: '', conductor: '', telefono: '' })
  const [descarga, setDescarga] = useState<{ estado: ContainerStatus; rampa: string; notas: string }>({
    estado: 'EN_PATIO',
    rampa: '',
    notas: ''
  })
  const [personal, setPersonal] = useState<{ tipo: CrewType; nombre: string; cantidad: string; entrada: string; salida: string }>(
    { tipo: 'PROPIO', nombre: '', cantidad: '6', entrada: '', salida: '' }
  )

  const [fotoNueva, setFotoNueva] = useState<FotoNueva | null>(null)
  const [quitando, setQuitando] = useState<ContainerPhoto | null>(null)
  const [ampliada, setAmpliada] = useState<ContainerPhoto | null>(null)
  const [rotas, setRotas] = useState<Set<string>>(() => new Set())

  const [salidaFecha, setSalidaFecha] = useState(() => fechaLocal(new Date()))
  const [salidaHora, setSalidaHora] = useState(() => horaLocal(new Date()))
  const [salidaFoto, setSalidaFoto] = useState('')
  const [salidaCaption, setSalidaCaption] = useState('')

  const despachado = Boolean(container.hora_salida_contenedor) || container.estado === 'DESPACHADO'
  const fotos = useMemo(() => (Array.isArray(container.fotos) ? container.fotos : []), [container.fotos])
  const fotosDe = (cat: Categoria) => fotos.filter((f) => f && cat.tipos.includes(f.tipo))
  const fechaLlegadaLocal = fechaLocal(new Date(container.hora_llegada_contenedor))

  // El tiempo en patio avanza solo
  useEffect(() => {
    if (despachado) return
    const id = window.setInterval(() => setAhora(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [despachado])

  // Escape cierra lo que esté encima
  const escRef = useRef<() => void>(() => {})
  useEffect(() => {
    escRef.current = () => {
      if (quitando) setQuitando(null)
      else if (ampliada) setAmpliada(null)
    }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') escRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Requisitos de fotos para la salida
  const pendientes = INSPECCION.filter((c) => c.exigida)
    .map((c) => ({ cat: c, faltan: Math.max(0, c.min - fotosDe(c).length) }))
    .filter((p) => p.faltan > 0)
  const gruposExigidos = INSPECCION.filter((c) => c.exigida).length
  const gruposCompletos = gruposExigidos - pendientes.length
  const listoParaSalir = pendientes.length === 0

  const avisar = (msg: string) => {
    setErrorMsg(null)
    setSuccessMsg(msg)
  }
  const fallar = (msg: string) => {
    setSuccessMsg(null)
    setErrorMsg(msg)
  }

  const leerImagen = (e: ChangeEvent<HTMLInputElement>, alListo: (url: string) => void) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!TIPOS_IMAGEN.includes(file.type)) return fallar('La foto debe ser JPG, PNG o WebP.')
    if (file.size > MAX_BYTES) return fallar('La foto pesa más de 10 MB. Toma una con menos resolución.')
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') alListo(reader.result)
    }
    reader.readAsDataURL(file)
  }

  // ---------- Edición por secciones ----------
  const abrirEditor = (s: Seccion) => {
    setErrorMsg(null)
    setFotoNueva(null)
    if (s === 'llegada') {
      const d = new Date(container.hora_llegada_contenedor)
      setGeneral({
        numero: container.numero_contenedor || '',
        placa: container.placa_camion || '',
        fecha: fechaLocal(d),
        hora: horaLocal(d),
        empresa: container.empresa_transporte || '',
        conductor: container.nombre_conductor || '',
        telefono: container.telefono_conductor || ''
      })
    } else if (s === 'descarga') {
      setDescarga({ estado: container.estado || 'EN_PATIO', rampa: container.rampa || '', notas: container.observaciones || '' })
    } else {
      setPersonal({
        tipo: container.tipo_personal || 'PROPIO',
        nombre: container.tipo_personal === 'CUADRILLA_EXTERNA' ? container.nombre_cuadrilla || '' : '',
        cantidad: String(container.num_estibadores || 6),
        entrada: container.hora_llegada_cuadrilla ? horaLocal(new Date(container.hora_llegada_cuadrilla)) : '',
        salida: container.hora_salida_cuadrilla ? horaLocal(new Date(container.hora_salida_cuadrilla)) : ''
      })
    }
    setEditando(s)
  }

  const guardar = async (cambios: Parameters<typeof containerService.updateContainer>[1], ok: string) => {
    setSaving(true)
    const res = await containerService.updateContainer(container.id_contenedor, cambios)
    setSaving(false)
    if (!res.success) return fallar(res.error || 'No se pudieron guardar los cambios.')
    setEditando(null)
    avisar(ok)
    await onUpdated()
  }

  const guardarLlegada = () => {
    if (!general.numero.trim() || !general.placa.trim()) return fallar('El número del contenedor y la placa son obligatorios.')
    if (!general.fecha || !general.hora) return fallar('Indica la fecha y la hora de llegada.')
    const llegada = new Date(`${general.fecha}T${general.hora}:00`)
    if (llegada.getTime() > Date.now() + 60_000) return fallar('La llegada no puede ser posterior a este momento.')
    if (container.hora_salida_contenedor && llegada > new Date(container.hora_salida_contenedor)) {
      return fallar('La llegada no puede ser posterior a la salida registrada.')
    }
    void guardar(
      {
        numero_contenedor: general.numero.trim().toUpperCase(),
        placa_camion: general.placa.trim().toUpperCase(),
        hora_llegada_contenedor: llegada.toISOString(),
        empresa_transporte: general.empresa.trim(),
        nombre_conductor: general.conductor.trim(),
        telefono_conductor: general.telefono.trim()
      },
      'Guardaste los datos de llegada.'
    )
  }

  const guardarDescarga = () =>
    void guardar(
      { estado: descarga.estado, rampa: descarga.rampa.trim(), observaciones: descarga.notas.trim() },
      'Guardaste los datos de la descarga.'
    )

  const guardarPersonal = () => {
    if (personal.tipo === 'PROPIO') {
      return void guardar(
        {
          tipo_personal: 'PROPIO',
          nombre_cuadrilla: 'Personal propio de almacén',
          num_estibadores: 0,
          hora_llegada_cuadrilla: null,
          hora_salida_cuadrilla: null
        },
        'La descarga queda a cargo del personal propio.'
      )
    }
    const cantidad = Number(personal.cantidad)
    if (!personal.nombre.trim()) return fallar('Escribe la empresa o el nombre de la cuadrilla.')
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 30) return fallar('La cuadrilla debe tener de 1 a 30 personas.')
    if (personal.salida && !personal.entrada) return fallar('Registra primero la hora de entrada de la cuadrilla.')
    const entrada = personal.entrada ? armarFechaHora(fechaLlegadaLocal, personal.entrada) : null
    const salida = personal.salida && entrada ? armarFechaHora(fechaLlegadaLocal, personal.salida, entrada) : null
    void guardar(
      {
        tipo_personal: 'CUADRILLA_EXTERNA',
        nombre_cuadrilla: personal.nombre.trim(),
        num_estibadores: cantidad,
        hora_llegada_cuadrilla: entrada ? entrada.toISOString() : null,
        hora_salida_cuadrilla: salida ? salida.toISOString() : null
      },
      salida ? 'Guardaste la cuadrilla con sus horas a liquidar.' : 'Guardaste los datos de la cuadrilla.'
    )
  }

  // ---------- Fotos ----------
  const subirFoto = async (cat: Categoria) => {
    if (!fotoNueva?.url) return fallar('Elige o toma una foto.')
    if (!fotoNueva.caption.trim()) return fallar('Escribe qué muestra la foto.')
    setSaving(true)
    const res = await containerService.addPhoto(container.id_contenedor, {
      id: `foto-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      url: fotoNueva.url,
      tipo: cat.tipo,
      caption: fotoNueva.caption.trim(),
      timestamp: new Date().toISOString()
    })
    setSaving(false)
    if (!res.success) return fallar(res.error || 'No se pudo subir la foto.')
    setFotoNueva(null)
    avisar(`Subiste una foto a ${cat.titulo.toLowerCase()}.`)
    await onUpdated()
  }

  const confirmarQuitar = async () => {
    if (!quitando) return
    setSaving(true)
    const res = await containerService.removePhoto(container.id_contenedor, quitando.id)
    setSaving(false)
    setQuitando(null)
    if (!res.success) return fallar(res.error || 'No se pudo quitar la foto.')
    avisar('Quitaste la foto de la ficha.')
    await onUpdated()
  }

  // ---------- Salida ----------
  const registrarSalida = async () => {
    if (!listoParaSalir) return fallar('Faltan fotos obligatorias para registrar la salida.')
    if (!salidaFoto) return fallar('Toma la foto del camión saliendo.')
    if (!salidaCaption.trim()) return fallar('Escribe qué muestra la foto de salida.')
    const salida = new Date(`${salidaFecha}T${salidaHora}:00`)
    if (Number.isNaN(salida.getTime())) return fallar('Indica la fecha y la hora de salida.')
    if (salida < new Date(container.hora_llegada_contenedor)) return fallar('La salida no puede ser anterior a la llegada.')
    if (salida.getTime() > Date.now() + 60_000) return fallar('La salida no puede ser posterior a este momento.')
    setSaving(true)
    const res = await containerService.registerContainerDeparture(container.id_contenedor, salida.toISOString(), {
      id: `foto-${Date.now()}`,
      url: salidaFoto,
      tipo: 'SALIDA_CAMION',
      caption: salidaCaption.trim(),
      timestamp: new Date().toISOString()
    })
    setSaving(false)
    if (!res.success) return fallar(res.error || 'No se pudo registrar la salida.')
    avisar(`Registraste la salida de ${container.numero_contenedor}. El contenedor pasa al historial.`)
    await onUpdated()
  }

  // ---------- Piezas de interfaz ----------
  const miniatura = (f: ContainerPhoto, conQuitar: boolean) => (
    <li key={f.id} className="ct-photo">
      <button type="button" className="ct-photo-thumb" onClick={() => setAmpliada(f)} aria-label={`Ampliar: ${f.caption}`}>
        {rotas.has(f.id) || !f.url ? (
          <span className="ct-photo-broken">Sin vista previa</span>
        ) : (
          <img src={f.url} alt="" loading="lazy" onError={() => setRotas((s) => new Set(s).add(f.id))} />
        )}
      </button>
      <div className="ct-photo-body">
        <span className="ct-photo-caption">{f.caption}</span>
        <span className="mp-sub">
          {fechaCorta(f.timestamp)}, {horaCorta(f.timestamp)}
        </span>
      </div>
      {conQuitar && (
        <button type="button" className="btn-detail-danger ct-photo-remove" onClick={() => setQuitando(f)} disabled={saving}>
          Quitar
        </button>
      )}
    </li>
  )

  const formularioFoto = (cat: Categoria) => (
    <div className="ct-upload">
      <label className="ct-file">
        <span>Foto</span>
        <input type="file" accept={TIPOS_IMAGEN.join(',')} capture="environment" onChange={(e) => leerImagen(e, (url) => setFotoNueva((f) => (f ? { ...f, url } : f)))} />
      </label>
      {fotoNueva?.url && <img className="ct-upload-preview" src={fotoNueva.url} alt="Vista previa de la foto elegida" />}
      <label className="ct-file">
        <span>Qué muestra</span>
        <input
          value={fotoNueva?.caption ?? ''}
          onChange={(e) => setFotoNueva((f) => (f ? { ...f, caption: e.target.value } : f))}
          placeholder={cat.ejemplo}
        />
      </label>
      <div className="ct-upload-actions">
        <button type="button" className="button secondary" onClick={() => setFotoNueva(null)} disabled={saving}>
          Cancelar
        </button>
        <button
          type="button"
          className="button secondary"
          onClick={() => void subirFoto(cat)}
          disabled={saving || !fotoNueva?.url || !fotoNueva.caption.trim()}
        >
          {saving ? 'Subiendo…' : 'Subir foto'}
        </button>
      </div>
    </div>
  )

  const grupoFotos = (cat: Categoria, editable: boolean) => {
    const lista = fotosDe(cat)
    const faltan = Math.max(0, cat.min - lista.length)
    const abierto = fotoNueva?.cat === cat.id
    const estado =
      cat.min === 0
        ? { tono: '', texto: plural(lista.length, 'foto', 'fotos') + (cat.max > 1 ? ` de ${cat.max} posibles` : '') }
        : faltan > 0
          ? { tono: 'is-warning', texto: `${lista.length} de ${cat.min}, ${faltan === 1 ? 'falta 1' : `faltan ${faltan}`}` }
          : { tono: 'is-success', texto: cat.max > cat.min ? `${lista.length} de ${cat.max}, completo` : 'Completo' }
    return (
      <section key={cat.id} className="ct-group-photos" aria-labelledby={`ct-g-${cat.id}`}>
        <div className="ct-group-head">
          <div>
            <h3 id={`ct-g-${cat.id}`} className="ct-group-title">
              {cat.titulo}
            </h3>
            <p className="mp-sub">{cat.ayuda}</p>
          </div>
          <span className={`pf-level ${estado.tono}`}>{estado.texto}</span>
          {editable && !abierto && lista.length < cat.max && (
            <button type="button" className="btn-detail" onClick={() => setFotoNueva({ cat: cat.id, url: '', caption: '' })}>
              Subir foto
            </button>
          )}
        </div>
        {abierto && formularioFoto(cat)}
        {lista.length > 0 && <ul className="ct-photos">{lista.map((f) => miniatura(f, editable))}</ul>}
      </section>
    )
  }

  const estado = ESTADO_CONTENEDOR[container.estado] ?? ESTADO_CONTENEDOR.EN_PATIO
  const horasCuadrilla = horasDecimales(container.hora_llegada_cuadrilla, container.hora_salida_cuadrilla)
  const finPermanencia = container.hora_salida_contenedor ? new Date(container.hora_salida_contenedor).getTime() : ahora
  const fotosSalida = fotosDe(SALIDA)

  return (
    <section className="mo-page ct-detail" aria-labelledby="ct-detail-title">
      <button type="button" className="link-back" onClick={onBack}>
        Volver a contenedores
      </button>

      <header className="page-head">
        <div>
          <h1 id="ct-detail-title" className="page-title">
            Contenedor {container.numero_contenedor}
          </h1>
          <ul className="pf-meta">
            <li>
              <span className={`pf-level ${estado.tono}`}>{estado.label}</span>
            </li>
            <li>Placa {container.placa_camion}</li>
            {container.empresa_transporte && <li>{container.empresa_transporte}</li>}
          </ul>
        </div>
        {!despachado && onOpenReceptions && (
          <div className="page-head-actions">
            <button type="button" className="button secondary" onClick={() => onOpenReceptions(container.id_contenedor)}>
              Recibir mercadería
            </button>
          </div>
        )}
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
          <button type="button" className="notice-bar-close" onClick={() => setErrorMsg(null)} aria-label="Cerrar aviso">
            ×
          </button>
        </div>
      )}

      <dl className="kpi-strip" aria-label="Resumen del contenedor">
        <div className="kpi">
          <dt className="kpi-label">{despachado ? 'Estuvo en patio' : 'Tiempo en patio'}</dt>
          <dd className="kpi-value">{duracion(container.hora_llegada_contenedor, finPermanencia)}</dd>
          <dd className="kpi-context">
            Llegó el {fechaCorta(container.hora_llegada_contenedor)} a las {horaCorta(container.hora_llegada_contenedor)}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Fotos obligatorias</dt>
          <dd className="kpi-value">
            {gruposCompletos} de {gruposExigidos}
          </dd>
          <dd className="kpi-meter" aria-hidden="true">
            <span
              className={`kpi-meter-fill${listoParaSalir ? ' is-success' : ' is-warning'}`}
              style={{ width: `${(gruposCompletos / gruposExigidos) * 100}%` }}
            />
          </dd>
          <dd className="kpi-context">
            {despachado ? 'Salida registrada' : listoParaSalir ? 'Listo para registrar la salida' : 'Grupos completos'}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Personal</dt>
          <dd className="kpi-value ct-kpi-text">
            {container.tipo_personal === 'CUADRILLA_EXTERNA'
              ? `Cuadrilla de ${container.num_estibadores || 0}`
              : 'Propio'}
          </dd>
          <dd className="kpi-context">
            {container.tipo_personal !== 'CUADRILLA_EXTERNA'
              ? 'Sin horas que liquidar'
              : horasCuadrilla
                ? `${horasCuadrilla} h a liquidar`
                : container.hora_llegada_cuadrilla
                  ? `Trabajando desde las ${horaCorta(container.hora_llegada_cuadrilla)}`
                  : 'Falta la hora de entrada'}
          </dd>
        </div>
        <div className="kpi">
          <dt className="kpi-label">Rampa</dt>
          <dd className="kpi-value ct-kpi-text">{container.rampa || 'Sin asignar'}</dd>
          <dd className="kpi-context">{estado.label}</dd>
        </div>
      </dl>

      {/* Llegada y transporte */}
      <section className="mi-step" aria-labelledby="ct-s-llegada">
        <div className="mi-step-head">
          <h2 id="ct-s-llegada" className="mi-step-title">
            Llegada y transporte
          </h2>
          {editando !== 'llegada' && (
            <button type="button" className="btn-detail" onClick={() => abrirEditor('llegada')} disabled={editando !== null}>
              Editar
            </button>
          )}
        </div>
        {editando === 'llegada' ? (
          <div className="mc-form">
            <div className="ct-row">
              <label>
                Número del contenedor
                <input value={general.numero} onChange={(e) => setGeneral({ ...general, numero: e.target.value.toUpperCase() })} />
              </label>
              <label>
                Placa del camión
                <input value={general.placa} onChange={(e) => setGeneral({ ...general, placa: e.target.value.toUpperCase() })} />
              </label>
              <label>
                Fecha de llegada
                <input
                  type="date"
                  value={general.fecha}
                  max={fechaLocal(new Date())}
                  onChange={(e) => setGeneral({ ...general, fecha: e.target.value })}
                />
              </label>
              <label>
                Hora de llegada
                <input type="time" value={general.hora} onChange={(e) => setGeneral({ ...general, hora: e.target.value })} />
              </label>
              <label>
                Empresa de transporte
                <input value={general.empresa} onChange={(e) => setGeneral({ ...general, empresa: e.target.value })} />
              </label>
              <label>
                Conductor
                <input value={general.conductor} onChange={(e) => setGeneral({ ...general, conductor: e.target.value })} />
              </label>
              <label>
                Teléfono del conductor
                <input type="tel" value={general.telefono} onChange={(e) => setGeneral({ ...general, telefono: e.target.value })} />
              </label>
            </div>
            <div className="mc-form-actions">
              <button type="button" className="button secondary" onClick={() => setEditando(null)} disabled={saving}>
                Cancelar
              </button>
              <button type="button" className="button secondary" onClick={guardarLlegada} disabled={saving}>
                {saving ? 'Guardando…' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        ) : (
          <dl className="pf-facts">
            <div>
              <dt>Llegada</dt>
              <dd>
                {fechaCorta(container.hora_llegada_contenedor)}, {horaCorta(container.hora_llegada_contenedor)}
              </dd>
            </div>
            <div>
              <dt>Placa</dt>
              <dd>{container.placa_camion}</dd>
            </div>
            <div>
              <dt>Empresa de transporte</dt>
              <dd>{container.empresa_transporte || 'Sin registrar'}</dd>
            </div>
            <div>
              <dt>Conductor</dt>
              <dd>
                {container.nombre_conductor || 'Sin registrar'}
                {container.telefono_conductor && <span className="mp-sub">{container.telefono_conductor}</span>}
              </dd>
            </div>
          </dl>
        )}
      </section>

      {/* Descarga */}
      <section className="mi-step" aria-labelledby="ct-s-descarga">
        <div className="mi-step-head">
          <h2 id="ct-s-descarga" className="mi-step-title">
            Descarga
          </h2>
          {!despachado && editando !== 'descarga' && (
            <button type="button" className="btn-detail" onClick={() => abrirEditor('descarga')} disabled={editando !== null}>
              Editar
            </button>
          )}
        </div>
        {editando === 'descarga' ? (
          <div className="mc-form">
            <div className="ct-row">
              <label>
                Estado
                <select
                  className="mp-select"
                  value={descarga.estado}
                  onChange={(e) => setDescarga({ ...descarga, estado: e.target.value as ContainerStatus })}
                >
                  <option value="EN_PATIO">En patio, esperando rampa</option>
                  <option value="EN_DESCARGA">En descarga</option>
                  <option value="DESCARGADO">Descargado, falta la salida</option>
                </select>
              </label>
              <label>
                Rampa o ubicación
                <input value={descarga.rampa} onChange={(e) => setDescarga({ ...descarga, rampa: e.target.value })} placeholder="Rampa 2" />
              </label>
            </div>
            <label className="ct-full">
              Observaciones
              <textarea
                rows={3}
                value={descarga.notas}
                onChange={(e) => setDescarga({ ...descarga, notas: e.target.value })}
                placeholder="Estado del camión, maniobras en rampa, novedades menores"
              />
            </label>
            <p className="ms-field-help">Para despachar el contenedor, registra la salida al final de esta ficha.</p>
            <div className="mc-form-actions">
              <button type="button" className="button secondary" onClick={() => setEditando(null)} disabled={saving}>
                Cancelar
              </button>
              <button type="button" className="button secondary" onClick={guardarDescarga} disabled={saving}>
                {saving ? 'Guardando…' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        ) : (
          <dl className="pf-facts">
            <div>
              <dt>Estado</dt>
              <dd>
                <span className={`pf-level ${estado.tono}`}>{estado.label}</span>
              </dd>
            </div>
            <div>
              <dt>Rampa</dt>
              <dd>{container.rampa || 'Sin asignar'}</dd>
            </div>
            <div className="pf-fact-wide">
              <dt>Observaciones</dt>
              <dd>{container.observaciones || 'Sin observaciones.'}</dd>
            </div>
          </dl>
        )}
      </section>

      {/* Personal de descarga */}
      <section className="mi-step" aria-labelledby="ct-s-personal">
        <div className="mi-step-head">
          <h2 id="ct-s-personal" className="mi-step-title">
            Personal de descarga
          </h2>
          {!despachado && editando !== 'personal' && (
            <button type="button" className="btn-detail" onClick={() => abrirEditor('personal')} disabled={editando !== null}>
              Editar
            </button>
          )}
        </div>
        {editando === 'personal' ? (
          <div className="mc-form">
            <fieldset className="mc-modes">
              <legend>Quién descarga</legend>
              {(
                [
                  ['PROPIO', 'Personal propio', 'El equipo de almacén. No genera horas que liquidar.'],
                  ['CUADRILLA_EXTERNA', 'Cuadrilla externa', 'Estibadores contratados. Se pagan por horas.']
                ] as const
              ).map(([valor, titulo, texto]) => (
                <label key={valor} className={`mc-mode${personal.tipo === valor ? ' is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="ct-personal"
                    checked={personal.tipo === valor}
                    onChange={() => setPersonal({ ...personal, tipo: valor })}
                  />
                  <span className="mc-mode-title">{titulo}</span>
                  <span className="mc-mode-text">{texto}</span>
                </label>
              ))}
            </fieldset>
            {personal.tipo === 'CUADRILLA_EXTERNA' && (
              <>
                <div className="ct-row">
                  <label>
                    Empresa o cuadrilla
                    <input
                      value={personal.nombre}
                      onChange={(e) => setPersonal({ ...personal, nombre: e.target.value })}
                      placeholder="Estibas Rápidas SAC"
                    />
                  </label>
                  <label>
                    Personas
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={personal.cantidad}
                      onChange={(e) => setPersonal({ ...personal, cantidad: e.target.value })}
                    />
                  </label>
                  <label>
                    Hora de entrada
                    <input type="time" value={personal.entrada} onChange={(e) => setPersonal({ ...personal, entrada: e.target.value })} />
                  </label>
                  <label>
                    Hora de salida
                    <input type="time" value={personal.salida} onChange={(e) => setPersonal({ ...personal, salida: e.target.value })} />
                  </label>
                </div>
                <p className="ms-field-help">
                  Las horas se cuentan desde el día de llegada del contenedor. Si la salida es más temprano que la entrada,
                  se toma como el día siguiente.
                </p>
              </>
            )}
            <div className="mc-form-actions">
              <button type="button" className="button secondary" onClick={() => setEditando(null)} disabled={saving}>
                Cancelar
              </button>
              <button type="button" className="button secondary" onClick={guardarPersonal} disabled={saving}>
                {saving ? 'Guardando…' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        ) : container.tipo_personal === 'CUADRILLA_EXTERNA' ? (
          <dl className="pf-facts">
            <div>
              <dt>Cuadrilla</dt>
              <dd>
                {container.nombre_cuadrilla || 'Sin nombre'}
                <span className="mp-sub">{plural(container.num_estibadores || 0, 'persona', 'personas')}</span>
              </dd>
            </div>
            <div>
              <dt>Entrada</dt>
              <dd>{container.hora_llegada_cuadrilla ? horaCorta(container.hora_llegada_cuadrilla) : 'Sin registrar'}</dd>
            </div>
            <div>
              <dt>Salida</dt>
              <dd>{container.hora_salida_cuadrilla ? horaCorta(container.hora_salida_cuadrilla) : 'Sin registrar'}</dd>
            </div>
            <div>
              <dt>Horas a liquidar</dt>
              <dd className={horasCuadrilla ? 'ct-strong' : undefined}>
                {horasCuadrilla
                  ? `${horasCuadrilla} h (${duracion(container.hora_llegada_cuadrilla, new Date(container.hora_salida_cuadrilla as string).getTime())})`
                  : 'Se calculan al registrar la salida'}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="rc-step-text">Descarga a cargo del personal propio de almacén. No hay horas que liquidar.</p>
        )}
        {editando !== 'personal' && (
          <div className="ct-groups">
            {(container.tipo_personal === 'CUADRILLA_EXTERNA' ? FOTOS_CUADRILLA : [FOTOS_PROPIO]).map((c) =>
              grupoFotos(c, !despachado)
            )}
          </div>
        )}
      </section>

      {/* Fotos de inspección */}
      <section className="mi-step" aria-labelledby="ct-s-fotos">
        <div className="mi-step-head">
          <h2 id="ct-s-fotos" className="mi-step-title">
            Fotos de inspección
          </h2>
          <span className={`pf-level ${listoParaSalir ? 'is-success' : 'is-warning'}`}>
            {listoParaSalir ? 'Obligatorias completas' : `${gruposCompletos} de ${gruposExigidos} grupos completos`}
          </span>
        </div>
        <p className="rc-step-text">
          Guías, precinto, placa y contenedor vacío son obligatorias para registrar la salida. Cada foto lleva una
          descripción de lo que muestra.
        </p>
        <div className="ct-groups">{INSPECCION.map((c) => grupoFotos(c, !despachado))}</div>
      </section>

      {/* Salida */}
      <section className="mi-step" aria-labelledby="ct-s-salida">
        <div className="mi-step-head">
          <h2 id="ct-s-salida" className="mi-step-title">
            Salida del camión
          </h2>
          {despachado && <span className="pf-level is-success">Despachado</span>}
        </div>
        {despachado ? (
          <>
            <dl className="pf-facts">
              <div>
                <dt>Salida</dt>
                <dd>
                  {container.hora_salida_contenedor
                    ? `${fechaCorta(container.hora_salida_contenedor)}, ${horaCorta(container.hora_salida_contenedor)}`
                    : 'Sin hora registrada'}
                </dd>
              </div>
              <div>
                <dt>Tiempo total en patio</dt>
                <dd className="ct-strong">{duracion(container.hora_llegada_contenedor, finPermanencia)}</dd>
              </div>
            </dl>
            {fotosSalida.length > 0 ? (
              <ul className="ct-photos">{fotosSalida.map((f) => miniatura(f, false))}</ul>
            ) : (
              <p className="mp-sub">No se registró foto de salida.</p>
            )}
          </>
        ) : (
          <>
            {listoParaSalir ? (
              <p className="mi-alert is-success">Las fotos obligatorias están completas. Ya puedes registrar la salida.</p>
            ) : (
              <div className="mi-alert is-warning">
                <strong>Antes de la salida faltan:</strong>
                <ul className="ct-missing">
                  {pendientes.map(({ cat, faltan }) => (
                    <li key={cat.id}>
                      {cat.titulo}: {plural(faltan, 'foto', 'fotos')}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mc-form">
              <div className="ct-row">
                <label>
                  Fecha de salida
                  <input
                    type="date"
                    value={salidaFecha}
                    min={fechaLlegadaLocal}
                    max={fechaLocal(new Date())}
                    onChange={(e) => setSalidaFecha(e.target.value)}
                  />
                </label>
                <label>
                  Hora de salida
                  <input type="time" value={salidaHora} onChange={(e) => setSalidaHora(e.target.value)} />
                </label>
              </div>
              <label className="ct-file ct-full">
                <span>Foto del camión saliendo</span>
                <input type="file" accept={TIPOS_IMAGEN.join(',')} capture="environment" onChange={(e) => leerImagen(e, setSalidaFoto)} />
              </label>
              {salidaFoto && <img className="ct-upload-preview" src={salidaFoto} alt="Vista previa de la foto de salida" />}
              <label className="ct-full">
                Qué muestra
                <input value={salidaCaption} onChange={(e) => setSalidaCaption(e.target.value)} placeholder={SALIDA.ejemplo} />
              </label>
              <div className="mc-form-actions">
                <button
                  type="button"
                  className="button"
                  onClick={() => void registrarSalida()}
                  disabled={saving || !listoParaSalir || !salidaFoto || !salidaCaption.trim()}
                >
                  {saving ? 'Registrando…' : !listoParaSalir ? 'Faltan fotos obligatorias' : 'Registrar salida'}
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Foto ampliada */}
      {ampliada && (
        <div className="modal-overlay" onClick={() => setAmpliada(null)}>
          <div
            className="modal-window pf-window ct-lightbox"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ct-lb-title"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="pf-head">
              <div className="pf-head-main">
                <h2 id="ct-lb-title" className="pf-title">
                  {ampliada.caption}
                </h2>
                <p className="loc-modal-sub">
                  {[...INSPECCION, ...FOTOS_CUADRILLA, FOTOS_PROPIO, SALIDA].find((c) => c.tipos.includes(ampliada.tipo))
                    ?.titulo ?? 'Foto'}
                  , {fechaCorta(ampliada.timestamp)} a las {horaCorta(ampliada.timestamp)}
                </p>
              </div>
              <button type="button" className="button secondary button-sm" onClick={() => setAmpliada(null)}>
                Cerrar
              </button>
            </header>
            {rotas.has(ampliada.id) ? (
              <p className="mp-state">No se pudo cargar la foto. El enlace temporal pudo vencer; vuelve a abrir la ficha.</p>
            ) : (
              <img className="ct-lightbox-img" src={ampliada.url} alt={ampliada.caption} />
            )}
          </div>
        </div>
      )}

      {/* Confirmar quitar foto */}
      {quitando && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="ct-del-title">
          <div className="modal-window confirm-dialog">
            <h2 id="ct-del-title" className="confirm-title">
              ¿Quitar esta foto?
            </h2>
            <p className="confirm-text">«{quitando.caption}» deja de estar en la ficha del contenedor.</p>
            <div className="confirm-actions">
              <button type="button" className="button secondary" onClick={() => setQuitando(null)} disabled={saving}>
                Cancelar
              </button>
              <button type="button" className="button danger" onClick={() => void confirmarQuitar()} disabled={saving}>
                {saving ? 'Quitando…' : 'Quitar foto'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
