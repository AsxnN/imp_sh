import * as XLSX from 'xlsx'
import { etiquetaTipo, TIPOS_AVANCE, type Avance, type Envio } from '../../services/coolerService'

const fecha = (iso: string) => {
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

const hora = (ts: string) =>
  new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' }).format(new Date(ts))

function hoja(filas: (string | number)[][], anchos: number[]) {
  const ws = XLSX.utils.aoa_to_sheet(filas)
  ws['!cols'] = anchos.map((wch) => ({ wch }))
  if (filas.length > 1) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: filas.length - 1, c: anchos.length - 1 } }) }
  return ws
}

/**
 * Libro con 3 hojas: Resumen, Avance del taller y Envíos.
 * En el detalle va una fila por código, para poder filtrar y buscar en Excel.
 */
export function descargarCoolersExcel(avances: Avance[], envios: Envio[], desde: string, hasta: string) {
  const libro = XLSX.utils.book_new()
  const suma = (xs: { total_coolers: number }[]) => xs.reduce((a, x) => a + x.total_coolers, 0)

  // Resumen
  const porAgencia = new Map<string, { envios: number; coolers: number }>()
  for (const e of envios) {
    const k = e.agencia?.nombre ?? 'Sin agencia'
    const v = porAgencia.get(k) ?? { envios: 0, coolers: 0 }
    v.envios += 1
    v.coolers += e.total_coolers
    porAgencia.set(k, v)
  }
  const resumen: (string | number)[][] = [
    ['Coolers', `Del ${fecha(desde)} al ${fecha(hasta)}`],
    [],
    ['Avance del taller', 'Coolers'],
    ...TIPOS_AVANCE.map((t) => [t.label, suma(avances.filter((a) => a.tipo === t.id))]),
    ['Total avanzados', suma(avances)],
    [],
    ['Envíos por agencia', 'Envíos', 'Coolers'],
    ...[...porAgencia.entries()].sort((a, b) => b[1].coolers - a[1].coolers).map(([n, v]) => [n, v.envios, v.coolers]),
    ['Total enviados', envios.length, suma(envios)]
  ]
  const wsResumen = XLSX.utils.aoa_to_sheet(resumen)
  wsResumen['!cols'] = [{ wch: 34 }, { wch: 24 }, { wch: 10 }]
  XLSX.utils.book_append_sheet(libro, wsResumen, 'Resumen')

  // Avance del taller: una fila por código
  const filasTaller: (string | number)[][] = [['Fecha', 'Hora de registro', 'Trabajo', 'Código', 'Observación', 'Registró']]
  for (const a of [...avances].reverse()) {
    for (const c of a.codigos) {
      filasTaller.push([fecha(a.fecha), hora(a.created_at), etiquetaTipo(a.tipo), c, a.observacion ?? '', a.usuario?.nombre_completo ?? ''])
    }
  }
  XLSX.utils.book_append_sheet(libro, hoja(filasTaller, [12, 16, 24, 14, 36, 26]), 'Avance del taller')

  // Envíos: una fila por código
  const filasEnvios: (string | number)[][] = [
    ['Envío', 'Fecha', 'Agencia', 'Dirección', 'Código', 'Fotos', 'Observación', 'Registró']
  ]
  for (const e of [...envios].reverse()) {
    for (const c of e.codigos) {
      filasEnvios.push([
        e.codigo,
        fecha(e.fecha_envio),
        e.agencia?.nombre ?? '',
        e.agencia?.direccion ?? '',
        c,
        e.fotos.length,
        e.observacion ?? '',
        e.usuario?.nombre_completo ?? ''
      ])
    }
  }
  XLSX.utils.book_append_sheet(libro, hoja(filasEnvios, [16, 12, 30, 36, 14, 7, 36, 26]), 'Envíos')

  XLSX.writeFile(libro, `coolers_${desde}_a_${hasta}.xlsx`)
}
