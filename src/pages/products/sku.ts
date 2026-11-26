// Formato de código de producto: SKU0001, SKU0002, … (sin guion, 4 dígitos como mínimo).
// También reconoce el formato antiguo SKU-00000 para no repetir números.
const PATRON_SKU = /^SKU-?(\d+)$/i

export const SKU_EJEMPLO = 'SKU0001'

export function formatearSku(numero: number): string {
  return `SKU${String(numero).padStart(4, '0')}`
}

export function siguienteSku(skus: Array<string | null | undefined>): string {
  let max = 0
  for (const sku of skus) {
    const m = sku?.trim().match(PATRON_SKU)
    if (m) max = Math.max(max, parseInt(m[1], 10))
  }
  return formatearSku(max + 1)
}
