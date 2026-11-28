import { supabase } from '../lib/supabase'

/** Lugar al que sale una paleta y que el sistema no gestiona como almacén (Store, Abastecimiento…). */
export type DestinoSalida = {
  id_destino: number
  nombre: string
  activo: boolean
}

const limpiar = (v: string) => v.replace(/\s+/g, ' ').trim()

function mensaje(error: { code?: string; message: string }) {
  if (error.code === '23505') return 'Ya existe un destino con ese nombre.'
  if (error.code === '42501') return 'Solo el Administrador puede modificar los destinos.'
  return error.message
}

export const destinoSalidaService = {
  async listar(): Promise<DestinoSalida[]> {
    const { data, error } = await supabase.from('destino_salida').select('id_destino, nombre, activo').order('nombre')
    if (error) throw new Error(mensaje(error))
    return (data ?? []) as DestinoSalida[]
  },

  async guardar(nombre: string, id?: number): Promise<DestinoSalida> {
    const payload = { nombre: limpiar(nombre), updated_at: new Date().toISOString() }
    if (!payload.nombre) throw new Error('Escribe el nombre del destino.')
    const query = id
      ? supabase.from('destino_salida').update(payload).eq('id_destino', id)
      : supabase.from('destino_salida').insert(payload)
    const { data, error } = await query.select('id_destino, nombre, activo').single()
    if (error) throw new Error(mensaje(error))
    return data as DestinoSalida
  },

  async cambiarActivo(id: number, activo: boolean) {
    const { error } = await supabase
      .from('destino_salida')
      .update({ activo, updated_at: new Date().toISOString() })
      .eq('id_destino', id)
    if (error) throw new Error(mensaje(error))
  }
}
