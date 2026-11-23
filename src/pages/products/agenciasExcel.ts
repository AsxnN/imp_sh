import * as XLSX from 'xlsx'
import { claveAgencia, limpiarTexto, type Agencia } from '../../services/agenciaService'

export const EXTENSIONES_AGENCIAS = ['.xlsx', '.xls', '.csv']

export type HojaLeida = {
  hoja: string
  encabezados: string[]
  /** Filas de datos con su número de fila en Excel (las filas en blanco no se cuentan) */
  filas: { fila: number; celdas: string[] }[]
  colNombre: number
  colDireccion: number | null
}

export type EstadoFila = 'nueva' | 'actualiza' | 'reactiva' | 'igual' | 'repetida' | 'vacia'

export type FilaRevisada = {
  fila: number
  nombre: string
  direccion: string
  estado: EstadoFila
  direccionAnterior: string | null
}

/** Un .csv puede venir en UTF-8 o en la codificación de Excel en Windows (tildes y ñ). */
async function leerLibro(archivo: File) {
  const bytes = await archivo.arrayBuffer()
  if (!archivo.name.toLowerCase().endsWith('.csv')) return XLSX.read(bytes, { type: 'array' })
  let texto: string
  try {
    texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    texto = new TextDecoder('windows-1252').decode(bytes)
  }
  // TextDecoder ya quita la marca BOM que Excel pone al inicio de un CSV UTF-8
  return XLSX.read(texto, { type: 'string' })
}

/** Lee la primera hoja; la primera fila con datos se toma como encabezado. */
export async function leerHojaAgencias(archivo: File): Promise<HojaLeida> {
  const libro = await leerLibro(archivo)
  const hoja = libro.SheetNames[0]
  if (!hoja) throw new Error('El archivo no tiene hojas.')
  const matriz = XLSX.utils.sheet_to_json<unknown[]>(libro.Sheets[hoja], {
    header: 1,
    defval: '',
    raw: false,
    blankrows: true
  })
  const todas = matriz.map((f, i) => ({ fila: i + 1, celdas: f.map(limpiarTexto) }))
  const conDatos = todas.filter((f) => f.celdas.some((c) => c !== ''))
  if (conDatos.length === 0) throw new Error('La hoja está vacía.')

  const [encabezado, ...datos] = conDatos
  if (datos.length === 0) throw new Error('El archivo solo tiene el encabezado: no trae agencias.')

  const ancho = Math.max(...conDatos.map((f) => f.celdas.length))
  const encabezados = Array.from(
    { length: ancho },
    (_, i) => encabezado.celdas[i] || `Columna ${XLSX.utils.encode_col(i)}`
  )

  const buscar = (re: RegExp) => encabezados.findIndex((h) => re.test(h.toLowerCase()))
  const iDir = buscar(/direcc|domicilio|ubicaci/)
  let iNom = buscar(/agencia|nombre|sede|sucursal/)
  if (iNom < 0 || iNom === iDir) iNom = encabezados.findIndex((_, i) => i !== iDir)

  return {
    hoja,
    encabezados,
    filas: datos.map((f) => ({ fila: f.fila, celdas: Array.from({ length: ancho }, (_, i) => f.celdas[i] ?? '') })),
    colNombre: Math.max(0, iNom),
    colDireccion: iDir >= 0 ? iDir : null
  }
}

/** Compara cada fila con las agencias guardadas, con la misma regla que aplica la base. */
export function revisarFilas(
  hoja: HojaLeida,
  colNombre: number,
  colDireccion: number | null,
  existentes: Agencia[]
): FilaRevisada[] {
  const porClave = new Map(existentes.map((a) => [claveAgencia(a.nombre), a]))
  const vistas = new Set<string>()
  return hoja.filas.map(({ fila, celdas }) => {
    const nombre = limpiarTexto(celdas[colNombre])
    const direccion = colDireccion === null ? '' : limpiarTexto(celdas[colDireccion])
    const base = { fila, nombre, direccion, direccionAnterior: null }
    if (!nombre) return { ...base, estado: 'vacia' as const }
    const clave = claveAgencia(nombre)
    if (vistas.has(clave)) return { ...base, estado: 'repetida' as const }
    vistas.add(clave)
    const actual = porClave.get(clave)
    if (!actual) return { ...base, estado: 'nueva' as const }
    const cambiaDireccion = direccion !== '' && direccion !== (actual.direccion ?? '')
    const estado: EstadoFila = !actual.activo ? 'reactiva' : cambiaDireccion ? 'actualiza' : 'igual'
    return { ...base, estado, direccionAnterior: actual.direccion }
  })
}
