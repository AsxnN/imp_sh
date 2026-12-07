import { supabase } from '../lib/supabase'

/** Tipo de operación según el maestro de agencias de Shalom */
export const TIPOS_OPERACION = ['Sucursales', 'CO', 'Agencia de Paso', 'Transbordo'] as const
export type TipoOperacion = (typeof TIPOS_OPERACION)[number]

export type Agencia = {
  id_agencia: number
  nombre: string
  direccion: string | null
  tipo_operacion: TipoOperacion | null
  activo: boolean
  updated_at: string
}

const COLUMNAS = 'id_agencia, nombre, direccion, tipo_operacion, activo, updated_at'

export type ResultadoImportacion = { nuevas: number; actualizadas: number; omitidas: number }

/** Misma regla que la columna generada nombre_clave: sin mayúsculas ni espacios repetidos. */
export const limpiarTexto = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim()
export const claveAgencia = (nombre: string) => limpiarTexto(nombre).toLowerCase()

/** Reconoce el tipo de operación escrito en un Excel ("SUCURSALES", "co", "Agencia de paso"…); si no, null */
export function normalizarTipo(valor: unknown): TipoOperacion | null {
  const v = limpiarTexto(valor).toLowerCase()
  if (v === 'sucursales' || v === 'sucursal') return 'Sucursales'
  if (v === 'co') return 'CO'
  if (v === 'agencia de paso') return 'Agencia de Paso'
  if (v === 'transbordo') return 'Transbordo'
  return null
}

function mensaje(error: { code?: string; message: string }) {
  if (error.code === '23505') return 'Ya existe una agencia con ese nombre.'
  if (error.code === '42501') return 'Tu rol no puede modificar agencias.'
  return error.message
}

export const agenciaService = {
  async listar(): Promise<Agencia[]> {
    const { data, error } = await supabase
      .from('agencia')
      .select(COLUMNAS)
      .order('nombre')
    if (error) throw new Error(mensaje(error))
    return (data ?? []) as Agencia[]
  },

  async guardar(
    datos: { nombre: string; direccion: string; tipo_operacion: TipoOperacion | null },
    id?: number
  ): Promise<Agencia> {
    const payload = {
      nombre: limpiarTexto(datos.nombre),
      direccion: limpiarTexto(datos.direccion) || null,
      tipo_operacion: datos.tipo_operacion,
      updated_at: new Date().toISOString()
    }
    const query = id
      ? supabase.from('agencia').update(payload).eq('id_agencia', id)
      : supabase.from('agencia').insert(payload)
    const { data, error } = await query.select(COLUMNAS).single()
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

  /** Carga del Excel: agrega las nuevas y actualiza la dirección y el tipo de las existentes (no duplica). */
  async importar(
    filas: { nombre: string; direccion: string | null; tipo_operacion: TipoOperacion | null }[]
  ): Promise<ResultadoImportacion> {
    const { data, error } = await supabase.rpc('importar_agencias', { p_filas: filas })
    if (error) throw new Error(mensaje(error))
    const r = data as { nuevas: number; actualizadas: number; omitidas: number }
    return { nuevas: r.nuevas ?? 0, actualizadas: r.actualizadas ?? 0, omitidas: r.omitidas ?? 0 }
  }
}
