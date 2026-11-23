import { supabase } from '../lib/supabase'

export type Agencia = {
  id_agencia: number
  nombre: string
  direccion: string | null
  activo: boolean
  updated_at: string
}

export type ResultadoImportacion = { nuevas: number; actualizadas: number; omitidas: number }

/** Misma regla que la columna generada nombre_clave: sin mayúsculas ni espacios repetidos. */
export const limpiarTexto = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim()
export const claveAgencia = (nombre: string) => limpiarTexto(nombre).toLowerCase()

function mensaje(error: { code?: string; message: string }) {
  if (error.code === '23505') return 'Ya existe una agencia con ese nombre.'
  if (error.code === '42501') return 'Tu rol no puede modificar agencias.'
  return error.message
}

export const agenciaService = {
  async listar(): Promise<Agencia[]> {
    const { data, error } = await supabase
      .from('agencia')
      .select('id_agencia, nombre, direccion, activo, updated_at')
      .order('nombre')
    if (error) throw new Error(mensaje(error))
    return (data ?? []) as Agencia[]
  },

  async guardar(datos: { nombre: string; direccion: string }, id?: number): Promise<Agencia> {
    const payload = {
      nombre: limpiarTexto(datos.nombre),
      direccion: limpiarTexto(datos.direccion) || null,
      updated_at: new Date().toISOString()
    }
    const query = id
      ? supabase.from('agencia').update(payload).eq('id_agencia', id)
      : supabase.from('agencia').insert(payload)
    const { data, error } = await query.select('id_agencia, nombre, direccion, activo, updated_at').single()
    if (error) throw new Error(mensaje(error))
    return data as Agencia
  },

  async cambiarActivo(id: number, activo: boolean) {
    const { error } = await supabase
      .from('agencia')
      .update({ activo, updated_at: new Date().toISOString() })
      .eq('id_agencia', id)
    if (error) throw new Error(mensaje(error))
  },

  /** Carga del Excel: agrega las nuevas y actualiza la dirección de las existentes (no duplica). */
  async importar(filas: { nombre: string; direccion: string | null }[]): Promise<ResultadoImportacion> {
    const { data, error } = await supabase.rpc('importar_agencias', { p_filas: filas })
    if (error) throw new Error(mensaje(error))
    const r = data as { nuevas: number; actualizadas: number; omitidas: number }
    return { nuevas: r.nuevas ?? 0, actualizadas: r.actualizadas ?? 0, omitidas: r.omitidas ?? 0 }
  }
}
