/** Códigos de placa de cooler: CLR- + número en 6 dígitos (CLR-000123). Se guardan como texto. */

export const MAX_RANGO = 500

export const formatearCodigo = (n: number) => `CLR-${String(n).padStart(6, '0')}`

const SOLO = /^(?:CLR-?)?(\d{1,6})$/i
const RANGO = /^(?:CLR-?)?(\d{1,6})-(?:CLR-?)?(\d{1,6})$/i

export type Lectura = {
  /** Códigos listos para agregar, en el orden leído */
  codigos: string[]
  /** Textos que no siguen el formato CLR: se agregan tal cual pero se avisa */
  otros: string[]
  /** Rangos demasiado grandes o al revés */
  errores: string[]
}

/**
 * Convierte lo escrito, escaneado o pegado en códigos.
 * Acepta: "123" → CLR-000123, "CLR-123", "clr000123", rangos "100-150" o "CLR-000100-CLR-000150",
 * separados por líneas, comas, punto y coma, tabulaciones o espacios.
 */
export function leerCodigos(texto: string): Lectura {
  const codigos: string[] = []
  const otros: string[] = []
  const errores: string[] = []
  for (const bruto of texto.split(/[\s,;]+/)) {
    const t = bruto.trim().toUpperCase()
    if (!t) continue
    const r = t.match(RANGO)
    if (r) {
      const a = parseInt(r[1], 10)
      const b = parseInt(r[2], 10)
      if (b < a) {
        errores.push(`El rango ${t} va al revés.`)
      } else if (b - a + 1 > MAX_RANGO) {
        errores.push(`El rango ${t} tiene ${b - a + 1} códigos; el máximo es ${MAX_RANGO}.`)
      } else {
        for (let n = a; n <= b; n++) codigos.push(formatearCodigo(n))
      }
      continue
    }
    const s = t.match(SOLO)
    if (s) {
      const n = parseInt(s[1], 10)
      if (n === 0) errores.push(`${t} no es un número de placa válido.`)
      else codigos.push(formatearCodigo(n))
      continue
    }
    codigos.push(t)
    otros.push(t)
  }
  return { codigos, otros, errores }
}

export const esCodigoClr = (c: string) => /^CLR-\d{6}$/.test(c)
