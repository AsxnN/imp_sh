import {
  FUNCIONES_EXCEL,
  RE_FUNCION_EXCEL,
  projectionFormulaEngine,
  type FormulaEvaluationContext
} from '../../services/projectionFormulaEngine'
import type { ColumnDisplayFormat, ProjectionTemplate, StandardColumnId } from '../../types/projections'

/**
 * Encabezados de una plantilla de proyección.
 * Las columnas "del sistema" (stock mínimo, compra…) existen siempre en el motor; una plantilla las "agrega"
 * cuando les pone fórmula o las muestra. Las propias son cálculos libres (Estado, Cajas a pedir…).
 */

export type FormulaKey =
  | 'formula_stock_min'
  | 'formula_seguridad'
  | 'formula_stock_min_f'
  | 'formula_stock_redondeado'
  | 'formula_compra'
  | 'formula_meses_duracion'

export interface Fija {
  id: StandardColumnId
  nombre: string
  token: string
  campo: FormulaKey
  /** Qué representa, en palabras del usuario. */
  ayuda: string
  /** Si la fórmula puede quedar vacía: qué calcula el sistema solo. */
  auto?: string
  /** Otros nombres con que el motor reconoce esta columna. */
  alias: string[]
}

/** En este orden calcula el motor: una columna solo puede usar las anteriores. Las propias van después de todas. */
export const FIJAS: Fija[] = [
  {
    id: 'stock_min',
    nombre: 'Stock mínimo',
    token: 'STOCK_MIN',
    campo: 'formula_stock_min',
    ayuda: 'Lo mínimo que debe haber en el almacén.',
    alias: []
  },
  {
    id: 'seguridad',
    nombre: 'Stock de seguridad',
    token: 'SEG',
    campo: 'formula_seguridad',
    ayuda: 'Colchón para retrasos o picos de consumo.',
    alias: ['SEGURIDAD']
  },
  {
    id: 'stock_min_f',
    nombre: 'Mínimo final',
    token: 'STOCK_MIN_F',
    campo: 'formula_stock_min_f',
    ayuda: 'Mínimo con la seguridad incluida; en Store es el punto de reorden.',
    alias: ['STOCK_FINAL']
  },
  {
    id: 'stock_min_redondeado',
    nombre: 'Stock objetivo',
    token: 'STOCK_REDONDEADO',
    campo: 'formula_stock_redondeado',
    ayuda: 'Hasta dónde se quiere llenar el stock.',
    auto: 'Si la dejas vacía, redondea el mínimo final hacia arriba a centenas o millares.',
    alias: ['STOCK_RED']
  },
  {
    id: 'compra_sugerida',
    nombre: 'Cantidad a comprar',
    token: 'COMPRA_SUGERIDA',
    campo: 'formula_compra',
    ayuda: 'Es la que pasa a la aprobación, la OC del ERP y el packing list.',
    alias: ['COMPRA']
  },
  {
    id: 'meses_duracion',
    nombre: 'Duración del stock',
    token: 'MESES_DURACION',
    campo: 'formula_meses_duracion',
    ayuda: 'Cuántos meses alcanza el stock (con fecha de quiebre).',
    auto: 'Si la dejas vacía, divide el stock real entre el promedio mensual.',
    alias: ['DURACION']
  }
]

/** Datos de cada fila que cualquier fórmula puede usar. */
export const BASE = ['PROM_MEN', 'PROM_EXACTO', 'STOCK_REAL', 'LEAD_TIME', 'LEAD_TIME_DIAS', 'FACTOR_COMPRA', 'SEGURIDAD_PCT', 'DIAS_MES', 'CATEGORIA']
const BASE_ALIAS = ['PROM_FINAL', 'PROMEDIO', 'STOCK', 'LEAD_TIME_MESES', 'FACTOR', 'DIAS_POR_MES']
export const FUNCIONES = ['SI', 'IF', ...Object.keys(FUNCIONES_EXCEL).filter((f) => !f.includes('.'))]

/** Nombres que una columna propia no puede usar como variable. */
export const RESERVADAS = new Set([...BASE, ...BASE_ALIAS, ...FUNCIONES, ...FIJAS.flatMap((f) => [f.token, ...f.alias])])

export type Rol = StandardColumnId | 'propia'

export interface Encabezado {
  /** id de la columna del sistema o de la columna propia */
  clave: string
  rol: Rol
  nombre: string
  variable: string
  formula: string
  formato: ColumnDisplayFormat
  /** Solo columnas del sistema: se calcula pero puede no mostrarse en el cuadro. */
  visible: boolean
  descripcion?: string
}

export const fijaDe = (rol: Rol) => FIJAS.find((f) => f.id === rol)

/** Posición en que el motor calcula el encabezado. */
export function posicion(e: Pick<Encabezado, 'rol' | 'clave'>, propias: string[]): number {
  const i = FIJAS.findIndex((f) => f.id === e.rol)
  if (i >= 0) return i
  const j = propias.indexOf(e.clave)
  return FIJAS.length + (j >= 0 ? j : propias.length)
}

/** Encabezados que se calculan antes de `actual` (los únicos que su fórmula puede usar). */
export function anteriores(encabezados: Encabezado[], actual: Pick<Encabezado, 'rol' | 'clave'>): Encabezado[] {
  const propias = encabezados.filter((e) => e.rol === 'propia').map((e) => e.clave)
  const yo = posicion(actual, propias)
  return encabezados.filter((e) => e.clave !== actual.clave && posicion(e, propias) < yo)
}

/** Quita los nombres de función (SI, REDONDEAR.MAS…) para revisar solo las variables. */
function sinFunciones(f: string): string {
  const t = f.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  return t.replace(RE_FUNCION_EXCEL, '(').replace(/\b(SI|IF)\s*\(/g, '(')
}

/** Revisa paréntesis y que la fórmula use solo variables conocidas. Devuelve el problema o null. */
export function revisarFormula(formula: string, conocidas: Set<string>, posteriores: Map<string, string> = new Map()): string | null {
  const sinTextos = sinFunciones(formula.replace(/"[^"]*"|'[^']*'/g, ' '))
  let nivel = 0
  for (const ch of sinTextos) {
    if (ch === '(') nivel++
    if (ch === ')') nivel--
    if (nivel < 0) return 'Sobra un paréntesis de cierre.'
  }
  if (nivel > 0) return 'Falta cerrar un paréntesis.'
  const palabras = [...new Set(sinTextos.toUpperCase().match(/[A-Z_][A-Z0-9_]*/g) ?? [])]
  const despues = palabras.filter((p) => posteriores.has(p))
  if (despues.length > 0) {
    return `${posteriores.get(despues[0])} se calcula después de esta columna; no se puede usar aquí.`
  }
  const desconocidas = palabras.filter((p) => !conocidas.has(p))
  if (desconocidas.length > 0) {
    return `No se reconoce ${desconocidas.join(', ')}. Las columnas se escriben entre corchetes, por ejemplo [Stock real].`
  }
  return null
}

/** Variables que puede usar la fórmula de `actual`: datos de la fila, funciones y encabezados anteriores. */
export function variablesPara(encabezados: Encabezado[], actual: Pick<Encabezado, 'rol' | 'clave'>) {
  const antes = anteriores(encabezados, actual)
  const conocidas = new Set<string>([...BASE, ...BASE_ALIAS, ...FUNCIONES])
  for (const e of antes) {
    conocidas.add(e.variable.toUpperCase())
    for (const a of fijaDe(e.rol)?.alias ?? []) conocidas.add(a)
  }
  const posteriores = new Map<string, string>()
  for (const e of encabezados) {
    if (e.clave === actual.clave || antes.includes(e)) continue
    posteriores.set(e.variable.toUpperCase(), e.nombre || e.variable)
    for (const a of fijaDe(e.rol)?.alias ?? []) posteriores.set(a, e.nombre || e.variable)
  }
  return { antes, conocidas, posteriores }
}

/** "Stock de seguridad" → STOCK_DE_SEGURIDAD */
export function aVariable(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'C_$1')
    .slice(0, 30)
}

export interface ParametrosEjemplo {
  lead_time_meses: number
  /** Con DIAS, [Lead time] del Excel se entiende en días. */
  lead_time_unidad?: 'MESES' | 'DIAS'
  seguridad_pct: number
  factor_compra: number
  dias_por_mes: number
}

/** Producto de ejemplo con que se prueba una fórmula mientras se escribe. */
export const EJEMPLO = { promedio: 120, stock: 300, categoria: 'INTERNACIONAL' }

/**
 * Resultado de cada encabezado para el producto de ejemplo, calculando en el orden del motor.
 * Las columnas del sistema sin fórmula usan el cálculo automático.
 */
export function calcularEjemplo(encabezados: Encabezado[], p: ParametrosEjemplo): Record<string, number | string> {
  const ctx: FormulaEvaluationContext = {
    PROM_MEN: EJEMPLO.promedio,
    PROM_EXACTO: EJEMPLO.promedio,
    STOCK_REAL: EJEMPLO.stock,
    LEAD_TIME: p.lead_time_meses,
    FACTOR_COMPRA: p.factor_compra,
    SEGURIDAD_PCT: p.seguridad_pct,
    DIAS_MES: p.dias_por_mes
  }
  const textos: Record<string, string> = { CATEGORIA: EJEMPLO.categoria }
  const out: Record<string, number | string> = {}
  const porRol = new Map(encabezados.map((e) => [e.rol === 'propia' ? e.clave : e.rol, e]))
  const evaluar = (f: string) => projectionFormulaEngine.evaluateValue(f, ctx, textos)
  const num = (v: number | string) => (typeof v === 'number' ? v : 0)

  for (const f of FIJAS) {
    const e = porRol.get(f.id)
    const formula = e?.formula.trim() ?? ''
    let v: number
    if (formula) v = num(evaluar(formula))
    else if (f.id === 'stock_min') v = EJEMPLO.promedio * p.lead_time_meses
    else if (f.id === 'seguridad') v = Number(ctx.STOCK_MIN) * p.seguridad_pct
    else if (f.id === 'stock_min_f') v = Number(ctx.STOCK_MIN) + Number(ctx.SEG)
    else if (f.id === 'stock_min_redondeado') {
      const m = Number(ctx.STOCK_MIN_F)
      v = m > 1000 ? Math.ceil(m / 1000) * 1000 : m > 100 ? Math.ceil(m / 100) * 100 : m
    } else if (f.id === 'compra_sugerida') v = Number(ctx.STOCK_REDONDEADO) * p.factor_compra
    else v = EJEMPLO.promedio > 0 ? EJEMPLO.stock / EJEMPLO.promedio : 0
    if (f.id === 'meses_duracion') v = Number(v.toFixed(2))
    else v = Math.round(v)
    if (f.id === 'compra_sugerida') v = Math.max(0, v)
    ctx[f.token] = v
    if (e) out[f.id] = v
  }
  for (const e of encabezados.filter((x) => x.rol === 'propia')) {
    const v = e.formula.trim() ? evaluar(e.formula) : 0
    out[e.clave] = v
    if (typeof v === 'number') ctx[e.variable.toUpperCase()] = v
    else textos[e.variable.toUpperCase()] = v
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Fórmulas con nombres de columnas, como en Excel: [Stock mínimo] * 2 */
/* ------------------------------------------------------------------ */

/** Datos de cada fila, con el nombre que ve el usuario. */
export const DATOS_FILA: Array<{ token: string; nombre: string }> = [
  { token: 'PROM_MEN', nombre: 'Promedio mensual' },
  { token: 'PROM_EXACTO', nombre: 'Promedio exacto' },
  { token: 'STOCK_REAL', nombre: 'Stock real' },
  { token: 'LEAD_TIME', nombre: 'Lead time en meses' },
  { token: 'LEAD_TIME_DIAS', nombre: 'Lead time en días' },
  { token: 'SEGURIDAD_PCT', nombre: 'Seguridad %' },
  { token: 'FACTOR_COMPRA', nombre: 'Factor de compra' },
  { token: 'DIAS_MES', nombre: 'Días por mes' },
  { token: 'CATEGORIA', nombre: 'Categoría' }
]
/** Códigos antiguos que el motor sigue aceptando. */
const CODIGOS_ALIAS: Record<string, string> = {
  PROM_FINAL: 'PROM_MEN',
  PROMEDIO: 'PROM_MEN',
  STOCK: 'STOCK_REAL',
  LEAD_TIME_MESES: 'LEAD_TIME',
  FACTOR: 'FACTOR_COMPRA',
  DIAS_POR_MES: 'DIAS_MES'
}

/** "  Stock  Mínimo " → "stock minimo": así se comparan los nombres. */
export const normalizarNombre = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

export interface Diccionario {
  /** código → nombre visible */
  nombreDe: Map<string, string>
  /** nombre normalizado → código */
  codigoDe: Map<string, string>
}

/** Nombres de todo lo que una fórmula puede nombrar: datos de la fila y encabezados de la plantilla. */
export function diccionario(encabezados: Array<Pick<Encabezado, 'nombre' | 'variable' | 'rol'>>, unidad?: 'MESES' | 'DIAS'): Diccionario {
  const nombreDe = new Map<string, string>()
  const codigoDe = new Map<string, string>()
  for (const d of DATOS_FILA) {
    nombreDe.set(d.token, d.nombre)
    codigoDe.set(normalizarNombre(d.nombre), d.token)
  }
  for (const [alias, token] of Object.entries(CODIGOS_ALIAS)) nombreDe.set(alias, nombreDe.get(token)!)
  for (const e of encabezados) {
    const token = e.variable.toUpperCase()
    const nombre = e.nombre.trim() || token
    // Un dato de la fila conserva su nombre aunque un encabezado antiguo se llame igual
    const clave = normalizarNombre(nombre)
    const propio = codigoDe.has(clave) && codigoDe.get(clave) !== token ? `${nombre} (columna)` : nombre
    nombreDe.set(token, propio)
    for (const a of fijaDe(e.rol)?.alias ?? []) nombreDe.set(a, propio)
    codigoDe.set(normalizarNombre(propio), token)
  }
  // Nombres con que suelen venir del Excel, si ningún encabezado se llama así
  const excel: Record<string, string> = {
    stock: 'STOCK_REAL',
    promedio: 'PROM_MEN',
    'lead time': unidad === 'DIAS' ? 'LEAD_TIME_DIAS' : 'LEAD_TIME',
    'lead time (meses)': 'LEAD_TIME',
    'lead time (dias)': 'LEAD_TIME_DIAS'
  }
  for (const [n, token] of Object.entries(excel)) if (!codigoDe.has(n)) codigoDe.set(n, token)
  return { nombreDe, codigoDe }
}

/** Recorre la fórmula fuera de los textos entre comillas. */
function fueraDeTextos(f: string, fn: (trozo: string) => string): string {
  return f
    .split(/("[^"]*"|'[^']*')/)
    .map((t, i) => (i % 2 === 1 ? t : fn(t)))
    .join('')
}

/** Fórmula guardada (códigos) → como la ve el usuario: STOCK_MIN * 2 → [Stock mínimo] * 2 */
export function aNombres(formula: string, dic: Diccionario): string {
  return fueraDeTextos(formula, (t) =>
    t.replace(/(?<![\w.[])([A-Za-z_][A-Za-z0-9_]*)\b(?!\s*\()/g, (m) => {
      const n = dic.nombreDe.get(m.toUpperCase())
      return n ? `[${n}]` : m
    })
  )
}

const CELDA = /^\$?[A-Z]{1,3}\$?\d+$/

/** Como la escribe el usuario → fórmula guardada (códigos). Devuelve el problema si una columna no existe. */
export function aVariables(texto: string, dic: Diccionario): { formula: string; error: string | null } {
  let error: string | null = null
  const formula = fueraDeTextos(texto, (t) => {
    const r = t.replace(/\[([^\]]*)\]/g, (_m, nombre: string) => {
      const codigo = dic.codigoDe.get(normalizarNombre(nombre))
      if (!codigo) error ??= `No hay ninguna columna llamada [${nombre.trim()}]. Créala antes o corrige el nombre.`
      return codigo ?? '__X__'
    })
    if (!error) {
      const celda = (r.match(/\$?\b[A-Za-z]{1,3}\$?\d+\b/g) ?? []).find((c) => CELDA.test(c.toUpperCase()) && !dic.nombreDe.has(c.toUpperCase()))
      if (celda) error = `${celda} es una celda del Excel. Cámbiala por la columna que le corresponde, por ejemplo [Promedio mensual].`
    }
    return r
  })
  return { formula: formula.trim(), error }
}

/** Busca el paréntesis que cierra el que abre en `desde`. */
function cierre(s: string, desde: number): number {
  let nivel = 0
  for (let i = desde; i < s.length; i++) {
    if (s[i] === '"') {
      i = s.indexOf('"', i + 1)
      if (i < 0) return -1
      continue
    }
    if (s[i] === '(') nivel++
    if (s[i] === ')' && --nivel === 0) return i
  }
  return -1
}

/**
 * Fórmula copiada de Excel → fórmula con nombres de columnas.
 * Tabla2[[#This Row],[Stock]], [@Stock] y [@[Stock mínimo]] pasan a [Stock] y [Stock mínimo].
 */
export function desdeExcel(pegado: string, unidad?: 'MESES' | 'DIAS'): { texto: string; avisos: string[] } {
  const avisos: string[] = []
  let t = pegado.trim().replace(/^=/, '').replace(/\s*\n\s*/g, ' ')
  const tabla = '(?:[A-Za-z_][\\w.]*)?'
  t = t.replace(new RegExp(`${tabla}\\[\\[#(?:This Row|Esta fila)\\]\\s*[,;]\\s*\\[([^\\]]+)\\]\\]`, 'gi'), '[$1]')
  t = t.replace(new RegExp(`${tabla}\\[@\\[([^\\]]+)\\]\\]`, 'g'), '[$1]')
  t = t.replace(new RegExp(`${tabla}\\[@([^\\[\\]]+)\\]`, 'g'), '[$1]')
  t = t.replace(new RegExp(`(?<![\\w\\]])[A-Za-z_][\\w.]*(\\[[^\\[\\]@#]+\\])`, 'g'), '$1')

  // VALUE(MID([Lead time]; …)) saca el número de un texto como "1 dia": aquí el lead time ya es un número
  const dias = unidad === 'DIAS'
  const re = /(?<![\w.])(VALUE|VALOR|NUMERO\.?VALOR)\s*\(/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(t))) {
    const abre = m.index + m[0].length - 1
    const fin = cierre(t, abre)
    if (fin < 0) break
    const dentro = t.slice(abre + 1, fin)
    if (/\[\s*lead\s*time[^\]]*\]/i.test(dentro)) {
      const nuevo = dias ? '[Lead time en días]' : '[Lead time en meses]'
      t = t.slice(0, m.index) + nuevo + t.slice(fin + 1)
      avisos.push(`En el Excel el lead time era texto; aquí se usa ${nuevo}, que ya es un número.`)
      re.lastIndex = m.index + nuevo.length
    } else {
      // VALUE(x) de un número es el mismo número
      t = t.slice(0, m.index) + '(' + dentro + ')' + t.slice(fin + 1)
      re.lastIndex = m.index + 1
    }
  }
  if (/&/.test(t.replace(/"[^"]*"/g, ''))) avisos.push('Unir textos con & no está disponible.')
  return { texto: t.replace(/\s{2,}/g, ' ').trim(), avisos }
}

/** ¿Parece copiada de Excel? (empieza con = o usa referencias de tabla) */
export const pareceExcel = (s: string) => /^\s*=|\[#(This Row|Esta fila)\]|\[@/i.test(s)

/** Variable interna para un encabezado nuevo, a partir de su nombre y sin chocar con otra. */
export function variableLibre(nombre: string, usadas: Set<string>): string {
  const base = aVariable(nombre) || 'COLUMNA'
  let v = base
  for (let i = 2; RESERVADAS.has(v) || usadas.has(v); i++) v = `${base}_${i}`
  return v
}

/** Nombres que ya usan los datos de la fila (no puede llamarse así un encabezado). */
export const NOMBRES_DATOS = new Set([...DATOS_FILA.map((d) => normalizarNombre(d.nombre)), 'stock', 'promedio', 'lead time'])

/** Diccionario de nombres de una plantilla u orden (columnas del sistema en uso y columnas propias). */
export function diccionarioDe(tpl: ProjectionTemplate, renombrar: Record<string, string> = {}): Diccionario {
  const enUso = projectionFormulaEngine.columnasDelSistemaEnUso(tpl)
  return diccionario(
    [
      ...FIJAS.filter((f) => enUso.includes(f.id)).map((f) => ({
        rol: f.id as Rol,
        variable: f.token,
        nombre: projectionFormulaEngine.getColumnEquationConfig(f.id, tpl).label
      })),
      ...(tpl.columnas_personalizadas || []).map((c) => ({
        rol: 'propia' as Rol,
        variable: (c.codigo_variable || c.id).toUpperCase(),
        nombre: renombrar[c.id] || c.nombre
      }))
    ],
    tpl.lead_time_unidad
  )
}
