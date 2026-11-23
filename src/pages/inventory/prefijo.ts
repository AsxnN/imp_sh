// Palabras que no aportan al prefijo ("Almacén Importaciones" -> IMP, "Tienda Breña" -> BRE)
const PALABRAS_GENERICAS = new Set(['almacen', 'tienda', 'sede', 'deposito', 'centro', 'de', 'del', 'la', 'el', 'los', 'las', 'y'])

function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').trim()
}

/**
 * Sugiere un prefijo de tags que no esté en uso: prueba la 1.ª palabra significativa,
 * luego la 2.ª, luego combinaciones (IMP -> CAL -> IMPC -> IMPO…).
 */
export function sugerirPrefijoLibre(name: string, usados: string[]): string {
  const ocupados = new Set(usados.map((u) => u.toUpperCase()))
  const palabras = normalizar(name)
    .replace(/[0-9]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p.toUpperCase())
  const signif = palabras.filter((p) => !PALABRAS_GENERICAS.has(p.toLowerCase()))
  const base = signif.length > 0 ? signif : palabras
  if (base.length === 0) return ''
  const [w1, w2 = ''] = base
  const candidatos = [
    w1.slice(0, 3),
    w2.slice(0, 3),
    w1.slice(0, 3) + w2.slice(0, 1),
    w1.slice(0, 4),
    w1.slice(0, 2) + w2.slice(0, 1),
    w1.slice(0, 5)
  ].filter((c) => /^[A-Z]{2,5}$/.test(c))
  return candidatos.find((c) => !ocupados.has(c)) ?? candidatos[0] ?? ''
}
