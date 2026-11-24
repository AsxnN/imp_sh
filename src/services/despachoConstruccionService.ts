import { supabase } from '../lib/supabase'

/** Producto de construcción con lo que hay en un almacén. */
export type ProductoConstruccion = {
  id_producto: number
  sku: string
  nombre: string
  categoria: string
  modo: 'PICKING_CAJA' | 'PALETIZADO' | 'SUELTO_CAMPO'
  unidadesPorEmpaque: number
  tipoEmpaque: string
  disponible: number
  /** Paletizado: paletas activas en el orden en que se descuentan (primero el pucho, luego las más antiguas) */
  paletas: { uid_tag: string; tipo: 'COMPLETO' | 'PUCHO'; unidades: number }[]
}

export type DespachoResumen = {
  id_despacho: number
  codigo: string
  fecha_despacho: string
  documento_ref: string | null
  observacion: string | null
  total_lineas: number
  total_unidades: number
  created_at: string
  agencia: { id_agencia: number; nombre: string; direccion: string | null } | null
  almacen: { nombre: string } | null
  usuario: { nombre_completo: string | null } | null
  detalle: { cantidad: number; producto: { sku: string; nombre: string } | null }[]
}

export type ResultadoDespacho = {
  codigo: string
  agencia: string
  total_lineas: number
  total_unidades: number
  repetido?: boolean
}

type Uno<T> = T | T[] | null
const uno = <T,>(v: Uno<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v)

function mensaje(error: { code?: string; message: string }) {
  if (error.code === '42501') return 'Tu rol no puede registrar despachos de construcción.'
  return error.message
}

export const despachoConstruccionService = {
  async productosConStock(idAlmacen: number): Promise<ProductoConstruccion[]> {
    const { data, error } = await supabase
      .from('producto')
      .select(
        'id_producto, sku, nombre, categoria!inner ( nombre, linea, modo_manejo ), regla_empaque ( unidades_por_caja, tipo_empaque )'
      )
      .eq('activo', true)
      .eq('categoria.linea', 'CONSTRUCCION')
      .order('nombre')
    if (error) throw new Error(mensaje(error))

    type Fila = {
      id_producto: number
      sku: string
      nombre: string
      categoria: Uno<{ nombre: string; modo_manejo: string }>
      regla_empaque: Uno<{ unidades_por_caja: number | null; tipo_empaque: string | null }>
    }
    const productos = ((data ?? []) as unknown as Fila[])
      .map((p) => ({ p, cat: uno(p.categoria), regla: uno(p.regla_empaque) }))
      .filter(({ cat }) => ['PICKING_CAJA', 'PALETIZADO', 'SUELTO_CAMPO'].includes(cat?.modo_manejo ?? ''))
    if (productos.length === 0) return []
    const ids = productos.map(({ p }) => p.id_producto)

    const [inv, pal] = await Promise.all([
      supabase.from('inventario').select('id_producto, stock_real').eq('id_almacen', idAlmacen).in('id_producto', ids),
      supabase
        .from('etiqueta_rfid')
        .select('id_producto, uid_tag, tipo_paleta, cantidad_actual, fecha_enrolamiento, id_etiqueta')
        .eq('id_almacen_actual', idAlmacen)
        .eq('estado', 'ACTIVA')
        .in('id_producto', ids)
    ])
    if (inv.error) throw new Error(mensaje(inv.error))
    if (pal.error) throw new Error(mensaje(pal.error))

    const stock = new Map((inv.data ?? []).map((r) => [Number(r.id_producto), Number(r.stock_real) || 0]))
    type Paleta = {
      id_producto: number
      uid_tag: string
      tipo_paleta: 'COMPLETO' | 'PUCHO'
      cantidad_actual: number
      fecha_enrolamiento: string | null
      id_etiqueta: number
    }
    // Mismo orden que la base: primero el pucho, luego las más antiguas (sin fecha al final)
    const SIN_FECHA = '9999'
    const paletas = ((pal.data ?? []) as Paleta[]).sort(
      (a, b) =>
        Number(b.tipo_paleta === 'PUCHO') - Number(a.tipo_paleta === 'PUCHO') ||
        (a.fecha_enrolamiento ?? SIN_FECHA).localeCompare(b.fecha_enrolamiento ?? SIN_FECHA) ||
        a.id_etiqueta - b.id_etiqueta
    )

    return productos.map(({ p, cat, regla }) => {
      const modo = cat!.modo_manejo as ProductoConstruccion['modo']
      const propias = paletas
        .filter((x) => Number(x.id_producto) === p.id_producto)
        .map((x) => ({ uid_tag: x.uid_tag, tipo: x.tipo_paleta, unidades: Number(x.cantidad_actual) || 0 }))
      return {
        id_producto: p.id_producto,
        sku: p.sku,
        nombre: p.nombre,
        categoria: cat?.nombre ?? '',
        modo,
        // Suelto en campo no tiene empaque: se cuenta por unidad
        unidadesPorEmpaque: modo === 'SUELTO_CAMPO' ? 1 : Math.max(1, Number(regla?.unidades_por_caja) || 1),
        tipoEmpaque: regla?.tipo_empaque || 'CAJA',
        // Igual que la base: por caja y suelto manda el conteo; paletizado, lo que hay en paletas activas
        disponible:
          modo === 'PALETIZADO' ? propias.reduce((a, x) => a + x.unidades, 0) : stock.get(p.id_producto) ?? 0,
        paletas: propias
      }
    })
  },

  async registrar(datos: {
    idAlmacen: number
    idAgencia: number
    lineas: { id_producto: number; cantidad: number }[]
    fecha: string
    documento: string
    observacion: string
    clave: string
  }): Promise<ResultadoDespacho> {
    const { data, error } = await supabase.rpc('registrar_despacho_construccion', {
      p_id_almacen: datos.idAlmacen,
      p_id_agencia: datos.idAgencia,
      p_lineas: datos.lineas,
      p_fecha: datos.fecha,
      p_documento: datos.documento.trim() || null,
      p_observacion: datos.observacion.trim() || null,
      p_idempotency_key: datos.clave
    })
    if (error) throw new Error(mensaje(error))
    return data as ResultadoDespacho
  },

  async historial(idAlmacen: number, desde: string, hasta: string): Promise<DespachoResumen[]> {
    const { data, error } = await supabase
      .from('despacho_construccion')
      .select(
        `id_despacho, codigo, fecha_despacho, documento_ref, observacion, total_lineas, total_unidades, created_at,
         agencia ( id_agencia, nombre, direccion ),
         almacen ( nombre ),
         usuario ( nombre_completo ),
         detalle:despacho_construccion_detalle ( cantidad, producto ( sku, nombre ) )`
      )
      .eq('id_almacen', idAlmacen)
      .gte('fecha_despacho', desde)
      .lte('fecha_despacho', hasta)
      .order('fecha_despacho', { ascending: false })
      .order('id_despacho', { ascending: false })
      .limit(500)
    if (error) throw new Error(mensaje(error))
    return ((data ?? []) as unknown as (Omit<DespachoResumen, 'agencia' | 'almacen' | 'usuario' | 'detalle'> & {
      agencia: Uno<DespachoResumen['agencia']>
      almacen: Uno<DespachoResumen['almacen']>
      usuario: Uno<DespachoResumen['usuario']>
      detalle: { cantidad: number; producto: Uno<{ sku: string; nombre: string }> }[]
    })[]).map((d) => ({
      ...d,
      total_unidades: Number(d.total_unidades) || 0,
      agencia: uno(d.agencia),
      almacen: uno(d.almacen),
      usuario: uno(d.usuario),
      detalle: (d.detalle ?? []).map((l) => ({ cantidad: Number(l.cantidad) || 0, producto: uno(l.producto) }))
    }))
  }
}

/** Fecha de hoy en Perú, AAAA-MM-DD (la misma que usa la base para rechazar fechas futuras). */
export function hoyLima(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date())
}
