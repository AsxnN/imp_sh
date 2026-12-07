import { supabase } from '../lib/supabase'
import { containerService } from './containerService'
import { packingListService, type OrderPackingPlan } from './packingListService'
import type { OrderReceptionState, ReceivedItemLog, ReceivedPalletLog } from '../types/receptions'

/**
 * Recepción de una orden, guardada en Supabase (migración 202611190002):
 *   orden_importacion (contenedor, dictamen, quién liquidó)
 *     ← sesion_recepcion (orden + producto + almacén)
 *       ← recepcion_lectura (cada paleta: tag, cajas, unidades)
 *         → etiqueta_rfid / inventario / movimiento (con id_sesion)
 * Todo cambio pasa por funciones de la base que validan y hacen todo o nada.
 */

type LecturaRow = {
  uid_tag: string
  tipo_carga: 'COMPLETO' | 'PUCHO'
  cantidad_paquetes: number
  cantidad_unidades: number
  leido_en: string
  id_contenedor: number | null
  sesion_recepcion: { id_orden: number; id_producto: number; producto: { sku: string } | null } | null
}

const fechaHora = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : undefined

/** Mensaje de la base sin el prefijo técnico de PostgREST. */
const mensaje = (err: { message?: string } | null | undefined, porDefecto: string) =>
  (err?.message ?? porDefecto).replace(/^.*?ERROR:\s*/i, '')

/** Paleta tocada al ingresar un excedente: el pucho al que se unió o una paleta nueva con tag de contingencia */
export interface ExcessPallet {
  uid_tag: string
  cajas: number
  unidades: number
  tipo: 'COMPLETO' | 'PUCHO'
  unido: boolean
}

export interface ExcessRecord {
  id_excedente: number
  id_producto: number
  cajas: number
  unidades: number
  estado: 'INGRESADO' | 'PENDIENTE_ERP'
  tags: string[]
  fecha: string
  notas: string | null
}

type ItemRow = {
  id_item: number
  modo: ReceivedItemLog['modo']
  cajas: number
  unidades_sueltas: number
  cantidad: number
  numero_serie: string | null
  leido_en: string
  sesion_recepcion: { id_orden: number; id_producto: number; producto: { sku: string } | null } | null
}

/** Avance por producto sumando paletas e ingresos sin paleta */
export function resumenRecibido(state: OrderReceptionState) {
  const map = new Map<number, { unidades: number; cajas: number; paletas: number; ingresos: number }>()
  const base = (id: number) => map.get(id) ?? { unidades: 0, cajas: 0, paletas: 0, ingresos: 0 }
  for (const p of state.paletas_recibidas) {
    const prev = base(p.id_producto)
    map.set(p.id_producto, { ...prev, unidades: prev.unidades + p.unidades, cajas: prev.cajas + p.cajas, paletas: prev.paletas + 1 })
  }
  for (const i of state.items_recibidos ?? []) {
    const prev = base(i.id_producto)
    map.set(i.id_producto, { ...prev, unidades: prev.unidades + i.cantidad, cajas: prev.cajas + i.cajas, ingresos: prev.ingresos + 1 })
  }
  return map
}

export const orderReceptionService = {
  /** Estado de la recepción de una orden, leído de la base. */
  async getOrderReceptionState(id_orden: number): Promise<OrderReceptionState> {
    const [ordRes, lectRes, itemRes] = await Promise.all([
      supabase
        .from('orden_importacion')
        .select(
          'estado, numero_contenedor_recepcion, id_contenedor_recepcion, dictamen_recepcion, observaciones_recepcion, fecha_recepcion'
        )
        .eq('id_orden', id_orden)
        .single(),
      supabase
        .from('recepcion_lectura')
        .select(
          'uid_tag, tipo_carga, cantidad_paquetes, cantidad_unidades, leido_en, id_contenedor, sesion_recepcion!inner ( id_orden, id_producto, producto ( sku ) )'
        )
        .eq('sesion_recepcion.id_orden', id_orden)
        .eq('valido', true)
        .order('leido_en', { ascending: true }),
      supabase
        .from('recepcion_item')
        .select(
          'id_item, modo, cajas, unidades_sueltas, cantidad, numero_serie, leido_en, sesion_recepcion!inner ( id_orden, id_producto, producto ( sku ) )'
        )
        .eq('sesion_recepcion.id_orden', id_orden)
        .order('leido_en', { ascending: true })
    ])

    if (ordRes.error) throw new Error(mensaje(ordRes.error, 'No se pudo leer la orden.'))
    if (lectRes.error) throw new Error(mensaje(lectRes.error, 'No se pudieron leer las paletas recibidas.'))
    if (itemRes.error) throw new Error(mensaje(itemRes.error, 'No se pudo leer lo recibido sin paleta.'))

    const items: ReceivedItemLog[] = ((itemRes.data ?? []) as unknown as ItemRow[]).map((i) => ({
      id_item: Number(i.id_item),
      id_producto: Number(i.sesion_recepcion?.id_producto),
      sku: i.sesion_recepcion?.producto?.sku ?? '',
      modo: i.modo,
      cajas: Number(i.cajas) || 0,
      unidades_sueltas: Number(i.unidades_sueltas) || 0,
      cantidad: Number(i.cantidad) || 0,
      numero_serie: i.numero_serie,
      fecha_hora: fechaHora(i.leido_en) ?? ''
    }))

    const ord = ordRes.data as {
      estado: string
      numero_contenedor_recepcion: string | null
      id_contenedor_recepcion: number | null
      dictamen_recepcion: 'COMPLETA' | 'FALTANTES' | 'SOBRANTES' | null
      observaciones_recepcion: string | null
      fecha_recepcion: string | null
    }

    const paletas: ReceivedPalletLog[] = ((lectRes.data ?? []) as unknown as LecturaRow[]).map((l) => ({
      uid_tag: l.uid_tag,
      id_producto: Number(l.sesion_recepcion?.id_producto),
      sku: l.sesion_recepcion?.producto?.sku ?? '',
      tipo: l.tipo_carga,
      cajas: Number(l.cantidad_paquetes) || 0,
      unidades: Number(l.cantidad_unidades) || 0,
      id_contenedor: l.id_contenedor,
      numero_contenedor: ord.numero_contenedor_recepcion ?? undefined,
      fecha_hora: fechaHora(l.leido_en) ?? '',
      estado: 'EN_ALMACEN'
    }))

    return {
      id_contenedor_seleccionado: ord.id_contenedor_recepcion,
      numero_contenedor_seleccionado: ord.numero_contenedor_recepcion ?? '',
      contenedor_confirmado: Boolean(ord.numero_contenedor_recepcion),
      paletas_recibidas: paletas,
      items_recibidos: items,
      codigos_liberados: [],
      estado_recepcion: ord.estado === 'RECIBIDA' ? 'LIQUIDADA' : paletas.length + items.length > 0 ? 'EN_CURSO' : 'PENDIENTE',
      dictamen: ord.dictamen_recepcion ?? undefined,
      observaciones_liquidacion: ord.observaciones_recepcion ?? undefined,
      fecha_liquidacion: fechaHora(ord.fecha_recepcion)
    }
  },

  /** Liga a la orden el contenedor que se descarga. */
  async linkContainer(id_orden: number, numero_contenedor: string, id_contenedor?: number | null): Promise<void> {
    const { error } = await supabase.rpc('vincular_contenedor_recepcion', {
      p_id_orden: id_orden,
      p_numero_contenedor: numero_contenedor,
      p_id_contenedor: id_contenedor ?? null
    })
    if (error) throw new Error(mensaje(error, 'No se pudo vincular el contenedor.'))
  },

  /** Registra una paleta recibida: paleta, stock, kardex y lectura en una sola operación. */
  async recordPalletReception(params: {
    id_orden: number
    id_almacen: number
    id_producto: number
    uid_tag: string
    tipo: 'COMPLETO' | 'PUCHO'
    cajas: number
  }): Promise<{ uid_tag: string; cajas: number; unidades: number; unido_a: string | null; completada: boolean }> {
    const { data, error } = await supabase.rpc('registrar_paleta_recepcion', {
      p_id_orden: params.id_orden,
      p_id_producto: params.id_producto,
      p_id_almacen: params.id_almacen,
      p_uid_tag: params.uid_tag.trim().toUpperCase(),
      p_tipo_paleta: params.tipo,
      // En paleta completa la base usa la regla de empaque; en pucho, las cajas indicadas
      p_empaques: params.tipo === 'PUCHO' ? params.cajas : null,
      p_unidades_sueltas: 0
    })
    if (error) throw new Error(mensaje(error, 'No se pudo registrar la paleta.'))
    // Si ya había un pucho en el almacén, la base une las cajas con él (unido_a) y puede completarlo
    const r = data as { uid_tag: string; cajas: number; unidades: number; unido_a?: string | null; completada?: boolean }
    return {
      uid_tag: r.uid_tag,
      cajas: Number(r.cajas) || 0,
      unidades: Number(r.unidades) || 0,
      unido_a: r.unido_a ?? null,
      completada: Boolean(r.completada)
    }
  },

  /**
   * Ingreso de un producto sin paleta con tag: por caja (cajas + sueltas), serializado (un equipo por número
   * de serie) o suelto en campo (cantidad entera). Entra al stock y queda en la sesión de la orden.
   */
  async recordItemReception(params: {
    id_orden: number
    id_almacen: number
    id_producto: number
    datos: { cajas?: number; unidades_sueltas?: number; numero_serie?: string; cantidad?: number }
  }): Promise<{ cantidad: number; cajas: number; unidades_sueltas: number; numero_serie: string | null; detalle: string }> {
    const { data, error } = await supabase.rpc('registrar_item_recepcion', {
      p_id_orden: params.id_orden,
      p_id_producto: params.id_producto,
      p_id_almacen: params.id_almacen,
      p_datos: params.datos
    })
    if (error) throw new Error(mensaje(error, 'No se pudo registrar el ingreso.'))
    const r = data as { cantidad: number; cajas: number; unidades_sueltas: number; numero_serie: string | null; detalle: string }
    return {
      cantidad: Number(r.cantidad) || 0,
      cajas: Number(r.cajas) || 0,
      unidades_sueltas: Number(r.unidades_sueltas) || 0,
      numero_serie: r.numero_serie ?? null,
      detalle: r.detalle ?? ''
    }
  },

  /**
   * Excedente que llegó en el contenedor. ingresar=true: se sube al ERP ahora y entra al stock uniéndose al pucho
   * del almacén (las paletas o el pucho nuevo toman tags de contingencia). ingresar=false: solo se anota; el stock
   * se suma después desde Inventario > Ingresar.
   */
  async registerExcess(params: {
    id_orden: number
    id_almacen: number
    id_producto: number
    cajas: number
    ingresar: boolean
    tags: string[]
    notas?: string
  }): Promise<{ estado: 'INGRESADO' | 'PENDIENTE_ERP'; cajas: number; unidades: number; tags_usados: string[]; paletas: ExcessPallet[] }> {
    const { data, error } = await supabase.rpc('registrar_excedente_recepcion', {
      p_id_orden: params.id_orden,
      p_id_producto: params.id_producto,
      p_id_almacen: params.id_almacen,
      p_cajas: params.cajas,
      p_ingresar: params.ingresar,
      p_tags: params.tags,
      p_notas: params.notas ?? null
    })
    if (error) throw new Error(mensaje(error, 'No se pudo registrar el excedente.'))
    const r = data as { estado: 'INGRESADO' | 'PENDIENTE_ERP'; cajas: number; unidades: number; tags_usados?: string[]; paletas?: ExcessPallet[] }
    return {
      estado: r.estado,
      cajas: Number(r.cajas) || 0,
      unidades: Number(r.unidades) || 0,
      tags_usados: r.tags_usados ?? [],
      paletas: r.paletas ?? []
    }
  },

  /** Excedentes anotados en la orden (ingresados o pendientes de subir al ERP). */
  async listExcess(idOrden: number): Promise<ExcessRecord[]> {
    const { data, error } = await supabase
      .from('excedente_recepcion')
      .select('id_excedente, id_producto, cajas, unidades, estado, tags, fecha, notas')
      .eq('id_orden', idOrden)
      .order('fecha', { ascending: true })
    if (error) throw new Error(mensaje(error, 'No se pudieron leer los excedentes.'))
    return (data ?? []).map((r: any) => ({
      id_excedente: Number(r.id_excedente),
      id_producto: Number(r.id_producto),
      cajas: Number(r.cajas) || 0,
      unidades: Number(r.unidades) || 0,
      estado: r.estado,
      tags: r.tags ?? [],
      fecha: r.fecha,
      notas: r.notas ?? null
    }))
  },

  /** Liquida la orden: la pasa a recibida, guarda el dictamen y libera los tags sin usar. */
  async liquidateOrderReception(params: {
    id_orden: number
    numero_orden: string
    dictamen: 'COMPLETA' | 'FALTANTES' | 'SOBRANTES'
    observaciones: string
    codigosALiberar: string[]
    id_contenedor?: number | null
    packingPlan: OrderPackingPlan | null
  }): Promise<void> {
    const { error } = await supabase.rpc('liquidar_recepcion_orden', {
      p_id_orden: params.id_orden,
      p_dictamen: params.dictamen,
      p_observaciones: params.observaciones
    })
    if (error) throw new Error(mensaje(error, 'No se pudo liquidar la orden.'))

    // Los tags reservados que no se usaron quedan libres para otras órdenes
    if (params.packingPlan && params.codigosALiberar.length > 0) {
      const updatedPlan = packingListService.liberateCodesInPlan(params.packingPlan, params.codigosALiberar)
      await packingListService.savePackingPlanToOrder(params.numero_orden, updatedPlan)
    }

    // Contenedores (MOD-07) aún vive en el navegador: se marca descargado allí también
    if (params.id_contenedor) {
      try {
        await containerService.updateContainer(params.id_contenedor, { estado: 'DESCARGADO' })
      } catch {
        // Si no existe en el registro local no hay nada que actualizar
      }
    }
  }
}
