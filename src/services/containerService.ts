import { supabase } from '../lib/supabase'
import type { ContainerPhoto, ContainerPhotoType, ContainerRecord, NewContainerPayload, UpdateContainerPayload } from '../types/containers'
import { FOTO_DOCUMENTO, FOTO_GENERAL, reducirFoto } from './reducirFoto'

/**
 * MOD-07 Control de contenedores, guardado en Supabase (migración 202611190003).
 * Sin navegador ni datos de ejemplo: si la base falla, el error llega a la pantalla.
 * Las fotos se suben al bucket privado `contenedores-fotos`; en la tabla solo se
 * guarda su ruta y se ven con enlaces temporales.
 */
export const CONTENEDORES_FOTOS_BUCKET = 'contenedores-fotos'

type Result<T = unknown> = { success: boolean; data?: T; error?: string }

/** Convierte una excepción en el resultado que esperan las vistas. */
async function seguro(fn: () => Promise<Result>, porDefecto: string): Promise<Result> {
  try {
    return await fn()
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : porDefecto
    }
  }
}

type ContainerRow = {
  id_contenedor: number
  numero_contenedor: string
  placa_camion: string
  empresa_transporte: string | null
  nombre_conductor: string | null
  telefono_conductor: string | null
  hora_llegada_contenedor: string
  hora_salida_contenedor: string | null
  tipo_personal: ContainerRecord['tipo_personal'] | null
  nombre_cuadrilla: string | null
  num_estibadores: number | null
  hora_llegada_cuadrilla: string | null
  hora_salida_cuadrilla: string | null
  fotos: ContainerPhoto[] | null
  estado: ContainerRecord['estado'] | null
  rampa: string | null
  observaciones: string | null
  created_at: string
  updated_at: string
}

/** Mensaje de la base en lenguaje del operario. */
function mensaje(err: { message?: string; code?: string } | null | undefined, porDefecto: string): string {
  const m = err?.message ?? ''
  if (m.includes('control_contenedor_en_patio_key')) return 'Ese contenedor ya está registrado en el patio.'
  if (m.includes('control_contenedor_despacho_chk')) return 'Para despachar el contenedor registra su hora de salida.'
  if (m.includes('control_contenedor_horas_chk')) return 'La hora de salida no puede ser anterior a la de llegada.'
  if (err?.code === '42501') return 'Tu rol no puede modificar contenedores.'
  return m || porDefecto
}

/**
 * Las vistas arman horas como "2026-11-19T09:30:00" (hora local, sin zona).
 * Se convierten a ISO con zona para que la base no las tome como UTC.
 */
function aIso(valor: string | null | undefined): string | null | undefined {
  if (valor === undefined || valor === null || valor === '') return valor === '' ? null : valor
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(valor)) return valor
  const d = new Date(valor)
  return Number.isNaN(d.getTime()) ? valor : d.toISOString()
}

function extension(mime: string) {
  return mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
}

/** Fotos donde hay que leer texto o números: se reducen menos */
const TIPOS_DOCUMENTO: ContainerPhotoType[] = ['GUIA_REMISION', 'PRECINTO', 'PLACA_CAMION']

/** Sube a Storage las fotos que llegan como data URL; las demás se dejan igual. */
async function subirFotos(id_contenedor: number, fotos: ContainerPhoto[]): Promise<ContainerPhoto[]> {
  const salida: ContainerPhoto[] = []
  for (const f of fotos) {
    if (f.path || !f.url?.startsWith('data:')) {
      // Ya está en Storage (se guarda solo la ruta) o es un enlace externo
      salida.push(
        f.path
          ? {
              id: f.id,
              path: f.path,
              url: '',
              tipo: f.tipo,
              caption: f.caption,
              timestamp: f.timestamp
            }
          : f
      )
      continue
    }
    const original = await (await fetch(f.url)).blob()
    if (original.size > 10 * 1024 * 1024) throw new Error('La foto pesa más de 10 MB.')
    const blob = await reducirFoto(original, TIPOS_DOCUMENTO.includes(f.tipo) ? FOTO_DOCUMENTO : FOTO_GENERAL)
    const path = `${id_contenedor}/${f.id}.${extension(blob.type)}`
    const { error } = await supabase.storage.from(CONTENEDORES_FOTOS_BUCKET).upload(path, blob, {
      contentType: blob.type || 'image/jpeg',
      upsert: false
    })
    if (error) throw new Error(`No se pudo subir la foto: ${error.message}`)
    salida.push({
      id: f.id,
      path,
      url: '',
      tipo: f.tipo,
      caption: f.caption,
      timestamp: f.timestamp
    })
  }
  return salida
}

/** En la tabla se guarda la ruta, no el enlace temporal. */
function fotosParaGuardar(fotos: ContainerPhoto[]) {
  return fotos.map((f) =>
    f.path
      ? {
          id: f.id,
          path: f.path,
          tipo: f.tipo,
          caption: f.caption,
          timestamp: f.timestamp
        }
      : f
  )
}

/** Convierte filas de la base y resuelve enlaces temporales de las fotos en un solo pedido. */
async function aRegistros(rows: ContainerRow[]): Promise<ContainerRecord[]> {
  const paths = rows
    .flatMap((r) => (Array.isArray(r.fotos) ? r.fotos : []))
    .map((f) => f.path)
    .filter(Boolean) as string[]
  const urls = new Map<string, string>()
  if (paths.length > 0) {
    const { data } = await supabase.storage.from(CONTENEDORES_FOTOS_BUCKET).createSignedUrls(paths, 3600)
    for (const s of data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl)
  }
  return rows.map((r) => ({
    id_contenedor: Number(r.id_contenedor),
    numero_contenedor: r.numero_contenedor,
    placa_camion: r.placa_camion,
    empresa_transporte: r.empresa_transporte ?? '',
    nombre_conductor: r.nombre_conductor ?? '',
    telefono_conductor: r.telefono_conductor ?? '',
    hora_llegada_contenedor: r.hora_llegada_contenedor,
    hora_salida_contenedor: r.hora_salida_contenedor,
    tipo_personal: r.tipo_personal ?? 'PROPIO',
    nombre_cuadrilla: r.nombre_cuadrilla ?? '',
    num_estibadores: Number(r.num_estibadores ?? 0),
    hora_llegada_cuadrilla: r.hora_llegada_cuadrilla,
    hora_salida_cuadrilla: r.hora_salida_cuadrilla,
    fotos: (Array.isArray(r.fotos) ? r.fotos : []).map((f) => (f.path ? { ...f, url: urls.get(f.path) ?? '' } : f)),
    estado: r.estado ?? 'EN_PATIO',
    rampa: r.rampa ?? '',
    observaciones: r.observaciones ?? '',
    created_at: r.created_at,
    updated_at: r.updated_at
  }))
}

async function leerUno(id_contenedor: number): Promise<ContainerRow> {
  const { data, error } = await supabase
    .from('control_contenedor')
    .select('*')
    .eq('id_contenedor', id_contenedor)
    .single()
  if (error || !data) throw new Error(mensaje(error, 'Contenedor no encontrado.'))
  return data as ContainerRow
}

export const containerService = {
  // 1. Lista de contenedores con filtro
  async getContainers(filter: 'ALL' | 'ACTIVE_IN_YARD' | 'DEPARTED' = 'ALL'): Promise<ContainerRecord[]> {
    let query = supabase.from('control_contenedor').select('*').order('hora_llegada_contenedor', { ascending: false })
    if (filter === 'ACTIVE_IN_YARD') {
      query = query.is('hora_salida_contenedor', null).neq('estado', 'DESPACHADO')
    } else if (filter === 'DEPARTED') {
      query = query.not('hora_salida_contenedor', 'is', null)
    }
    const { data, error } = await query
    if (error) throw new Error(mensaje(error, 'No se pudieron cargar los contenedores.'))
    return aRegistros((data ?? []) as ContainerRow[])
  },

  // 2. Contenedores en el patio (para Recepciones)
  async getActiveContainersInYard(): Promise<ContainerRecord[]> {
    return this.getContainers('ACTIVE_IN_YARD')
  },

  // 3. Registrar llegada en garita
  async createContainer(payload: NewContainerPayload): Promise<Result<ContainerRecord>> {
    if (!payload.numero_contenedor.trim())
      return {
        success: false,
        error: 'El número de contenedor es obligatorio.'
      }
    if (!payload.placa_camion.trim()) return { success: false, error: 'La placa del camión es obligatoria.' }

    const { data, error } = await supabase
      .from('control_contenedor')
      .insert({
        numero_contenedor: payload.numero_contenedor.trim().toUpperCase(),
        placa_camion: payload.placa_camion.trim().toUpperCase(),
        empresa_transporte: payload.empresa_transporte?.trim() || null,
        nombre_conductor: payload.nombre_conductor?.trim() || null,
        telefono_conductor: payload.telefono_conductor?.trim() || null,
        hora_llegada_contenedor: aIso(payload.hora_llegada_contenedor) ?? new Date().toISOString(),
        tipo_personal: payload.tipo_personal || 'PROPIO',
        nombre_cuadrilla: payload.nombre_cuadrilla?.trim() || null,
        num_estibadores: payload.num_estibadores || 0,
        hora_llegada_cuadrilla: aIso(payload.hora_llegada_cuadrilla) ?? null,
        fotos: [],
        estado: 'EN_PATIO',
        rampa: payload.rampa?.trim() || null,
        observaciones: payload.observaciones?.trim() || null
      })
      .select('*')
      .single()
    if (error || !data)
      return {
        success: false,
        error: mensaje(error, 'No se pudo registrar el contenedor.')
      }

    const row = data as ContainerRow
    // Las fotos de llegada necesitan el id del contenedor para su carpeta en Storage
    if (payload.fotos && payload.fotos.length > 0) {
      try {
        const fotos = await subirFotos(row.id_contenedor, payload.fotos)
        const upd = await supabase
          .from('control_contenedor')
          .update({ fotos: fotosParaGuardar(fotos) })
          .eq('id_contenedor', row.id_contenedor)
        if (upd.error) throw new Error(mensaje(upd.error, 'No se guardaron las fotos.'))
      } catch (err: unknown) {
        return {
          success: false,
          error: `El contenedor se registró, pero las fotos no se guardaron: ${err instanceof Error ? err.message : String(err)}`
        }
      }
    }
    const [registro] = await aRegistros([await leerUno(row.id_contenedor)])
    return { success: true, data: registro }
  },

  // 4. Actualizar datos
  async updateContainer(id_contenedor: number, payload: UpdateContainerPayload): Promise<Result<ContainerRecord>> {
    try {
      const cambios: Record<string, unknown> = { ...payload }
      for (const k of [
        'hora_llegada_contenedor',
        'hora_salida_contenedor',
        'hora_llegada_cuadrilla',
        'hora_salida_cuadrilla'
      ]) {
        if (k in cambios) cambios[k] = aIso(cambios[k] as string | null)
      }
      if (payload.fotos) cambios.fotos = fotosParaGuardar(await subirFotos(id_contenedor, payload.fotos))
      delete cambios.updated_at

      const { data, error } = await supabase
        .from('control_contenedor')
        .update(cambios)
        .eq('id_contenedor', id_contenedor)
        .select('*')
        .single()
      if (error || !data)
        return {
          success: false,
          error: mensaje(error, 'No se pudo actualizar el contenedor.')
        }
      const [registro] = await aRegistros([data as ContainerRow])
      return { success: true, data: registro }
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'No se pudo actualizar el contenedor.'
      }
    }
  },

  // 5. Llegada de la cuadrilla
  async registerCrewArrival(id_contenedor: number, hora?: string, foto?: ContainerPhoto): Promise<Result> {
    return seguro(async () => {
      const row = await leerUno(id_contenedor)
      return this.updateContainer(id_contenedor, {
        hora_llegada_cuadrilla: hora || new Date().toISOString(),
        fotos: foto ? [...(row.fotos ?? []), foto] : (row.fotos ?? [])
      })
    }, 'No se pudo registrar.')
  },

  // 6. Salida de la cuadrilla
  async registerCrewDeparture(id_contenedor: number, hora?: string, foto?: ContainerPhoto): Promise<Result> {
    return seguro(async () => {
      const row = await leerUno(id_contenedor)
      return this.updateContainer(id_contenedor, {
        hora_salida_cuadrilla: hora || new Date().toISOString(),
        fotos: foto ? [...(row.fotos ?? []), foto] : (row.fotos ?? [])
      })
    }, 'No se pudo registrar.')
  },

  // 7. Salida del camión (termina la permanencia en el patio)
  async registerContainerDeparture(id_contenedor: number, hora?: string, foto?: ContainerPhoto): Promise<Result> {
    return seguro(async () => {
      const row = await leerUno(id_contenedor)
      return this.updateContainer(id_contenedor, {
        hora_salida_contenedor: hora || new Date().toISOString(),
        estado: 'DESPACHADO',
        fotos: foto ? [...(row.fotos ?? []), foto] : (row.fotos ?? [])
      })
    }, 'No se pudo registrar.')
  },

  // 8. Agregar una foto
  async addPhoto(id_contenedor: number, photo: ContainerPhoto): Promise<Result> {
    try {
      const row = await leerUno(id_contenedor)
      return this.updateContainer(id_contenedor, {
        fotos: [...(row.fotos ?? []), photo]
      })
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'No se pudo agregar la foto.'
      }
    }
  },

  // 9. Quitar una foto de la ficha (el archivo solo lo puede borrar un Administrador)
  async removePhoto(id_contenedor: number, photoId: string): Promise<Result> {
    try {
      const row = await leerUno(id_contenedor)
      const fotos = row.fotos ?? []
      const quitada = fotos.find((f) => f.id === photoId)
      const res = await this.updateContainer(id_contenedor, {
        fotos: fotos.filter((f) => f.id !== photoId)
      })
      if (res.success && quitada?.path) {
        await supabase.storage.from(CONTENEDORES_FOTOS_BUCKET).remove([quitada.path])
      }
      return res
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'No se pudo quitar la foto.'
      }
    }
  },

  // 10. Eliminar un contenedor
  async deleteContainer(id_contenedor: number): Promise<Result> {
    const { error } = await supabase.from('control_contenedor').delete().eq('id_contenedor', id_contenedor)
    if (error)
      return {
        success: false,
        error: mensaje(error, 'No se pudo eliminar el contenedor.')
      }
    return { success: true }
  }
}
