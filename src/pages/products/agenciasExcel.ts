import * as XLSX from 'xlsx'
import { claveAgencia, limpiarTexto, normalizarTipo, type Agencia, type TipoOperacion } from '../../services/agenciaService'

export const EXTENSIONES_AGENCIAS = ['.xlsx', '.xls', '.csv']

export type HojaLeida = {
  hoja: string
  encabezados: string[]
  /** Filas de datos con su número de fila en Excel (las filas en blanco no se cuentan) */
  filas: { fila: number; celdas: string[] }[]
  colNombre: number
  colDireccion: number | null
  colTipo: number | null
}

export type EstadoFila = 'nueva' | 'actualiza' | 'reactiva' | 'igual' | 'repetida' | 'vacia'

export type FilaRevisada = {
  fila: number
  nombre: string
  direccion: string
  /** Tipo reconocido en el archivo (null si la celda está vacía o no es un tipo válido) */
  tipo: TipoOperacion | null
  estado: EstadoFila
  direccionAnterior: string | null
  /** Tipo guardado antes, solo cuando el archivo lo cambia */
  tipoAnterior: TipoOperacion | null | undefined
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
  const iTipo = buscar(/tipo|operaci/)
  let iNom = buscar(/agencia|nombre|name|sede|sucursal/)
  if (iNom < 0 || iNom === iDir || iNom === iTipo) iNom = encabezados.findIndex((_, i) => i !== iDir && i !== iTipo)

  return {
    hoja,
    encabezados,
    filas: datos.map((f) => ({ fila: f.fila, celdas: Array.from({ length: ancho }, (_, i) => f.celdas[i] ?? '') })),
    colNombre: Math.max(0, iNom),
    colDireccion: iDir >= 0 ? iDir : null,
    colTipo: iTipo >= 0 && iTipo !== iNom && iTipo !== iDir ? iTipo : null
  }
}

/** Compara cada fila con las agencias guardadas, con la misma regla que aplica la base. */
export function revisarFilas(
  hoja: HojaLeida,
  colNombre: number,
  colDireccion: number | null,
  colTipo: number | null,
  existentes: Agencia[]
): FilaRevisada[] {
  const porClave = new Map(existentes.map((a) => [claveAgencia(a.nombre), a]))
  const vistas = new Set<string>()
  return hoja.filas.map(({ fila, celdas }) => {
    const nombre = limpiarTexto(celdas[colNombre])
    const direccion = colDireccion === null ? '' : limpiarTexto(celdas[colDireccion])
    const tipo = colTipo === null ? null : normalizarTipo(celdas[colTipo])
    const base = { fila, nombre, direccion, tipo, direccionAnterior: null, tipoAnterior: undefined }
    if (!nombre) return { ...base, estado: 'vacia' as const }
    const clave = claveAgencia(nombre)
    if (vistas.has(clave)) return { ...base, estado: 'repetida' as const }
    vistas.add(clave)
    const actual = porClave.get(clave)
    if (!actual) return { ...base, estado: 'nueva' as const }
    const cambiaDireccion = direccion !== '' && direccion !== (actual.direccion ?? '')
    // Una celda de tipo vacía no borra el tipo guardado (igual que la dirección)
    const cambiaTipo = tipo !== null && tipo !== actual.tipo_operacion
    const estado: EstadoFila = !actual.activo ? 'reactiva' : cambiaDireccion || cambiaTipo ? 'actualiza' : 'igual'
    return {
      ...base,
      estado,
      direccionAnterior: actual.direccion,
      tipoAnterior: cambiaTipo ? actual.tipo_operacion : undefined
    }
  })
}
