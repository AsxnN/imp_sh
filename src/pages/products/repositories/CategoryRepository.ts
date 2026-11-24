import { supabase } from '../../../lib/supabase'
import type { Category, LineaCategoria, ModoManejo } from '../types'

export interface CategoriaRepository {
  obtenerTodas(): Promise<Category[]>
  obtenerModosManejo(): Promise<ModoManejo[]>
  obtenerLineas(): Promise<LineaCategoria[]>
  guardar(categoria: Partial<Category>): Promise<Category>
  cambiarEstado(idCategoria: number | string, activo: boolean): Promise<void>
}

const MODOS_DEFAULT: ModoManejo[] = [
  {
    codigo: 'PALETIZADO',
    nombre: 'Paletizado estándar',
    descripcion: 'Carga organizada en cajas y estibas paletizadas con regla de empaque',
    requiere_regla_empaque: true,
    requiere_serie: false,
    permite_puchos: true,
    activo: true
  },
  {
    codigo: 'SERIALIZADO',
    nombre: 'Serializado unitario',
    descripcion: 'Equipos y maquinaria identificados unitariamente por número de serie y RFID individual',
    requiere_regla_empaque: false,
    requiere_serie: true,
    permite_puchos: false,
    activo: true
  }
]

export class SupabaseCategoriaRepository implements CategoriaRepository {
  async obtenerTodas(): Promise<Category[]> {
    // Intento 1: con columna modo_manejo
    try {
      const { data, error } = await supabase
        .from('categoria')
        .select('id_categoria, nombre, descripcion, modo_manejo, linea, activo')
        .order('nombre')

      if (!error && data) {
        return data as Category[]
      }
    } catch {
      // Ignorar y usar fallback
    }

    // Fallback: sin columna modo_manejo
    const { data, error } = await supabase
      .from('categoria')
      .select('id_categoria, nombre, descripcion, activo')
      .order('nombre')

    if (error) {
      throw new Error(`Error al cargar categorías: ${error.message}`)
    }

    return (data ?? []).map((c) => ({
      ...c,
      modo_manejo: 'PALETIZADO'
    })) as Category[]
  }

  async obtenerModosManejo(): Promise<ModoManejo[]> {
    try {
      const { data, error } = await supabase
        .from('modo_manejo')
        .select('codigo, nombre, descripcion, requiere_regla_empaque, requiere_serie, permite_puchos, activo')
        .order('codigo')

      if (!error && data && data.length > 0) {
        return data as ModoManejo[]
      }
    } catch {
      // Ignorar y devolver default
    }

    return MODOS_DEFAULT
  }

  async obtenerLineas(): Promise<LineaCategoria[]> {
    const { data, error } = await supabase
      .from('linea_categoria')
      .select('codigo, nombre, descripcion, orden, activo')
      .order('orden')
    if (error) throw new Error(`No se pudieron cargar las líneas: ${error.message}`)
    return (data ?? []) as LineaCategoria[]
  }

  async guardar(categoria: Partial<Category>): Promise<Category> {
    // Las columnas modo_manejo y linea existen en la BD real: si algo falla se informa, no se guarda a medias
    const payload: Record<string, unknown> = {
      nombre: categoria.nombre?.trim(),
      descripcion: categoria.descripcion?.trim() || null,
      modo_manejo: categoria.modo_manejo || 'PALETIZADO',
      linea: categoria.linea || 'ALMACEN',
      activo: categoria.activo !== false
    }

    const consulta = categoria.id_categoria
      ? supabase.from('categoria').update(payload).eq('id_categoria', categoria.id_categoria)
      : supabase.from('categoria').insert(payload)
    const { data, error } = await consulta.select().single()

    if (error) {
      if (error.code === '23505') throw new Error('Ya existe una categoría con ese nombre.')
      throw new Error(`No se pudo guardar la categoría: ${error.message}`)
    }
    return data as Category
  }

  async cambiarEstado(idCategoria: number | string, activo: boolean): Promise<void> {
    const { error } = await supabase
      .from('categoria')
      .update({ activo })
      .eq('id_categoria', idCategoria)

    if (error) {
      throw new Error(`Error al actualizar estado de categoría: ${error.message}`)
    }
  }
}

export const categoriaRepository = new SupabaseCategoriaRepository()
