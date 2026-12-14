import { supabase } from '../lib/supabase'
import { FOTO_GENERAL, reducirFoto } from './reducirFoto'

export const COOLERS_FOTOS_BUCKET = 'coolers-fotos'

export type TipoAvance = 'PLACA_NUEVA' | 'PLACA_EXISTENTE' | 'REPARACION'

export const TIPOS_AVANCE: { id: TipoAvance; label: string; ayuda: string }[] = [
  { id: 'PLACA_NUEVA', label: 'Placa nueva remachada', ayuda: 'Se le puso y remachó una placa nueva.' },
  { id: 'PLACA_EXISTENTE', label: 'Ya tenía código', ayuda: 'Traía su placa; solo se anota para el registro.' },
  { id: 'REPARACION', label: 'Reparación', ayuda: 'Volvió roto o incompleto y se reparó.' }
]

export const etiquetaTipo = (t: TipoAvance) => TIPOS_AVANCE.find((x) => x.id === t)?.label ?? t

export type Avance = {
  id_avance: number
  fecha: string
  tipo: TipoAvance
  codigos: string[]
  total_coolers: number
  observacion: string | null
  created_at: string
  usuario: { nombre_completo: string | null } | null
}

export type Envio = {
  id_envio: number
  codigo: string
  fecha_envio: string
  codigos: string[]
  total_coolers: number
  observacion: string | null
  created_at: string
  agencia: { id_agencia: number; nombre: string; direccion: string | null } | null
  usuario: { nombre_completo: string | null } | null
  /** Enlaces temporales para ver las fotos */
  fotos: { path: string; url: string }[]
}

type Uno<T> = T | T[] | null
const uno = <T,>(v: Uno<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v)

function mensaje(error: { code?: string; message: string }) {
  if (error.code === '42501') return 'Tu rol no puede registrar coolers.'
  return error.message
}

function extension(tipo: string) {
  if (tipo === 'image/png') return 'png'
  if (tipo === 'image/webp') return 'webp'
  return 'jpg'
}

export const coolerService = {
  async registrarAvance(datos: { tipo: TipoAvance; codigos: string[]; fecha: string; observacion: string }) {
    const { data, error } = await supabase.rpc('registrar_avance_coolers', {
      p_tipo: datos.tipo,
      p_codigos: datos.codigos,
      p_fecha: datos.fecha,
      p_observacion: datos.observacion || null
    })
    if (error) throw new Error(mensaje(error))
    return data as { id_avance: number; total: number }
  },

  async registrarEnvio(datos: {
    idAgencia: number
    codigos: string[]
    fotos: File[]
    fecha: string
    observacion: string
    clave: string
  }) {
    if (datos.fotos.length < 1 || datos.fotos.length > 4) throw new Error('El envío necesita de 1 a 4 fotos.')
    // Las fotos se suben primero; si el registro falla, se borran
    const paths: string[] = []
    try {
      for (const [i, f] of datos.fotos.entries()) {
        if (f.size > 10 * 1024 * 1024) throw new Error(`La foto ${f.name} pesa más de 10 MB.`)
        const foto = await reducirFoto(f, FOTO_GENERAL)
        const path = `envios/${datos.clave}/${i + 1}.${extension(foto.type)}`
        const { error } = await supabase.storage
          .from(COOLERS_FOTOS_BUCKET)
          .upload(path, foto, { contentType: foto.type || 'image/jpeg', upsert: true })
        if (error) throw new Error(`No se pudo subir la foto ${i + 1}: ${error.message}`)
        paths.push(path)
      }
      const { data, error } = await supabase.rpc('registrar_envio_coolers', {
        p_id_agencia: datos.idAgencia,
        p_codigos: datos.codigos,
        p_fotos: paths,
        p_fecha: datos.fecha,
        p_observacion: datos.observacion || null,
        p_idempotency_key: datos.clave
      })
      if (error) throw new Error(mensaje(error))
      return data as { codigo: string; agencia: string; total: number; repetido?: boolean }
    } catch (e) {
      if (paths.length > 0) await supabase.storage.from(COOLERS_FOTOS_BUCKET).remove(paths)
      throw e
    }
  },

  async avances(desde: string, hasta: string): Promise<Avance[]> {
    const { data, error } = await supabase
      .from('cooler_avance')
      .select('id_avance, fecha, tipo, codigos, total_coolers, observacion, created_at, usuario ( nombre_completo )')
      .gte('fecha', desde)
      .lte('fecha', hasta)
      .order('fecha', { ascending: false })
      .order('created_at', { ascending: false })
    if (error) throw new Error(mensaje(error))
    return (data ?? []).map((r) => ({
      ...(r as unknown as Avance),
      usuario: uno(r.usuario as Uno<{ nombre_completo: string | null }>)
    }))
  },

  async envios(desde: string, hasta: string): Promise<Envio[]> {
    const { data, error } = await supabase
      .from('cooler_envio')
      .select(
        'id_envio, codigo, fecha_envio, codigos, total_coolers, fotos, observacion, created_at, agencia ( id_agencia, nombre, direccion ), usuario ( nombre_completo )'
      )
      .gte('fecha_envio', desde)
      .lte('fecha_envio', hasta)
      .order('fecha_envio', { ascending: false })
      .order('created_at', { ascending: false })
    if (error) throw new Error(mensaje(error))
    const filas = data ?? []
    const paths = filas.flatMap((r) => (Array.isArray(r.fotos) ? (r.fotos as string[]) : []))
    const urls = new Map<string, string>()
    if (paths.length > 0) {
      const { data: firmadas } = await supabase.storage.from(COOLERS_FOTOS_BUCKET).createSignedUrls(paths, 3600)
      for (const s of firmadas ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl)
    }
    return filas.map((r) => ({
      id_envio: Number(r.id_envio),
      codigo: r.codigo,
      fecha_envio: r.fecha_envio,
      codigos: r.codigos,
      total_coolers: r.total_coolers,
      observacion: r.observacion,
      created_at: r.created_at,
      agencia: uno(r.agencia as Uno<{ id_agencia: number; nombre: string; direccion: string | null }>),
      usuario: uno(r.usuario as Uno<{ nombre_completo: string | null }>),
      fotos: ((r.fotos as string[]) ?? []).map((p) => ({ path: p, url: urls.get(p) ?? '' }))
    }))
  }
}
