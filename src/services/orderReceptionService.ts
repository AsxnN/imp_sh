import { supabase } from '../lib/supabase'
import { containerService } from './containerService'
import { packingListService, type OrderPackingPlan } from './packingListService'
import type { OrderReceptionState, ReceivedPalletLog } from '../types/receptions'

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

export const orderReceptionService = {
  /** Estado de la recepción de una orden, leído de la base. */
  async getOrderReceptionState(id_orden: number): Promise<OrderReceptionState> {
    const [ordRes, lectRes] = await Promise.all([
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
        .order('leido_en', { ascending: true })
    ])

    if (ordRes.error) throw new Error(mensaje(ordRes.error, 'No se pudo leer la orden.'))
    if (lectRes.error) throw new Error(mensaje(lectRes.error, 'No se pudieron leer las paletas recibidas.'))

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
      codigos_liberados: [],
      estado_recepcion: ord.estado === 'RECIBIDA' ? 'LIQUIDADA' : paletas.length > 0 ? 'EN_CURSO' : 'PENDIENTE',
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
  }): Promise<{ uid_tag: string; cajas: number; unidades: number }> {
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
    const r = data as { uid_tag: string; cajas: number; unidades: number }
    return { uid_tag: r.uid_tag, cajas: Number(r.cajas) || 0, unidades: Number(r.unidades) || 0 }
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
